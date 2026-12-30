/**
 * Posebno radno vreme i napomene nad pravom bazom: uticaj na slobodne termine, upozorenje za
 * zakazane termine, dozvole i izolacija po salonu.
 */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PoolClient } from 'pg';
import { getAvailability, getOpenDates } from '../availability/load';
import { addDays, localDateOf, weekdayMonday0, zonedTimeToUtcMs } from '../availability/time';
import { getPool, withTenant } from '../db';
import { loadPanelContext, type SalonSession } from '../panel/core';
import { loadSiteLocations, loadSiteNotices } from '../site/load';
import { testId } from '../test-id';
import { UserFacingError } from '../user-error';
import {
  createNotice,
  createPeriod,
  deleteNotice,
  deletePeriod,
  loadNotices,
  loadPeriods,
  panelHoursScope,
  type HoursScope,
  type PeriodInput,
} from './manage';

const TZ = 'Europe/Belgrade';
const [ORG, OTHER, LOC_A, LOC_B, LOC_X, ANA, SERVICE, SHIFT, APPT] = Array.from({ length: 9 }, () => testId());
const [OWNER, MANAGER_A, ANA_USER] = Array.from({ length: 3 }, () => testId());
const now = Date.now();
/** Prvi ponedeljak posle dve nedelje: radni dan, nedelja je zatvorena */
const soon = addDays(localDateOf(now, TZ), 14);
const MONDAY = addDays(soon, (7 - weekdayMonday0(soon)) % 7);
const SUNDAY = addDays(MONDAY, 6);

before(async () => {
  const start = new Date(zonedTimeToUtcMs(MONDAY, '15:00', TZ)).toISOString();
  await getPool().query(`
    INSERT INTO organizations (id, name, slug) VALUES
      ('${ORG}', 'Hours test', 'hr-${ORG.slice(0, 8)}'), ('${OTHER}', 'Drugi', 'hx-${OTHER.slice(0, 8)}');
    INSERT INTO locations (id, organization_id, name, sort_order) VALUES
      ('${LOC_A}', '${ORG}', 'A', 1), ('${LOC_B}', '${ORG}', 'B', 2), ('${LOC_X}', '${OTHER}', 'X', 1);
    INSERT INTO location_hours (location_id, weekday, opens_at, closes_at)
      SELECT l, d, '08:00', '20:00' FROM unnest(ARRAY[${LOC_A}, ${LOC_B}]::bigint[]) l, generate_series(0, 5) d;
    INSERT INTO users (id, organization_id, email, full_name) VALUES
      ('${OWNER}', '${ORG}', 'vlasnik@test.rs', 'V'), ('${MANAGER_A}', '${ORG}', 'men@test.rs', 'M'),
      ('${ANA_USER}', '${ORG}', 'ana@test.rs', 'Ana');
    INSERT INTO memberships (user_id, role, scope, organization_id, location_id) VALUES
      ('${OWNER}', 'owner', 'organization', '${ORG}', NULL),
      ('${MANAGER_A}', 'manager', 'location', '${ORG}', '${LOC_A}'),
      ('${ANA_USER}', 'staff', 'organization', '${ORG}', NULL);
    INSERT INTO staff (id, organization_id, display_name, user_id) VALUES ('${ANA}', '${ORG}', 'Ana', '${ANA_USER}');
    INSERT INTO staff_locations (staff_id, location_id) VALUES ('${ANA}', '${LOC_A}');
    INSERT INTO services (id, organization_id, name) VALUES ('${SERVICE}', '${ORG}', 'Šišanje');
    INSERT INTO location_services (location_id, service_id, price, duration_min) VALUES ('${LOC_A}', '${SERVICE}', 1000, 30);
    INSERT INTO staff_services (staff_id, service_id) VALUES ('${ANA}', '${SERVICE}');
    INSERT INTO shift_templates (id, location_id, name, starts_at, ends_at) VALUES ('${SHIFT}', '${LOC_A}', 'Dan', '08:00', '16:00');
    INSERT INTO weekly_schedule (staff_id, location_id, weekday, shift_template_id)
      SELECT '${ANA}', '${LOC_A}', d, '${SHIFT}' FROM generate_series(0, 6) d;
    INSERT INTO appointments (id, organization_id, location_id, staff_id, service_id, guest_name, guest_phone, starts_at, ends_at,
                              status, price_snapshot, service_name_snapshot, duration_snapshot_min)
      VALUES ('${APPT}', '${ORG}', '${LOC_A}', '${ANA}', '${SERVICE}', 'Gost', '060111', '${start}',
              '${start}'::timestamptz + interval '30 min', 'confirmed', 1000, 'Šišanje', 30);`);
});

