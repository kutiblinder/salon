/**
 * Panel zaposlenih nad pravom bazom: profil, lokacije/usluge, nalog, own_only nema staff.manage.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { testId } from '../test-id';
import type { PoolClient } from 'pg';
import { getPool, withTenant } from '../db';
import { loginDeniedReason } from '../auth/access';
import { loadPanelContext, PanelError, type PanelContext, type SalonSession } from './core';
import { loadSiteStaff } from '../site/load';
import { archiveStaff, createStaff, createStaffLogin, getStaff, listStaff, restoreStaff, updateStaff } from './staff';

const ORG = testId();
const LOC_A = testId();
const LOC_B = testId();
const SERVICE = testId();
const OWNER_USER = testId();
const ANA_USER = testId();
const ANA = testId();

before(async () => {
  await getPool().query(`
    INSERT INTO organizations (id, name, slug) VALUES ('${ORG}', 'Staff test', 'stf-${ORG.slice(0, 8)}');
    INSERT INTO locations (id, organization_id, name) VALUES
      ('${LOC_A}', '${ORG}', 'A'), ('${LOC_B}', '${ORG}', 'B');
    INSERT INTO services (id, organization_id, name) VALUES ('${SERVICE}', '${ORG}', 'Šišanje');
    INSERT INTO users (id, organization_id, email, full_name) VALUES
      ('${OWNER_USER}', '${ORG}', 'vlasnik@test.rs', 'Vlasnik'), ('${ANA_USER}', '${ORG}', 'ana@test.rs', 'Ana');
    INSERT INTO memberships (user_id, role, scope, organization_id) VALUES
      ('${OWNER_USER}', 'owner', 'organization', '${ORG}'), ('${ANA_USER}', 'staff', 'organization', '${ORG}');
    INSERT INTO staff (id, organization_id, display_name, user_id) VALUES ('${ANA}', '${ORG}', 'Ana', '${ANA_USER}');
    INSERT INTO staff_locations (staff_id, location_id) VALUES ('${ANA}', '${LOC_A}');`);
});

after(async () => {
  await getPool().query('DELETE FROM organizations WHERE id = $1', [ORG]);
  await getPool().end();
});

function session(userId: string): SalonSession {
  return {
    realm: {
      kind: 'salon',
      organizationId: ORG,
      tenant: { id: ORG, name: 'Staff test', slug: 'stf', status: 'published', theme: {} },
    },
    user: { id: userId, name: 'u', email: 'u@test.rs', phone: null, organizationId: ORG },
    sessionId: testId(),
    activeOrganizationId: null,
  };
}

function asUser<T>(userId: string, fn: (client: PoolClient, ctx: PanelContext) => Promise<T>) {
  return withTenant(ORG, async (client) => fn(client, await loadPanelContext(client, session(userId))));
}

test('zaposleni nema staff.manage: ne moze da pravi profil', async () => {
  await assert.rejects(
    asUser(ANA_USER, (client, ctx) =>
      createStaff(client, ctx, {
        name: 'Bojan',
        title: null,
        bio: null,
        sortOrder: 0,
        locationIds: [LOC_A],
        services: [],
      }),
    ),
    PanelError,
  );
});

test('vlasnik pravi zaposlenog sa lokacijom i uslugom; audit', async () => {
  const created = await asUser(OWNER_USER, (client, ctx) =>
    createStaff(client, ctx, {
      name: 'Bojan',
      title: 'Barber',
      bio: null,
      sortOrder: 2,
      locationIds: [LOC_A, LOC_B],
      services: [{ serviceId: SERVICE, durationOverrideMin: 45 }],
    }),
  );
  const detail = await asUser(OWNER_USER, (client, ctx) => getStaff(client, ctx, created.id));
  assert.ok(detail);
  assert.equal(detail.name, 'Bojan');
  assert.equal(detail.title, 'Barber');
  assert.deepEqual(detail.locationIds.sort(), [LOC_A, LOC_B].sort());
  assert.equal(detail.services[0].durationOverrideMin, 45);
  const audit = await getPool().query(`SELECT action FROM audit_log WHERE object_id = $1 AND organization_id = $2`, [created.id, ORG]);
  assert.ok(audit.rows.some((r) => r.action === 'staff.create'));
});

test('skidanje lokacije brise smenu na toj lokaciji', async () => {
  const created = await asUser(OWNER_USER, (client, ctx) =>
    createStaff(client, ctx, {
      name: 'Cica',
      title: null,
      bio: null,
      sortOrder: 0,
      locationIds: [LOC_A, LOC_B],
      services: [],
    }),
  );
  const tpl = testId();
  await getPool().query(
    `INSERT INTO shift_templates (id, location_id, name, starts_at, ends_at) VALUES ($1, $2, 'Dan', '09:00', '17:00')`,
    [tpl, LOC_B],
  );
  await getPool().query(
    `INSERT INTO weekly_schedule (staff_id, location_id, weekday, shift_template_id) VALUES ($1, $2, 0, $3)`,
    [created.id, LOC_B, tpl],
  );
  await asUser(OWNER_USER, (client, ctx) =>
    updateStaff(client, ctx, {
      staffId: created.id,
      name: 'Cica',
      title: null,
      bio: null,
      sortOrder: 0,
      locationIds: [LOC_A],
      services: [],
    }),
  );
  const leftover = await getPool().query(
    `SELECT 1 FROM weekly_schedule WHERE staff_id = $1 AND location_id = $2`,
    [created.id, LOC_B],
  );
  assert.equal(leftover.rowCount, 0);
});

test('cuvanje profila ne brise vezu sa iskljucenom uslugom', async () => {
  const off = testId();
  await getPool().query(`INSERT INTO services (id, organization_id, name) VALUES ($1, $2, 'Farbanje')`, [off, ORG]);
  const profile = { name: 'Vera', title: null, bio: null, sortOrder: 0, locationIds: [LOC_A] };
  const created = await asUser(OWNER_USER, (client, ctx) =>
    createStaff(client, ctx, {
      ...profile,
      services: [
        { serviceId: SERVICE, durationOverrideMin: null },
        { serviceId: off, durationOverrideMin: 90 },
      ],
    }),
  );
  await getPool().query('UPDATE services SET is_active = false WHERE id = $1', [off]);
  // Forma ne prikazuje iskljucenu uslugu; aktivna je odstiklirana
  await asUser(OWNER_USER, (client, ctx) => updateStaff(client, ctx, { ...profile, staffId: created.id, services: [] }));
  const rows = await getPool().query(`SELECT service_id, duration_override_min FROM staff_services WHERE staff_id = $1`, [created.id]);
  assert.deepEqual(rows.rows, [{ service_id: off, duration_override_min: 90 }]);
});

test('nalog: novi email dobija lozinku; isti email u salonu se veze', async () => {
  const created = await asUser(OWNER_USER, (client, ctx) =>
    createStaff(client, ctx, {
      name: 'Darko',
      title: null,
      bio: null,
      sortOrder: 0,
      locationIds: [LOC_A],
      services: [],
    }),
  );
  const login = await asUser(OWNER_USER, (client, ctx) =>
    createStaffLogin(client, ctx, { staffId: created.id, email: 'darko@test.rs', password: 'lozinka-8-znakova' }),
  );
  assert.equal(login.kind, 'created');
  assert.equal(login.password, 'lozinka-8-znakova');
  const user = await getPool().query(`SELECT email FROM users WHERE id = (SELECT user_id FROM staff WHERE id = $1)`, [
    created.id,
  ]);
  assert.equal(user.rows[0].email, 'darko@test.rs');
  const loginAudit = await getPool().query<{ new_value: { password?: string; linkedExisting: boolean } }>(
    `SELECT new_value FROM audit_log WHERE action = 'staff.login.create' AND object_id = $1 AND organization_id = $2`,
    [created.id, ORG],
  );
  assert.equal(loginAudit.rows[0].new_value.password, undefined);
  assert.equal(loginAudit.rows[0].new_value.linkedExisting, false);

  const other = await asUser(OWNER_USER, (client, ctx) =>
    createStaff(client, ctx, {
      name: 'Ema',
      title: null,
      bio: null,
      sortOrder: 0,
      locationIds: [LOC_A],
      services: [],
    }),
  );
  await assert.rejects(
    asUser(OWNER_USER, (client, ctx) =>
      createStaffLogin(client, ctx, { staffId: other.id, email: 'darko@test.rs', password: null }),
    ),
    /vezan/,
  );

  const clientUser = testId();
  await getPool().query(
    `INSERT INTO users (id, organization_id, email, full_name) VALUES ($1, $2, 'klijent@test.rs', 'Klijent')`,
    [clientUser, ORG],
  );
  const linked = await asUser(OWNER_USER, (client, ctx) =>
    createStaffLogin(client, ctx, { staffId: other.id, email: 'klijent@test.rs', password: null }),
  );
  // Klijent se sam registrovao (email nepotvrdjen): dobija novu lozinku
  assert.equal(linked.kind, 'reset');
  const membership = await getPool().query(
    `SELECT role FROM memberships WHERE user_id = $1 AND role = 'staff'`,
    [clientUser],
  );
  assert.equal(membership.rowCount, 1);
});

async function newStaff(name: string, locationIds: string[]) {
  const created = await asUser(OWNER_USER, (client, ctx) =>
    createStaff(client, ctx, { name, title: null, bio: null, sortOrder: 0, locationIds, services: [] }),
  );
  return created.id;
}

/** offset: SQL interval u odnosu na sada, npr. '-3 days' */
async function addAppointment(staffId: string, offset: string): Promise<string> {
  const res = await getPool().query<{ id: string }>(
    `INSERT INTO appointments (
       organization_id, location_id, staff_id, service_id, guest_name, guest_phone,
       starts_at, ends_at, service_name_snapshot, price_snapshot, duration_snapshot_min, status
     ) VALUES ($1, $2, $3, $4, 'Gost', '060', now() + $5::interval, now() + $5::interval + interval '30 min',
               'Šišanje', 1000, 30, 'confirmed') RETURNING id`,
    [ORG, LOC_A, staffId, SERVICE, offset],
  );
  return res.rows[0].id;
}

