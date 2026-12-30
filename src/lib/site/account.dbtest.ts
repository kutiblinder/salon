/**
 * Moj nalog: izmena imena i telefona, i telefon koji salon vidi uz termin.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { testId } from '../test-id';
import type { PoolClient } from 'pg';
import { getPool, withTenant } from '../db';
import { loadPanelContext, type PanelContext, type SalonSession } from '../panel/core';
import { addClientNote, loadClientCard, searchClients } from '../panel/clients';
import { updateClientProfile } from './account';

const ORG = testId();
const LOC = testId();
const SERVICE = testId();
const ANA = testId();
const OWNER = testId();
const ANA_USER = testId();
const MIRA = testId();
const OLD = '+381641111111';
const OTHER = '+381652222222';
const NEW = '+381603333333';

before(async () => {
  await getPool().query(`
    INSERT INTO organizations (id, name, slug) VALUES ('${ORG}', 'Account test', 'acc-${ORG.slice(0, 8)}');
    INSERT INTO locations (id, organization_id, name) VALUES ('${LOC}', '${ORG}', 'A');
    INSERT INTO services (id, organization_id, name) VALUES ('${SERVICE}', '${ORG}', 'Šišanje');
    INSERT INTO users (id, organization_id, email, full_name, phone) VALUES
      ('${OWNER}', '${ORG}', 'vlasnik@test.rs', 'Vlasnik', NULL),
      ('${ANA_USER}', '${ORG}', 'ana@test.rs', 'Ana', NULL),
      ('${MIRA}', '${ORG}', 'mira@test.rs', 'Mira', '${OLD}');
    INSERT INTO memberships (user_id, role, scope, organization_id) VALUES
      ('${OWNER}', 'owner', 'organization', '${ORG}'), ('${ANA_USER}', 'staff', 'organization', '${ORG}');
    INSERT INTO staff (id, organization_id, display_name, user_id) VALUES ('${ANA}', '${ORG}', 'Ana', '${ANA_USER}');
    INSERT INTO staff_locations (staff_id, location_id) VALUES ('${ANA}', '${LOC}');`);
});

after(async () => {
  await getPool().query('DELETE FROM organizations WHERE id = $1', [ORG]);
  await getPool().end();
});

/** offset: SQL interval u odnosu na sada */
async function book(offset: string, name: string, phone: string): Promise<string> {
  const res = await getPool().query<{ id: string }>(
    `INSERT INTO appointments (organization_id, location_id, staff_id, service_id, client_user_id, guest_name, guest_phone,
       starts_at, ends_at, service_name_snapshot, price_snapshot, duration_snapshot_min, status)
     VALUES ($1, $2, $3, $4, $5, $6, $7, now() + $8::interval, now() + $8::interval + interval '30 min', 'Šišanje', 1000, 30, 'confirmed')
     RETURNING id`,
    [ORG, LOC, ANA, SERVICE, MIRA, name, phone, offset],
  );
  return res.rows[0].id;
}

function asOwner<T>(fn: (client: PoolClient, ctx: PanelContext) => Promise<T>) {
  const session: SalonSession = {
    realm: { kind: 'salon', organizationId: ORG, tenant: { id: ORG, name: 'A', slug: 'a', status: 'published', theme: {} } },
    user: { id: OWNER, name: 'V', email: 'v@test.rs', phone: null, organizationId: ORG },
    sessionId: testId(),
    activeOrganizationId: null,
  };
  return withTenant(ORG, async (client) => fn(client, await loadPanelContext(client, session)));
}

const save = (userId: string, name: string, phone: string) =>
  withTenant(ORG, (client) => updateClientProfile(client, ORG, userId, { name, phone }));

test('salon vidi broj unet uz termin; nov broj sa naloga prelazi samo na predstojece', async () => {
  const past = await book('-3 days', 'Mira', OLD);
  const upcoming = await book('2 days', 'Mira', OLD);
  const forMother = await book('3 days', 'Mama', OTHER);

  const card = await asOwner((c, ctx) => loadClientCard(c, ctx, forMother));
  assert.deepEqual([card.name, card.phone, card.appointments.length], ['Mama', OTHER, 1]);
  assert.deepEqual(card.otherPhones.map((o) => o.phone), [OLD]);
  assert.deepEqual((await asOwner((c, ctx) => searchClients(c, ctx, '065 222'))).map((x) => x.name), ['Mama']);

  assert.deepEqual(await save(MIRA, 'Mira', 'nije broj'), { ok: false, error: 'Unesite ispravan broj telefona, npr. 064 123 4567.' });
  assert.equal((await save(MIRA, '  ', '060 333 3333')).ok, false);
  assert.deepEqual(await save(MIRA, ' Mira  Petrović ', '060 333 3333'), { ok: true });

  const user = await getPool().query('SELECT full_name, phone FROM users WHERE id = $1', [MIRA]);
  assert.deepEqual(user.rows[0], { full_name: 'Mira Petrović', phone: NEW });
  const rows = await getPool().query('SELECT id, guest_name, guest_phone FROM appointments WHERE client_user_id = $1 ORDER BY starts_at', [MIRA]);
  assert.deepEqual(rows.rows, [
    { id: past, guest_name: 'Mira', guest_phone: OLD },
    { id: upcoming, guest_name: 'Mira Petrović', guest_phone: NEW },
    { id: forMother, guest_name: 'Mama', guest_phone: OTHER },
  ]);

  // Beleska ostaje na kartonu starog broja; nov karton vodi do njega
  await asOwner((c, ctx) => addClientNote(c, ctx, past, 'Alergija'));
  const fresh = await asOwner((c, ctx) => loadClientCard(c, ctx, upcoming));
  assert.equal(fresh.notes.length, 0);
  assert.deepEqual(fresh.otherPhones.map((o) => [o.phone, o.appointmentId]).sort(), [[OLD, past], [OTHER, forMother]].sort());

  // Licni podaci nisu u audit logu
  const audit = await getPool().query(`SELECT new_value FROM audit_log WHERE organization_id = $1 AND action = 'account.update'`, [ORG]);
  assert.deepEqual(audit.rows, [{ new_value: { changed: ['name', 'phone'] } }]);
});

test('zaposleni menja telefon, ali ne i ime (dolazi iz profila)', async () => {
  assert.deepEqual(await save(ANA_USER, 'Neko Drugi', '064 555 5555'), { ok: true });
  const user = await getPool().query('SELECT full_name, phone FROM users WHERE id = $1', [ANA_USER]);
  assert.deepEqual(user.rows[0], { full_name: 'Ana', phone: '+381645555555' });
});
