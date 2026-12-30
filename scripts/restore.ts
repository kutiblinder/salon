/**
 * Vraca kopiju koju je napravio `npm run backup` (podrazumevano najnoviju).
 *   npm run restore                          prazna baza, posle nove instalacije
 *   npm run restore '--' --from <ime>        odredjena kopija
 *   npm run restore '--' --overwrite-db      zameni bazu koja vec ima podatke
 * .env i Claude fajlovi koji vec postoje se ne diraju.
 */
import { existsSync } from 'node:fs';
import { cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { storageRoot } from '../src/lib/storage';
import {
  ENV_FILE,
  backupNames,
  backupRoot,
  claudeProjectDir,
  dbConfig,
  restoreDatabase,
  run,
} from './backup-shared';

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { from: { type: 'string' }, 'overwrite-db': { type: 'boolean', default: false } },
  });
  // BACKUP_DIR moze da bude u .env
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);
  const names = await backupNames();
  const name = values.from ?? names.at(-1);
  if (!name || !names.includes(name)) {
    throw new Error(`Nema kopije ${name ?? ''} u ${backupRoot()}. Postoje: ${names.join(', ') || 'nijedna'}`);
  }
  const source = path.join(backupRoot(), name);
  console.log(`Vracam ${source}`);

  if (existsSync(ENV_FILE)) console.log('.env vec postoji, nije menjan.');
  else {
    await cp(path.join(source, 'env.txt'), ENV_FILE);
    console.log('.env vracen.');
  }
  process.loadEnvFile(ENV_FILE);

  const media = path.join(source, 'media');
  if (existsSync(media)) {
    await cp(media, storageRoot(), { recursive: true });
    console.log('Slike vracene.');
  }

  const claude = path.join(source, 'claude');
  if (existsSync(claude)) {
    await mkdir(claudeProjectDir(), { recursive: true });
    await cp(claude, claudeProjectDir(), { recursive: true, force: false });
    console.log('Claude memorija i razgovori vraceni (postojeci fajlovi nisu menjani).');
  }

  await run('docker', ['compose', 'up', '-d', '--wait', 'db']);
  await restoreDatabase(path.join(source, 'db.dump'), dbConfig().database, values['overwrite-db']);
  console.log('Gotovo. Sledece: npm run db:migrate, npm run hosts:dev (kao Administrator), npm run dev');
}

main().catch((error) => {
  console.error('Vracanje nije zavrseno:', error instanceof Error ? error.message : error);
  process.exit(1);
});
