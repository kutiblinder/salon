import assert from 'node:assert/strict';
import { lstat, mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { copyFolder } from './copy';

let dir = '';
const at = (...parts: string[]) => path.join(dir, ...parts);

beforeEach(async () => {
  dir = await realpath(await mkdtemp(path.join(os.tmpdir(), 'salon-copy-')));
  await mkdir(at('real', 'memory'), { recursive: true });
  await writeFile(at('real', 'memory', 'a.md'), 'novo');
  await symlink(at('real'), at('link'), 'junction');
});
afterEach(() => rm(dir, { recursive: true, force: true }));

test('a linked source is copied as a real folder', async () => {
  await copyFolder(at('link'), at('backup'), { overwrite: true });
  assert.equal((await lstat(at('backup'))).isSymbolicLink(), false);
  assert.equal(await readFile(at('backup', 'memory', 'a.md'), 'utf8'), 'novo');
});

test('a linked target keeps the link and existing files', async () => {
  await mkdir(at('backup', 'memory'), { recursive: true });
  await writeFile(at('backup', 'memory', 'a.md'), 'staro');
  await writeFile(at('backup', 'memory', 'b.md'), 'vraceno');
  await copyFolder(at('backup'), at('link'), { overwrite: false });
  assert.equal((await lstat(at('link'))).isSymbolicLink(), true);
  assert.equal(await readFile(at('real', 'memory', 'a.md'), 'utf8'), 'novo');
  assert.equal(await readFile(at('real', 'memory', 'b.md'), 'utf8'), 'vraceno');
});

test('a missing target is created', async () => {
  await copyFolder(at('real'), at('x', 'y'), { overwrite: false });
  assert.equal(await readFile(at('x', 'y', 'memory', 'a.md'), 'utf8'), 'novo');
});
