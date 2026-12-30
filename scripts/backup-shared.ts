/** Zajednicko za scripts/backup.ts i scripts/restore.ts. Baza se cita kroz Docker, pa na racunaru ne treba psql. */
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { finished } from 'node:stream/promises';
import { backupName, claudeProjectKey, listBackupNames } from '../src/lib/backup/naming';

export const PROJECT_DIR = process.cwd();
export const ENV_FILE = path.join(PROJECT_DIR, '.env');

/** Podrazumevano pored projekta (E:\salon -> E:\salon-backup), van gita. */
export function backupRoot(): string {
  return path.resolve(process.env.BACKUP_DIR ?? path.join(PROJECT_DIR, '..', 'salon-backup'));
}

export function claudeProjectDir(): string {
  const base = process.env.CLAUDE_CONFIG_DIR ?? path.join(os.homedir(), '.claude');
  return path.join(base, 'projects', claudeProjectKey(PROJECT_DIR));
}

export async function backupNames(): Promise<string[]> {
  return existsSync(backupRoot()) ? listBackupNames(await readdir(backupRoot())) : [];
}

export function dbConfig(): { user: string; database: string } {
  const user = process.env.POSTGRES_USER;
  const database = process.env.POSTGRES_DB;
  if (!user || !database) throw new Error('POSTGRES_USER i POSTGRES_DB moraju da postoje u .env.');
  return { user, database };
}

/** Pokrece program bez shell-a; vraca stdout, ili ga pise u `outFile`. */
export async function run(
  command: string,
  args: string[],
  files: { inFile?: string; outFile?: string } = {},
): Promise<string> {
  const child = spawn(command, args, { cwd: PROJECT_DIR, stdio: ['pipe', 'pipe', 'pipe'] });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  let stdout = '';
  let stderr = '';
  child.stderr.on('data', (chunk) => (stderr += chunk));
  let written: Promise<void> | undefined;
  if (files.outFile) {
    const out = createWriteStream(files.outFile);
    written = finished(out);
    child.stdout.pipe(out);
  } else {
    child.stdout.on('data', (chunk) => (stdout += chunk));
  }
  // Ako program padne pre kraja ulaza, razlog je u stderr, a ne u EPIPE
  child.stdin.on('error', () => {});
  if (files.inFile) createReadStream(files.inFile).pipe(child.stdin);
  else child.stdin.end();

  const [code] = await Promise.all([exit, written]);
  if (code !== 0) throw new Error(`${command} ${args.join(' ')} (kod ${code}): ${stderr.trim()}`);
  return stdout.trim();
}

export function inDb(args: string[], files: { inFile?: string; outFile?: string } = {}): Promise<string> {
  return run('docker', ['compose', 'exec', '-T', 'db', ...args], files);
}

export async function dumpDatabase(outFile: string, database = dbConfig().database): Promise<void> {
  await inDb(['pg_dump', '-U', dbConfig().user, '-d', database, '-Fc'], { outFile });
}

export async function sql(database: string, query: string): Promise<string> {
  return inDb(['psql', '-U', dbConfig().user, '-d', database, '-v', 'ON_ERROR_STOP=1', '-Atc', query]);
}

export const quoteIdent = (name: string): string => `"${name.replace(/"/g, '""')}"`;

/** Ucitava dump u novu, praznu bazu. Prava baza se ne dira. */
export async function loadIntoScratch(dumpFile: string, scratch: string): Promise<void> {
  const { user } = dbConfig();
  await sql('postgres', `DROP DATABASE IF EXISTS ${quoteIdent(scratch)} WITH (FORCE)`);
  await sql('postgres', `CREATE DATABASE ${quoteIdent(scratch)}`);
  await inDb(['pg_restore', '-U', user, '-d', scratch, '--exit-on-error', '--single-transaction'], {
    inFile: dumpFile,
  });
}

export async function dropScratch(scratch: string): Promise<void> {
  await sql('postgres', `DROP DATABASE IF EXISTS ${quoteIdent(scratch)} WITH (FORCE)`);
}

/** Tacan broj redova po tabeli ("appointments=12"), za poredjenje kopije i originala. */
export async function rowCounts(database: string): Promise<string[]> {
  const out = await sql(
    database,
    `SELECT table_name || '=' || (xpath('/row/c/text()', query_to_xml(
       format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text
     FROM information_schema.tables
     WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
  );
  return out ? out.split(/\r?\n/) : [];
}

const RESTORE_DB = 'salon_restore';

/** Baza sa podacima se menja samo uz `overwrite`, i to posto se prvo sacuva. */
export async function restoreDatabase(dump: string, database: string, overwrite: boolean): Promise<void> {
  const hasData = (await rowCounts(database)).length > 0;
  if (hasData && !overwrite) {
    console.warn("Baza vec ima tabele, nije menjana. Za zamenu: npm run restore '--' --overwrite-db");
    return;
  }
  if (hasData) {
    const safety = path.join(backupRoot(), `pre-vracanja_${backupName(new Date())}.dump`);
    await dumpDatabase(safety, database);
    console.log(`Dosadasnja baza sacuvana u ${safety}`);
  }
  // Prvo ucitaj sa strane; prava baza se menja tek kad je ucitavanje uspelo
  try {
    await loadIntoScratch(dump, RESTORE_DB);
  } catch (error) {
    await dropScratch(RESTORE_DB);
    throw error;
  }
  await sql('postgres', `DROP DATABASE IF EXISTS ${quoteIdent(database)} WITH (FORCE)`);
  await sql('postgres', `ALTER DATABASE ${quoteIdent(RESTORE_DB)} RENAME TO ${quoteIdent(database)}`);
  console.log(`Baza vracena (${(await rowCounts(database)).length} tabela).`);
}
