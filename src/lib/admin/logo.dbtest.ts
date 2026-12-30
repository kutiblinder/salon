/**
 * Logo salona: postavljanje, zamena, uklanjanje, izolacija po salonu.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { PoolClient } from 'pg';
import sharp from 'sharp';
import { getPool, withTenant } from '../db';
import { loadSiteSalon } from '../site/load';
import { testId } from '../test-id';
import { AdminError, loadAdminContext, type AdminContext } from './core';
import { removeLogo, setLogo } from './logo';
import { deleteOrganization } from './organizations';

const ORG = testId();
const OTHER = testId();
const ADMIN_USER = testId();
const previous = process.env.STORAGE_DIR;
let dir = '';
let png: Buffer;

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'salon-logo-'));
  process.env.STORAGE_DIR = dir;
  // Znak 200x100 sa providnim ivicama
  png = await sharp({ create: { width: 200, height: 100, channels: 4, background: '#7a2e2e' } })
    .extend({ top: 50, bottom: 50, left: 50, right: 50, background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
  await getPool().query(`
    INSERT INTO organizations (id, name, slug) VALUES
      ('${ORG}', 'Logo salon', 'lg-${ORG.slice(0, 8)}'), ('${OTHER}', 'Drugi', 'lh-${OTHER.slice(0, 8)}');
    INSERT INTO users (id, organization_id, email, full_name) VALUES ('${ADMIN_USER}', NULL, 'admin-logo@test.rs', 'Admin');
    INSERT INTO memberships (user_id, role, scope, organization_id) VALUES ('${ADMIN_USER}', 'admin', 'platform', NULL);
  `);
});

after(async () => {
  await getPool().query('DELETE FROM organizations WHERE id IN ($1, $2)', [ORG, OTHER]);
  await getPool().query('DELETE FROM users WHERE id = $1', [ADMIN_USER]);
  await getPool().end();
  if (previous === undefined) delete process.env.STORAGE_DIR;
  else process.env.STORAGE_DIR = previous;
  await fs.rm(dir, { recursive: true, force: true });
});

const session = () => ({
  realm: { kind: 'platform' as const },
  user: { id: ADMIN_USER, name: 'Admin', email: 'admin-logo@test.rs', phone: null, organizationId: null },
  sessionId: testId(),
  activeOrganizationId: ORG,
});

function asAdmin<T>(fn: (client: PoolClient, ctx: AdminContext) => Promise<T>) {
  return withTenant(ORG, async (client) => {
    const ctx = await loadAdminContext(client, session());
    assert.ok(ctx);
    return fn(client, ctx);
  });
}

const siteLogo = () => withTenant(ORG, async (client) => (await loadSiteSalon(client, ORG))?.logo ?? null);

test('logo se sece po ivici, zamenjuje i uklanja', async () => {
  assert.equal(await siteLogo(), null);
  assert.equal(await asAdmin((client, ctx) => setLogo(client, ctx, png)), null);
  const first = await siteLogo();
  assert.deepEqual([first?.width, first?.height], [200, 100]);

  const oldKey = await asAdmin((client, ctx) => setLogo(client, ctx, png));
  assert.equal(oldKey, `${ORG}/${first?.mediaId}.webp`);
  const second = await siteLogo();
  assert.notEqual(second?.mediaId, first?.mediaId);
  assert.equal((await getPool().query('SELECT 1 FROM media WHERE organization_id = $1', [ORG])).rowCount, 1);

  assert.equal(await asAdmin((client, ctx) => removeLogo(client, ctx)), `${ORG}/${second?.mediaId}.webp`);
  assert.equal(await siteLogo(), null);
  assert.equal(await asAdmin((client, ctx) => removeLogo(client, ctx)), null);
});

test('odbija fajl koji nije slika', async () => {
  await assert.rejects(asAdmin((client, ctx) => setLogo(client, ctx, Buffer.from('<svg onload="x"/>'))), AdminError);
  const fake = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), Buffer.from('nije slika')]);
  await assert.rejects(asAdmin((client, ctx) => setLogo(client, ctx, fake)), AdminError);
});

test('baza ne dozvoljava tudju sliku kao logo; brisanje salona sa logom prolazi', async () => {
  await asAdmin((client, ctx) => setLogo(client, ctx, png));
  const logo = await siteLogo();
  await assert.rejects(
    getPool().query('UPDATE organizations SET logo_media_id = $1 WHERE id = $2', [logo?.mediaId, OTHER]),
    /organizations_logo_media_fkey/,
  );
  const keys = await withTenant(ORG, (client) => deleteOrganization(client, session(), ORG));
  assert.deepEqual(keys, [`${ORG}/${logo?.mediaId}.webp`]);
});
