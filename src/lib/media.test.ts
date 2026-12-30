import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, it } from 'node:test';
import sharp from 'sharp';
import { deleteMediaFiles, getMediaVariant, parseMediaSize } from './media';
import { putObject } from './storage';

const previous = process.env.STORAGE_DIR;
let dir = '';

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'salon-media-'));
  process.env.STORAGE_DIR = dir;
  const image = await sharp({ create: { width: 1600, height: 1000, channels: 3, background: '#7a2e2e' } }).webp().toBuffer();
  await putObject('1/9.webp', image);
});
after(async () => {
  if (previous === undefined) delete process.env.STORAGE_DIR;
  else process.env.STORAGE_DIR = previous;
  await fs.rm(dir, { recursive: true, force: true });
});

it('pravi manje verzije, i kad ih trazi vise zahteva odjednom', async () => {
  const all = await Promise.all([1, 2, 3].map(() => getMediaVariant('1/9.webp', 's')));
  for (const v of all) assert.equal((await sharp(v?.body).metadata()).width, 480);
  const og = await getMediaVariant('1/9.webp', 'og');
  const meta = await sharp(og?.body).metadata();
  assert.deepEqual([og?.mime, meta.width, meta.height], ['image/jpeg', 1200, 630]);
  assert.equal(await getMediaVariant('1/404.webp', 's'), null);
});

it('prihvata samo poznate velicine', () => {
  assert.equal(parseMediaSize('m'), 'm');
  for (const raw of [null, '', '9999', 'toString', '__proto__']) assert.equal(parseMediaSize(raw), null);
});

it('brisanje uklanja original i sve verzije', async () => {
  await deleteMediaFiles('1/9.webp');
  assert.deepEqual(await fs.readdir(path.join(dir, '1')), []);
});
