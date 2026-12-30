/** Ime foldera jedne kopije: 2026-12-30_20-24-07 (lokalno vreme, sortira se po datumu). */
const BACKUP_NAME = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}$/;

export function backupName(now: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const date = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  return `${date}_${p(now.getHours())}-${p(now.getMinutes())}-${p(now.getSeconds())}`;
}

/** Samo zavrsene kopije, od najstarije ka najnovijoj; ostali folderi se ignorisu. */
export function listBackupNames(entries: string[]): string[] {
  return entries.filter((name) => BACKUP_NAME.test(name)).sort();
}

/** Kopije za brisanje: sve osim poslednjih `keep`. Nikad ne vraca ime koje nije nasa kopija. */
export function expiredBackups(entries: string[], keep: number): string[] {
  if (!Number.isInteger(keep) || keep < 1) throw new Error('keep must be a positive integer');
  return listBackupNames(entries).slice(0, -keep);
}

/** Claude Code cuva projekat pod putanjom u kojoj je sve sem slova i cifara zamenjeno crticom. */
export function claudeProjectKey(projectDir: string): string {
  return projectDir.replace(/[^a-zA-Z0-9]/g, '-');
}