after(async () => {
  await getPool().query('DELETE FROM appointments WHERE organization_id = $1', [ORG]);
  await getPool().query('DELETE FROM organizations WHERE id IN ($1, $2)', [ORG, OTHER]);
  await getPool().end();
});

function session(userId: string): SalonSession {
  return {
    realm: {
      kind: 'salon',
      organizationId: ORG,
      tenant: { id: ORG, name: 'Hours test', slug: 'hr', status: 'published', theme: {} },
    },
    user: { id: userId, name: 'u', email: 'u@test.rs', phone: null, organizationId: ORG },
    sessionId: testId(),
    activeOrganizationId: null,
  };
}
const as = <T>(userId: string, fn: (client: PoolClient, scope: HoursScope) => Promise<T>) =>
  withTenant(ORG, async (client) => fn(client, panelHoursScope(await loadPanelContext(client, session(userId)))));

const input = (over: Partial<PeriodInput> = {}): PeriodInput => ({
  locationIds: [LOC_A],
  from: MONDAY,
  to: MONDAY,
  hours: null,
  includeClosedDays: false,
  note: null,
  ...over,
});
const save = (userId: string, over: Partial<PeriodInput> = {}, acknowledged: string[] = []) =>
  as(userId, (client, scope) => createPeriod(client, scope, input(over), acknowledged, now));
const clear = () => getPool().query('DELETE FROM location_hour_periods WHERE organization_id = $1', [ORG]);
const slots = async (date: string) => {
  const found = await withTenant(ORG, (client) =>
    getAvailability(client, { organizationId: ORG, locationId: LOC_A, serviceId: SERVICE, staffId: null, date, nowMs: now }),
  );
  return found!.slots.map((s) => s.start);
};
const at = (date: string, time: string) => new Date(zonedTimeToUtcMs(date, time, TZ)).toISOString();

test('zatvoren dan nema termina, ni u kalendaru; zakazani termin trazi potvrdu', async () => {
  assert.ok((await slots(MONDAY)).length > 0);
  const first = await save(OWNER, { note: 'Božić' });
  assert.equal(first.saved, false);
  assert.deepEqual(!first.saved && first.conflicts.map((c) => [c.id, c.time, c.clientPhone]), [[APPT, '15:00', '060111']]);
  assert.equal((await getPool().query('SELECT 1 FROM location_hour_periods WHERE organization_id = $1', [ORG])).rowCount, 0);

  assert.deepEqual(await save(OWNER, { note: 'Božić' }, [APPT]), { saved: true });
  assert.deepEqual(await slots(MONDAY), []);
  const open = await withTenant(ORG, (client) =>
    getOpenDates(client, {
      organizationId: ORG, locationId: LOC_A, serviceId: SERVICE, staffId: null, from: MONDAY, to: addDays(MONDAY, 1), nowMs: now,
    }),
  );
  assert.deepEqual(open?.dates, [addDays(MONDAY, 1)]);

  // Termin ostaje zakazan i vidi se uz unos
  const [row] = await as(OWNER, (client, scope) => loadPeriods(client, scope, now));
  assert.deepEqual([row.note, row.conflicts.length], ['Božić', 1]);
  const audit = await getPool().query(`SELECT new_value FROM audit_log WHERE organization_id = $1 AND action = 'hours.period.create'`, [ORG]);
  assert.equal(audit.rows[0].new_value.keptAppointments, 1);

  await as(OWNER, (client, scope) => deletePeriod(client, scope, row.id));
  assert.ok((await slots(MONDAY)).length > 0);
});

test('skraceno vreme sece smenu, duze je ne produzava', async () => {
  assert.deepEqual(await save(OWNER, { hours: { start: '10:00', end: '15:30' } }), { saved: true });
  const short = await slots(MONDAY);
  assert.equal(short[0], at(MONDAY, '10:00'));
  assert.equal(short.at(-1), at(MONDAY, '14:30')); // 15:00 je zauzeto, posle 15:30 je zatvoreno
  await clear();
  await save(OWNER, { hours: { start: '06:00', end: '22:00' } });
  const long = await slots(MONDAY);
  assert.deepEqual([long[0], long.at(-1)], [at(MONDAY, '08:00'), at(MONDAY, '15:30')]);
  await clear();
});