test('arhiviranje čuva termine i nalog, gasi prijavu; vraćanje je ponovo uključuje', async () => {
  const id = await newStaff('Hana', [LOC_A]);
  await asUser(OWNER_USER, (client, ctx) =>
    createStaffLogin(client, ctx, { staffId: id, email: 'hana@test.rs', password: 'lozinka-8-znakova' }),
  );
  const user = await getPool().query<{ id: string }>(`SELECT id FROM users WHERE email = 'hana@test.rs' AND organization_id = $1`, [ORG]);
  const userId = user.rows[0].id;
  const sessionId = testId();
  await getPool().query(
    `INSERT INTO sessions (id, token, user_id, organization_id, expires_at)
     VALUES ($1, $2, $3, $4, now() + interval '1 day')`,
    [sessionId, `tok-${sessionId}`, userId, ORG],
  );
  const past = await addAppointment(id, '-3 days');

  assert.deepEqual(await asUser(OWNER_USER, (client, ctx) => archiveStaff(client, ctx, id, [])), { archived: true });

  const detail = await asUser(OWNER_USER, (client, ctx) => getStaff(client, ctx, id));
  assert.equal(detail?.isActive, false);
  assert.equal(detail?.email, 'hana@test.rs');
  assert.equal((await getPool().query('SELECT 1 FROM appointments WHERE id = $1', [past])).rowCount, 1);
  assert.equal((await getPool().query('SELECT 1 FROM sessions WHERE id = $1', [sessionId])).rowCount, 0);
  const denied = () => withTenant(ORG, (client) => loginDeniedReason(client, { organizationId: ORG, userId }));
  assert.match((await denied()) ?? '', /deaktiviran/);
  const team = await withTenant(ORG, (client) => loadSiteStaff(client, ORG));
  assert.ok(!team.some((s) => s.id === id));

  await asUser(OWNER_USER, (client, ctx) => restoreStaff(client, ctx, id));
  assert.equal(await denied(), null);
  const audit = await getPool().query<{ action: string }>(`SELECT action FROM audit_log WHERE object_id = $1 AND organization_id = $2`, [id, ORG]);
  assert.ok(audit.rows.some((r) => r.action === 'staff.archive'));
  assert.ok(audit.rows.some((r) => r.action === 'staff.restore'));
});

