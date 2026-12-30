import assert from 'node:assert/strict';
import test from 'node:test';
import { backupName, claudeProjectKey, expiredBackups, listBackupNames } from './naming';

test('backupName is zero padded and recognised as a backup', () => {
  const name = backupName(new Date(2026, 0, 5, 7, 8, 9));
  assert.equal(name, '2026-01-05_07-08-09');
  assert.deepEqual(listBackupNames([name]), [name]);
});

test('expiredBackups keeps the newest ones', () => {
  const names = ['2026-12-30_10-00-00', '2026-12-28_10-00-00', '2026-12-29_10-00-00'];
  assert.deepEqual(expiredBackups(names, 2), ['2026-12-28_10-00-00']);
  assert.deepEqual(expiredBackups(names, 3), []);
  assert.deepEqual(expiredBackups(names, 10), []);
});

test('expiredBackups never selects folders that are not finished backups', () => {
  const names = ['slike', '2026-12-28_10-00-00.tmp', 'pre-vracanja', '2026-12-29_10-00-00'];
  assert.deepEqual(expiredBackups(names, 1), []);
});

test('expiredBackups rejects a keep that would delete everything', () => {
  assert.throws(() => expiredBackups(['2026-12-29_10-00-00'], 0));
  assert.throws(() => expiredBackups(['2026-12-29_10-00-00'], Number.NaN));
});

test('claudeProjectKey matches the folder name used by Claude Code', () => {
  assert.equal(claudeProjectKey('E:\\salon'), 'E--salon');
});
