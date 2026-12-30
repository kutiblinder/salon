/**
 * Lokalna rezervna kopija van sistemskog diska: baza, slike, .env i Claude memorija/razgovori.
 * Pokretanje: npm run backup. Vracanje: npm run restore. Vidi docs/rezervna-kopija.md.
 * Kopija sadrzi lozinke i podatke klijenata: ne ide u git.
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { copyFolder } from '../src/lib/backup/copy';
import { backupName, expiredBackups } from '../src/lib/backup/naming';
import { storageRoot } from '../src/lib/storage';
import {
  ENV_FILE,
  backupRoot,
  claudeProjectDir,
  dropScratch,
  dumpDatabase,
  loadIntoScratch,
  rowCounts,
  run,
} from './backup-shared';

const KEEP = 10;
const SCRATCH_DB = 'salon_backup_check';

const RESTORE_NOTE = `Rezervna kopija projekta salon. Sadrzi lozinke i podatke klijenata: ne salji je nikome i ne stavljaj na GitHub.

Posle nove instalacije Windowsa:
1. Instaliraj Git, Node.js 22+, Docker Desktop (pokreni ga) i Claude Code.
2. Ako E:\\salon ne postoji: git clone https://github.com/kutiblinder/salon.git E:\\salon
3. Ako postoji E:\\claude-zapisi\\E--salon, prvo napravi precicu ka njemu (komanda je u docs/rezervna-kopija.md).
4. U PowerShell-u: cd E:\\salon ; npm install ; npm run restore
5. PowerShell kao Administrator: npm run hosts:dev
6. npm run dev

Detalji: docs/rezervna-kopija.md u projektu.
`;

async function folderSize(dir: string): Promise<number> {
  let total = 0;
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) total += (await stat(path.join(entry.parentPath, entry.name))).size;
  }
  return total;
}

async function warnAboutGit(): Promise<void> {
  const changed = await run('git', ['status', '--porcelain']);
  if (changed) {
    console.warn(`PAZNJA: ${changed.split('\n').length} izmena koda nije komitovano. Kod nije u ovoj kopiji.`);
  }
  const unpushed = await run('git', ['log', '--branches', '--not', '--remotes', '--oneline']);
  if (unpushed) console.warn(`PAZNJA: ${unpushed.split('\n').length} komita nije na GitHub-u.`);
}

async function main(): Promise<void> {
  const root = backupRoot();
  const name = backupName(new Date());
  const target = path.join(root, name);
  const temp = `${target}.tmp`;
  await mkdir(temp, { recursive: true });

  try {
    const dump = path.join(temp, 'db.dump');
    await dumpDatabase(dump);
    // Kopija koja ne moze da se vrati nije kopija: probno je ucitaj u privremenu bazu
    try {
      await loadIntoScratch(dump, SCRATCH_DB);
      const tables = await rowCounts(SCRATCH_DB);
      if (tables.length === 0) throw new Error('kopija baze je prazna');
      console.log(`Baza: ${tables.length} tabela, probno vracanje uspelo.`);
    } finally {
      await dropScratch(SCRATCH_DB);
    }

    await cp(ENV_FILE, path.join(temp, 'env.txt'));
    if (existsSync(storageRoot())) await copyFolder(storageRoot(), path.join(temp, 'media'), { overwrite: true });
    else console.warn('Nema foldera sa slikama, preskacem.');
    if (existsSync(claudeProjectDir())) {
      await copyFolder(claudeProjectDir(), path.join(temp, 'claude'), { overwrite: true });
    } else console.warn(`Nema Claude podataka u ${claudeProjectDir()}, preskacem.`);
    await writeFile(path.join(temp, 'KAKO-VRATITI.txt'), RESTORE_NOTE);

    await rename(temp, target);
  } catch (error) {
    await rm(temp, { recursive: true, force: true });
    throw error;
  }

  for (const old of expiredBackups(await readdir(root), KEEP)) {
    await rm(path.join(root, old), { recursive: true, force: true });
    console.log(`Obrisana stara kopija ${old}.`);
  }
  console.log(`Kopija: ${target} (${((await folderSize(target)) / 1024 / 1024).toFixed(1)} MB)`);
  await warnAboutGit();
  console.log('Kopija je na istom racunaru: povremeno je prebaci na USB.');
}

main().catch((error) => {
  console.error('Kopija NIJE napravljena:', error instanceof Error ? error.message : error);
  process.exit(1);
});