test('predstojeći termini traže potvrdu baš za njih i ostaju zakazani', async () => {
  const id = await newStaff('Goran', [LOC_A]);
  const first = await addAppointment(id, '2 days');
  const asked = await asUser(OWNER_USER, (client, ctx) => archiveStaff(client, ctx, id, []));
  assert.ok(!asked.archived);
  assert.deepEqual(asked.upcoming.map((a) => [a.id, a.clientName, a.locationName]), [[first, 'Gost', 'A']]);

  // Termin stigao posle upozorenja: stara potvrda ne važi
  const second = await addAppointment(id, '3 days');
  const again = await asUser(OWNER_USER, (client, ctx) => archiveStaff(client, ctx, id, [first]));
  assert.ok(!again.archived);
  assert.equal((await asUser(OWNER_USER, (client, ctx) => getStaff(client, ctx, id)))?.isActive, true);

  const done = await asUser(OWNER_USER, (client, ctx) => archiveStaff(client, ctx, id, [first, second]));
  assert.ok(done.archived);
  const kept = await getPool().query(`SELECT 1 FROM appointments WHERE staff_id = $1 AND status = 'confirmed'`, [id]);
  assert.equal(kept.rowCount, 2);
  const list = await asUser(OWNER_USER, (client, ctx) => listStaff(client, ctx));
  assert.equal(list.find((s) => s.id === id)?.upcoming, 2);
});

