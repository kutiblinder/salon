import { cp, mkdir, realpath } from 'node:fs/promises';

/**
 * Kopira sadrzaj foldera. Izvor i odrediste smeju da budu precica (Windows junction) ka drugom
 * disku: `fs.cp` puca kad je sama putanja precica, zato se prvo razresi u pravi folder.
 */
export async function copyFolder(source: string, target: string, options: { overwrite: boolean }): Promise<void> {
  const from = await realpath(source);
  await mkdir(target, { recursive: true });
  await cp(from, await realpath(target), { recursive: true, force: options.overwrite });
}
