/**
 * Admin pregled audit logova: samo salon iz sesije, najnoviji prvi.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { testId } from '../test-id';
import type { PoolClient } from 'pg';
import { writeAudit } from '../audit';
import { getPool, withTenant } from '../db';
import { listAuditLogs } from './audit';
import { loadAdminContext, AdminError, type AdminContext, type PlatformSession } from './core';

const ORG = testId();
const OTHER = testId();
const ADMIN_USER = testId();
const OWNER_USER = testId();

before(async () => {
  await getPool().query(`
    INSERT INTO organizations (id, name, slug, status) VALUES
      ('${ORG}', 'Audit salon', 'au-${ORG.slice(0, 8)}', 'draft'),
      ('${OTHER}', 'Other salon', 'ao-${OTHER.slice(0, 8)}', 'published');
    INSERT INTO users (id, organization_id, email, full_name) VALUES
      ('${ADMIN_USER}', NULL, 'admin-audit@test.rs', 'Admin'),
      ('${OWNER_USER}', '${ORG}', 'owner-audit@test.rs', 'Vlasnik');
    INSERT INTO memberships (user_id, role, scope, organization_id) VALUES
      ('${ADMIN_USER}', 'admin', 'platform', NULL),
      ('${OWNER_USER}', 'owner', 'organization', '${ORG}');
  `);
});

after(async () => {
  await getPool().query('DELETE FROM organizations WHERE id IN ($1, $2)', [ORG, OTHER]);
  await getPool().query('DELETE FROM users WHERE id = $1', [ADMIN_USER]);
  await getPool().end();
});

function session(activeOrganizationId: string | null): PlatformSession {
  return {
    realm: { kind: 'platform' },
    user: { id: ADMIN_USER, name: 'Admin', email: 'admin-audit@test.rs', phone: null, organizationId: null },
    sessionId: testId(),
    activeOrganizationId,
  };
}

function asAdmin<T>(orgId: string, fn: (client: PoolClient, ctx: AdminContext) => Promise<T>) {
  return withTenant(orgId, async (client) => {
    const ctx = await loadAdminContext(client, session(orgId));
    if (!ctx) throw new AdminError('nema salona');
    return fn(client, ctx);
  });
}

test('lista samo zapise izabranog salona, najnoviji prvi, sa imenom naloga', async () => {
  await asAdmin(ORG, async (client, ctx) => {
    await writeAudit(client, {
      organizationId: ctx.organizationId,
      userId: ADMIN_USER,
      action: 'content.update',
      objectType: 'organization',
      objectId: ORG,
      oldValue: { name: 'Staro' },
      newValue: { name: 'Novo' },
    });
    await writeAudit(client, {
      organizationId: ctx.organizationId,
      userId: OWNER_USER,
      action: 'appointment.create',
      objectType: 'appointment',
      objectId: '99',
    });
  });
  await asAdmin(OTHER, async (client, ctx) => {
    await writeAudit(client, {
      organizationId: ctx.organizationId,
      userId: ADMIN_USER,
      action: 'gallery.create',
      objectType: 'gallery_item',
      objectId: '1',
    });
  });

  const rows = await asAdmin(ORG, (client, ctx) => listAuditLogs(client, ctx));
  assert.ok(rows.length >= 2);
  assert.equal(rows[0].action, 'appointment.create');
  assert.equal(rows[0].actorName, 'Vlasnik');
  assert.equal(rows[0].actorEmail, 'owner-audit@test.rs');
  assert.equal(rows[1].action, 'content.update');
  assert.deepEqual(rows[1].newValue, { name: 'Novo' });
  assert.equal(
    rows.some((r) => r.action === 'gallery.create'),
    false,
  );
});

test('bez naloga (skripta) ostaje u listi kao zapis bez glumca', async () => {
  await asAdmin(ORG, async (client, ctx) => {
    await writeAudit(client, {
      organizationId: ctx.organizationId,
      userId: null,
      action: 'user.create',
      objectType: 'membership',
      objectId: OWNER_USER,
      newValue: { email: 'x@y.rs', password: 'ne-sme' },
    });
  });
  const rows = await asAdmin(ORG, (client, ctx) => listAuditLogs(client, ctx, 1));
  assert.equal(rows[0].action, 'user.create');
  assert.equal(rows[0].actorName, null);
  assert.equal(rows[0].actorEmail, null);
  assert.deepEqual(rows[0].newValue, { email: 'x@y.rs', password: 'ne-sme' });
});

test('uz zapis stoji naziv objekta, a ne samo ID', async () => {
  const ids = { loc: testId(), service: testId(), staff: testId(), tpl: testId() };
  await getPool().query(`
    INSERT INTO locations (id, organization_id, name) VALUES ('${ids.loc}', '${ORG}', 'Zemun');
    INSERT INTO services (id, organization_id, name) VALUES ('${ids.service}', '${ORG}', 'Fade');
    INSERT INTO staff (id, organization_id, display_name) VALUES ('${ids.staff}', '${ORG}', 'Mila');
    INSERT INTO shift_templates (id, location_id, name, starts_at, ends_at) VALUES ('${ids.tpl}', '${ids.loc}', 'Prva', '08:00', '15:00');`);
  const appointment = await getPool().query<{ id: string }>(
    `INSERT INTO appointments (organization_id, location_id, staff_id, service_id, guest_name, guest_phone,
       starts_at, ends_at, service_name_snapshot, price_snapshot, duration_snapshot_min)
     VALUES ($1, $2, $3, $4, 'Gost', '060', '2026-11-02T08:00Z', '2026-11-02T08:30Z', 'Fade', 1000, 30) RETURNING id`,
    [ORG, ids.loc, ids.staff, ids.service],
  );
  const cases: { type: string; id: string; name: string | null; oldValue?: unknown; newValue?: unknown }[] = [
    { type: 'service', id: ids.service, name: 'Fade' },
    { type: 'location', id: ids.loc, name: 'Zemun' },
    { type: 'staff', id: ids.staff, name: 'Mila' },
    { type: 'shift_template', id: ids.tpl, name: 'Prva' },
    { type: 'weekly_schedule', id: `${ids.staff}:0`, name: 'Mila, ponedeljak' },
    { type: 'schedule_exception', id: `${ids.staff}:2026-11-02`, name: 'Mila, 2.11.2026.' },
    { type: 'time_off', id: '5', name: 'Mila', newValue: { staffId: ids.staff } },
    { type: 'location_hour_period', id: '5', name: 'Zemun', oldValue: { locationId: ids.loc } },
    { type: 'appointment', id: appointment.rows[0].id, name: 'Fade, 2.11.2026. 09:00' },
    { type: 'user', id: OWNER_USER, name: 'Vlasnik' },
    { type: 'organization_domain', id: 'frizer.rs', name: 'frizer.rs' },
    // Obrisan objekat: naziv iz zapisa, inace null (stranica prikaze ID)
    { type: 'shift_template', id: '999999999999', name: 'Stara smena', oldValue: { name: 'Stara smena' } },
    { type: 'client_note', id: '7', name: null },
    // Objekat drugog salona se ne otkriva
    { type: 'user', id: ADMIN_USER, name: null },
  ];
  await asAdmin(ORG, async (client, ctx) => {
    for (const c of cases) {
      await writeAudit(client, {
        organizationId: ctx.organizationId,
        userId: null,
        action: 'x',
        objectType: c.type,
        objectId: c.id,
        oldValue: c.oldValue,
        newValue: c.newValue,
      });
    }
  });
  const rows = await asAdmin(ORG, (client, ctx) => listAuditLogs(client, ctx, cases.length));
  assert.deepEqual(rows.reverse().map((r) => [r.objectType, r.objectName]), cases.map((c) => [c.type, c.name]));
});