test('zaposleni nema staff.manage: ne može da arhivira ni da vrati', async () => {
  const id = await newStaff('Iva', [LOC_A]);
  await assert.rejects(asUser(ANA_USER, (client, ctx) => archiveStaff(client, ctx, id, [])), PanelError);
  await assert.rejects(asUser(ANA_USER, (client, ctx) => restoreStaff(client, ctx, id)), PanelError);
});

test('izmena profila ne skida radnika sa arhiviranog objekta ni smene na njemu', async () => {
  const id = await newStaff('Jova', [LOC_A, LOC_B]);
  const onlyB = await newStaff('Kaća', [LOC_B]);
  const tpl = testId();
  await getPool().query(
    `INSERT INTO shift_templates (id, location_id, name, starts_at, ends_at) VALUES ($1, $2, 'Jutro', '08:00', '14:00')`,
    [tpl, LOC_B],
  );
  await getPool().query(`INSERT INTO weekly_schedule (staff_id, location_id, weekday, shift_template_id) VALUES ($1, $2, 0, $3)`, [id, LOC_B, tpl]);
  await getPool().query('UPDATE locations SET is_active = false WHERE id = $1', [LOC_B]);
  try {
    await asUser(OWNER_USER, (client, ctx) =>
      updateStaff(client, ctx, { staffId: id, name: 'Jova', title: null, bio: null, sortOrder: 0, locationIds: [LOC_A], services: [] }),
    );
    const detail = await asUser(OWNER_USER, (client, ctx) => getStaff(client, ctx, id));
    assert.deepEqual(detail?.locationIds.sort(), [LOC_A, LOC_B].sort());
    assert.equal((await getPool().query('SELECT 1 FROM weekly_schedule WHERE staff_id = $1', [id])).rowCount, 1);
    // Ko radi samo na arhiviranom objektu nije u timu na sajtu
    const team = await withTenant(ORG, (client) => loadSiteStaff(client, ORG));
    assert.ok(team.some((s) => s.id === id));
    assert.ok(!team.some((s) => s.id === onlyB));
    const list = await asUser(OWNER_USER, (client, ctx) => listStaff(client, ctx));
    assert.equal(list.find((s) => s.id === onlyB)?.hasActiveLocation, false);
    assert.equal(list.find((s) => s.id === id)?.hasActiveLocation, true);
  } finally {
    await getPool().query('UPDATE locations SET is_active = true WHERE id = $1', [LOC_B]);
  }
});