test('jedan dan ne moze imati dva posebna radna vremena; unos bez uticaja se odbija', async () => {
  await save(OWNER, { locationIds: [LOC_A, LOC_B], from: SUNDAY, to: addDays(SUNDAY, 3) });
  await assert.rejects(save(OWNER, { locationIds: [LOC_B], from: addDays(SUNDAY, 3), to: addDays(SUNDAY, 5) }), /već ima posebno/);
  // Zastita u bazi i kad provera u kodu ne vidi drugi unos
  await assert.rejects(
    getPool().query(`INSERT INTO location_hour_periods (organization_id, location_id, starts_on, ends_on) VALUES ($1, $2, $3, $3)`, [
      ORG, LOC_A, SUNDAY,
    ]),
    /location_hour_periods_no_overlap/,
  );
  await clear();
  const hours = { start: '10:00', end: '14:00' };
  await assert.rejects(save(OWNER, { from: SUNDAY, to: SUNDAY, hours }), /inače ne radi/);
  assert.deepEqual(await save(OWNER, { from: SUNDAY, to: SUNDAY, hours, includeClosedDays: true }), { saved: true });
  await assert.rejects(save(OWNER, { from: '2020-01-01', to: '2020-01-01' }), /već prošao/);
  await clear();
});

test('menadzer objekta menja samo svoj objekat, zaposleni nista, tudj salon niko', async () => {
  const day = addDays(MONDAY, 1);
  assert.deepEqual(await save(MANAGER_A, { from: day, to: day }), { saved: true });
  await assert.rejects(save(MANAGER_A, { locationIds: [LOC_A, LOC_B], from: SUNDAY, to: SUNDAY }), UserFacingError);
  await assert.rejects(save(ANA_USER, { from: SUNDAY, to: SUNDAY }), UserFacingError);
  await assert.rejects(save(OWNER, { locationIds: [LOC_X], from: SUNDAY, to: SUNDAY }), UserFacingError);

  const seen = await as(ANA_USER, (client, scope) => loadPeriods(client, scope, now));
  assert.deepEqual(seen.map((p) => p.canManage), [false]);
  await assert.rejects(as(ANA_USER, (client, scope) => deletePeriod(client, scope, seen[0].id)), UserFacingError);
  await clear();
});

test('napomena je odmah na sajtu; za ceo salon je objavljuje samo nalog sa dozvolom nad celim salonom', async () => {
  const today = localDateOf(now, TZ);
  const publish = (userId: string, locationId: string | null, body = 'Ponesite gotovinu') =>
    as(userId, (client, scope) => createNotice(client, scope, { locationId, body, from: null, to: null }, now));
  await publish(OWNER, null);
  await publish(MANAGER_A, LOC_A, 'Radovi na ulazu');
  await assert.rejects(publish(MANAGER_A, null), UserFacingError);
  await assert.rejects(publish(MANAGER_A, LOC_B), UserFacingError);
  await assert.rejects(publish(ANA_USER, null), UserFacingError);

  const site = await withTenant(ORG, (client) => loadSiteNotices(client, ORG));
  assert.deepEqual(site.map((n) => [n.body, n.from]), [['Radovi na ulazu', today], ['Ponesite gotovinu', today]]);
  assert.deepEqual(await withTenant(OTHER, (client) => loadSiteNotices(client, OTHER)), []);

  const rows = await as(MANAGER_A, (client, scope) => loadNotices(client, scope, now));
  assert.deepEqual(rows.map((n) => n.canManage), [true, false]);
  await assert.rejects(as(MANAGER_A, (client, scope) => deleteNotice(client, scope, rows[1].id)), UserFacingError);
  await as(OWNER, (client, scope) => deleteNotice(client, scope, rows[1].id));
  assert.equal((await withTenant(ORG, (client) => loadSiteNotices(client, ORG))).length, 1);
});

test('sajt dobija posebno radno vreme uz svoj objekat', async () => {
  const today = localDateOf(now, TZ);
  await getPool().query(`INSERT INTO location_hour_periods (organization_id, location_id, starts_on, ends_on) VALUES ($1, $2, $3, $3)`, [
    ORG, LOC_B, today,
  ]);
  const locations = await withTenant(ORG, (client) => loadSiteLocations(client, ORG));
  assert.deepEqual(locations.map((l) => l.special.periods.map((p) => p.from)), [[], [today]]);
});
