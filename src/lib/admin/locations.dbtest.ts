/**
 * Admin objekti: novi, izmena, ne sme da se ugasi poslednji aktivan, kopija cena.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { testId } from '../test-id';
import type { PoolClient } from 'pg';
import { getPool, withTenant } from '../db';
import { loadAdminContext, AdminError, type AdminContext, type PlatformSession } from './core';
import {
  archiveLocation,
  createLocation,
  getLocation,
  loadLocationUsage,
  restoreLocation,
  updateLocation,
} from './locations';

const ORG = testId();
const OTHER = testId();
const LOC = testId();
const SERVICE = testId();
const ADMIN_USER = testId();

before(async () => {
  await getPool().query(`
    INSERT INTO organizations (id, name, slug) VALUES
      ('${ORG}', 'Loc salon', 'lc-${ORG.slice(0, 8)}'),
      ('${OTHER}', 'Other', 'lo-${OTHER.slice(0, 8)}');
    INSERT INTO locations (id, organization_id, name) VALUES ('${LOC}', '${ORG}', 'Prvi');
    INSERT INTO services (id, organization_id, name) VALUES ('${SERVICE}', '${ORG}', 'Šišanje');
    INSERT INTO location_services (location_id, service_id, price, duration_min) VALUES ('${LOC}', '${SERVICE}', 1000, 30);
    INSERT INTO users (id, organization_id, email, full_name) VALUES
      ('${ADMIN_USER}', NULL, 'admin-locs@test.rs', 'Admin');
    INSERT INTO memberships (user_id, role, scope, organization_id) VALUES
      ('${ADMIN_USER}', 'admin', 'platform', NULL);
  `);
});

after(async () => {
  await getPool().query('DELETE FROM organizations WHERE id IN ($1, $2)', [ORG, OTHER]);
  await getPool().query('DELETE FROM users WHERE id = $1', [ADMIN_USER]);
  await getPool().end();
});

function session(): PlatformSession {
  return {
    realm: { kind: 'platform' },
    user: { id: ADMIN_USER, name: 'Admin', email: 'admin-locs@test.rs', phone: null, organizationId: null },
    sessionId: testId(),
    activeOrganizationId: ORG,
  };
}

function asAdmin<T>(fn: (client: PoolClient, ctx: AdminContext) => Promise<T>) {
  return withTenant(ORG, async (client) => {
    const ctx = await loadAdminContext(client, session());
    if (!ctx) throw new AdminError('nema salona');
    return fn(client, ctx);
  });
}

test('pravi drugi objekat, kopira cene, upisuje sate i audit', async () => {
  const created = await asAdmin((client, ctx) =>
    createLocation(client, ctx, {
      name: 'Drugi',
      address: 'Ulica 2',
      city: 'Beograd',
      phone: '+381 11 111',
      email: 'dva@test.rs',
      slotStepMin: 15,
      sortOrder: 1,
      hours: [{ weekday: 0, opens: '09:00', closes: '17:00' }],
    }),
  );
  assert.equal(created.copiedOffers, 1);
  const detail = await asAdmin((client, ctx) => getLocation(client, ctx, created.id));
  assert.equal(detail?.name, 'Drugi');
  assert.equal(detail?.city, 'Beograd');
  assert.equal(detail?.hours.length, 1);
  const offers = await getPool().query(
    `SELECT price::text AS price FROM location_services WHERE location_id = $1 AND service_id = $2`,
    [created.id, SERVICE],
  );
  assert.equal(Number(offers.rows[0].price), 1000);
  const audit = await getPool().query(
    `SELECT action FROM audit_log WHERE organization_id = $1 AND object_type = 'location' AND object_id = $2`,
    [ORG, created.id],
  );
  assert.ok(audit.rows.some((r) => r.action === 'locations.create'));
});

async function newLocation(name: string) {
  const created = await asAdmin((client, ctx) =>
    createLocation(client, ctx, {
      name, address: null, city: null, phone: null, email: null, slotStepMin: 15, sortOrder: 3, hours: [],
    }),
  );
  return created.id;
}

async function addAppointment(locationId: string, staffId: string, offset: string): Promise<string> {
  const res = await getPool().query<{ id: string }>(
    `INSERT INTO appointments (
       organization_id, location_id, staff_id, service_id, guest_name, guest_phone,
       starts_at, ends_at, service_name_snapshot, price_snapshot, duration_snapshot_min, status
     ) VALUES ($1, $2, $3, $4, 'Gost', '060', now() + $5::interval, now() + $5::interval + interval '30 min',
               'Šišanje', 1000, 30, 'confirmed') RETURNING id`,
    [ORG, locationId, staffId, SERVICE, offset],
  );
  return res.rows[0].id;
}

test('izmena objekta ne dira arhivu', async () => {
  const id = await newLocation('Za izmenu');
  await asAdmin((client, ctx) => archiveLocation(client, ctx, id));
  await asAdmin((client, ctx) =>
    updateLocation(client, ctx, {
      locationId: id, name: 'Izmenjen', address: null, city: null, phone: null, email: null, slotStepMin: 15, sortOrder: 3, hours: [],
    }),
  );
  const detail = await asAdmin((client, ctx) => getLocation(client, ctx, id));
  assert.equal(detail?.name, 'Izmenjen');
  assert.equal(detail?.isActive, false);
});

test('arhiviranje čuva stare termine i cene; objekat može da se vrati', async () => {
  const id = await newLocation('Za arhivu');
  const staff = testId();
  await getPool().query(`INSERT INTO staff (id, organization_id, display_name) VALUES ($1, $2, 'Mira')`, [staff, ORG]);
  await getPool().query('INSERT INTO staff_locations (staff_id, location_id) VALUES ($1, $2)', [staff, id]);
  const past = await addAppointment(id, staff, '-2 days');

  const result = await asAdmin((client, ctx) => archiveLocation(client, ctx, id));
  assert.deepEqual(result.staffWithoutOther, ['Mira']);
  assert.equal((await asAdmin((client, ctx) => getLocation(client, ctx, id)))?.isActive, false);
  assert.equal((await getPool().query('SELECT 1 FROM appointments WHERE id = $1', [past])).rowCount, 1);
  assert.equal((await getPool().query('SELECT 1 FROM location_services WHERE location_id = $1', [id])).rowCount, 1);

  await asAdmin((client, ctx) => restoreLocation(client, ctx, id));
  assert.equal((await asAdmin((client, ctx) => getLocation(client, ctx, id)))?.isActive, true);
  await assert.rejects(asAdmin((client, ctx) => restoreLocation(client, ctx, id)), /nije u arhivi/);
  const audit = await getPool().query<{ action: string }>(
    `SELECT action FROM audit_log WHERE organization_id = $1 AND object_id = $2 AND object_type = 'location'`,
    [ORG, id],
  );
  assert.ok(audit.rows.some((r) => r.action === 'locations.archive'));
  assert.ok(audit.rows.some((r) => r.action === 'locations.restore'));
});

test('objekat sa predstojećim terminom ne može u arhivu', async () => {
  const id = await newLocation('Sa terminom');
  const staff = testId();
  await getPool().query(`INSERT INTO staff (id, organization_id, display_name) VALUES ($1, $2, 'Radnik')`, [staff, ORG]);
  await addAppointment(id, staff, '2 days');
  await assert.rejects(asAdmin((client, ctx) => archiveLocation(client, ctx, id)), /zakazanih termina: 1/);
  assert.equal((await asAdmin((client, ctx) => loadLocationUsage(client, ctx, id))).upcoming, 1);
  assert.equal((await asAdmin((client, ctx) => getLocation(client, ctx, id)))?.isActive, true);
});

test('poslednji aktivan objekat ne može u arhivu, ni kad se dva arhiviraju istovremeno', async () => {
  const org = testId();
  const [a, b] = [testId(), testId()];
  await getPool().query(`INSERT INTO organizations (id, name, slug) VALUES ($1, 'Trka', $2)`, [org, `tr-${org.slice(0, 8)}`]);
  try {
    await getPool().query(`INSERT INTO locations (id, organization_id, name) VALUES ($1, $3, 'A'), ($2, $3, 'B')`, [a, b, org]);
    const archive = (id: string) =>
      withTenant(org, async (client) => {
        const ctx = await loadAdminContext(client, { ...session(), activeOrganizationId: org });
        if (!ctx) throw new Error('nema salona');
        return archiveLocation(client, ctx, id);
      });
    const results = await Promise.allSettled([archive(a), archive(b)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    const active = await getPool().query('SELECT 1 FROM locations WHERE organization_id = $1 AND is_active', [org]);
    assert.equal(active.rowCount, 1);
  } finally {
    await getPool().query('DELETE FROM organizations WHERE id = $1', [org]);
  }
});
