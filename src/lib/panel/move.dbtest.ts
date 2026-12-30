/**
 * Premestanje termina, upozorenje kod odsustva i karton klijenta nad pravom bazom.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PoolClient } from 'pg';
import { testId } from '../test-id';
import { getPool, withTenant } from '../db';
import { addDays, localDateOf, zonedTimeToUtcMs } from '../availability/time';
import { createGuestAppointment } from '../appointments/create';
import { cancelByToken } from '../appointments/manage';
import { queueReminders } from '../email/appointments';
import { loadDayAppointments } from './appointments';
import { addClientNote, deleteClientNote, loadClientCard, searchClients } from './clients';
import { loadPanelContext, PanelError, type PanelContext, type SalonSession } from './core';
import { loadMoveSlots, moveAppointment, type MoveInput } from './move';
import { createTimeOffChecked, fullDayRange, loadTimeOffConflicts } from './time-off';

const TZ = 'Europe/Belgrade';
const ORG = testId();
const LOC = testId();
const SERVICE = testId();
const OTHER_SERVICE = testId();
const ANA = testId();
const BOJAN = testId();
const CECA = testId();
const OWNER = testId();
const ANA_USER = testId();
const BOJAN_USER = testId();
const SHIFT = testId();
const DATE = addDays(localDateOf(Date.now(), TZ), 7);
const at = (hm: string, date = DATE) => zonedTimeToUtcMs(date, hm, TZ);
const GUEST = 'gost@example.com';

before(async () => {
  await getPool().query(`
    INSERT INTO organizations (id, name, slug, status) VALUES ('${ORG}', 'Move test', 'move-${ORG}', 'published');
    INSERT INTO locations (id, organization_id, name) VALUES ('${LOC}', '${ORG}', 'Lok');
    INSERT INTO services (id, organization_id, name) VALUES ('${SERVICE}', '${ORG}', 'Šišanje'), ('${OTHER_SERVICE}', '${ORG}', 'Boja');
    INSERT INTO location_services (location_id, service_id, price, duration_min) VALUES ('${LOC}', '${SERVICE}', 1500, 30);
    INSERT INTO users (id, organization_id, email, full_name) VALUES ('${OWNER}', '${ORG}', 'vlasnik@example.com', 'Vlasnik'),
      ('${ANA_USER}', '${ORG}', 'ana@example.com', 'Ana'), ('${BOJAN_USER}', '${ORG}', 'bojan@example.com', 'Bojan');
    INSERT INTO memberships (user_id, role, scope, organization_id) VALUES ('${OWNER}', 'owner', 'organization', '${ORG}'),
      ('${ANA_USER}', 'staff', 'organization', '${ORG}'), ('${BOJAN_USER}', 'staff', 'organization', '${ORG}');
    INSERT INTO staff (id, organization_id, display_name, user_id) VALUES ('${ANA}', '${ORG}', 'Ana', '${ANA_USER}'),
      ('${BOJAN}', '${ORG}', 'Bojan', '${BOJAN_USER}'), ('${CECA}', '${ORG}', 'Ceca', NULL);
    INSERT INTO staff_locations (staff_id, location_id) SELECT s, '${LOC}' FROM unnest(ARRAY['${ANA}','${BOJAN}','${CECA}']::bigint[]) s;
    INSERT INTO staff_services (staff_id, service_id, duration_override_min) VALUES
      ('${ANA}', '${SERVICE}', NULL), ('${BOJAN}', '${SERVICE}', 45), ('${CECA}', '${OTHER_SERVICE}', NULL);
    INSERT INTO shift_templates (id, location_id, name, starts_at, ends_at) VALUES ('${SHIFT}', '${LOC}', 'Dan', '09:00', '17:00');
    INSERT INTO weekly_schedule (staff_id, location_id, weekday, shift_template_id)
      SELECT s, '${LOC}', d, '${SHIFT}' FROM unnest(ARRAY['${ANA}','${BOJAN}','${CECA}']::bigint[]) s, generate_series(0, 6) d;`);
});

beforeEach(async () => {
  for (const table of ['appointments', 'client_notes', 'email_outbox']) {
    await getPool().query(`DELETE FROM ${table} WHERE organization_id = $1`, [ORG]);
  }
  await getPool().query('DELETE FROM time_off WHERE staff_id = ANY($1::bigint[])', [[ANA, BOJAN, CECA]]);
});

after(async () => {
  await getPool().query('DELETE FROM organizations WHERE id = $1', [ORG]);
  await getPool().end();
});

function as<T>(userId: string, fn: (client: PoolClient, ctx: PanelContext) => Promise<T>) {
  const session: SalonSession = {
    realm: { kind: 'salon', organizationId: ORG, tenant: { id: ORG, name: 'Move test', slug: 'move', status: 'published', theme: {} } },
    user: { id: userId, name: 'u', email: 'u@example.com', phone: null, organizationId: ORG },
    sessionId: testId(),
    activeOrganizationId: null,
  };
  return withTenant(ORG, async (client) => fn(client, await loadPanelContext(client, session)));
}

async function book(hm: string, staffId = ANA, guest: Partial<{ name: string; phone: string }> = {}) {
  const r = await withTenant(ORG, (c) =>
    createGuestAppointment(
      c,
      ORG,
      { locationId: LOC, serviceId: SERVICE, staffId, startMs: at(hm), note: null, guest: { name: 'Mira Petrović', phone: '+381641112223', email: GUEST, ...guest } },
      Date.now(),
    ),
  );
  assert.ok(r.ok);
  return { id: r.appointment.id, token: r.token };
}

const input = (id: string, over: Partial<MoveInput> = {}): MoveInput => ({
  appointmentId: id,
  staffId: BOJAN,
  startMs: at('12:00'),
  fromStaffId: ANA,
  fromStartMs: at('10:00'),
  clientAgreed: true,
  agreedVia: 'phone',
  ...over,
});
const move = (user: string, i: MoveInput) => as(user, (c, ctx) => moveAppointment(c, ctx, i, Date.now()));
const row = async (id: string) =>
  (await getPool().query(`SELECT staff_id, starts_at, ends_at, duration_snapshot_min AS min, price_snapshot::text AS price FROM appointments WHERE id = $1`, [id])).rows[0];

test('bez pristanka klijenta termin se ne premesta', async () => {
  const { id } = await book('10:00');
  await assert.rejects(move(OWNER, input(id, { clientAgreed: false })), /pitajte klijenta/);
  await assert.rejects(move(OWNER, input(id, { agreedVia: 'nagadjanje' as never })), /pitajte klijenta/);
  // Isto vazi i kad se menja samo vreme
  await assert.rejects(move(OWNER, input(id, { staffId: ANA, clientAgreed: false })), /pitajte klijenta/);
  assert.equal((await row(id)).staff_id, ANA);
});

test('premestanje kod drugog radnika: trajanje novog radnika, ista cena, trag ko je pitao klijenta', async () => {
  const { id } = await book('10:00');
  assert.deepEqual(await move(OWNER, input(id)), { date: DATE, locationId: LOC });
  const r = await row(id);
  assert.equal(r.staff_id, BOJAN);
  assert.equal(r.starts_at.getTime(), at('12:00'));
  assert.equal(r.ends_at.getTime(), at('12:45'));
  assert.equal(r.min, 45);
  assert.equal(r.price, '1500.00');

  const [a] = await as(OWNER, (c, ctx) => loadDayAppointments(c, ctx, ctx.locations[0], DATE));
  assert.equal(a.lastMove?.oldStaffName, 'Ana');
  assert.equal(Date.parse(a.lastMove!.oldStartsAt), at('10:00'));
  assert.equal(a.lastMove?.agreedVia, 'phone');
  assert.equal(a.lastMove?.movedBy, 'Vlasnik');
  const audit = await getPool().query(`SELECT new_value FROM audit_log WHERE organization_id = $1 AND action = 'appointment.move' AND object_id = $2`, [ORG, id]);
  assert.equal(audit.rows[0].new_value.clientAgreedVia, 'phone');
});

test('poruke: klijent dobija staro i novo vreme, radnici obavestenje, onaj ko premesta ne', async () => {
  const { id } = await book('10:00');
  await move(OWNER, input(id));
  const res = await getPool().query(
    `SELECT kind, to_email::text AS "to", body, status FROM email_outbox WHERE organization_id = $1 AND kind LIKE '%.%' ORDER BY id`,
    [ORG],
  );
  assert.equal(res.rows.find((r) => r.kind === 'appointment.confirmed').status, 'cancelled');
  const client = res.rows.find((r) => r.kind === 'appointment.moved');
  assert.equal(client.to, GUEST);
  assert.match(client.body, /Ranije: .*10:00, kod: Ana/);
  assert.match(client.body, /Kod: Bojan\nVreme: .*12:00/);
  const workers = () => res.rows.filter((r) => r.kind === 'salon.moved').map((r) => r.to).sort();
  assert.deepEqual(workers(), ['ana@example.com', 'bojan@example.com']);

  await getPool().query('DELETE FROM email_outbox WHERE organization_id = $1', [ORG]);
  await move(BOJAN_USER, input(id, { startMs: at('14:00'), fromStaffId: BOJAN, fromStartMs: at('12:00') }));
  const own = await getPool().query(`SELECT 1 FROM email_outbox WHERE organization_id = $1 AND kind = 'salon.moved'`, [ORG]);
  assert.equal(own.rowCount, 0);
});

test('zaposleni pomera samo svoj termin i ne moze ga prebaciti kolegi', async () => {
  const { id } = await book('10:00');
  await assert.rejects(move(BOJAN_USER, input(id)), PanelError);
  await assert.rejects(move(ANA_USER, input(id)), PanelError);
  await move(ANA_USER, input(id, { staffId: ANA }));
  assert.equal((await row(id)).starts_at.getTime(), at('12:00'));
});

test('saglasnost vazi samo za stanje koje je korisnik video', async () => {
  const { id } = await book('10:00');
  await move(OWNER, input(id));
  await assert.rejects(move(OWNER, input(id, { startMs: at('15:00') })), /međuvremenu/);
});

test('zauzeto vreme, radnik bez te usluge i isti termin se odbijaju', async () => {
  const { id } = await book('10:00');
  await book('12:00', BOJAN);
  await assert.rejects(move(OWNER, input(id)), /nije slobodan/);
  await assert.rejects(move(OWNER, input(id, { staffId: CECA })), /ne radi ovu uslugu/);
  await assert.rejects(move(OWNER, input(id, { staffId: ANA, startMs: at('10:00') })), /drugo vreme/);
  // Preklapanje sa samim sobom nije zauzetost
  const { starts } = await as(OWNER, (c, ctx) => loadMoveSlots(c, ctx, { appointmentId: id, staffId: ANA, date: DATE }, Date.now()));
  assert.ok(starts.includes(new Date(at('10:15')).toISOString()));
  assert.ok(!starts.includes(new Date(at('10:00')).toISOString()));
});

test('trka: dva termina se u isto vreme premestaju na isto mesto, uspeva jedan', async () => {
  const a = await book('10:00');
  const b = await book('11:00');
  const results = await Promise.allSettled([
    move(OWNER, input(a.id)),
    move(OWNER, input(b.id, { fromStartMs: at('11:00') })),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
  const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.ok(failed.reason instanceof PanelError, String(failed.reason));
});

test('otkazan termin se ne premesta', async () => {
  const { id, token } = await book('10:00');
  await withTenant(ORG, (c) => cancelByToken(c, ORG, token));
  await assert.rejects(move(OWNER, input(id)), /ne može da se premesti/);
});

test('posle premestanja podsetnik ide i za novo vreme', async () => {
  const { id } = await book('10:00');
  const shift = (h: number) =>
    getPool().query(
      `UPDATE appointments SET starts_at = now() + make_interval(hours => $2), ends_at = now() + make_interval(hours => $2, mins => 30),
              created_at = now() - interval '9 days' WHERE id = $1`,
      [id, h],
    );
  const remind = () => withTenant(ORG, (c) => queueReminders(c, ORG));
  await shift(20);
  assert.equal(await remind(), 1);
  assert.equal(await remind(), 0);
  await shift(23);
  assert.equal(await remind(), 1);
});

test('odsustvo preko zakazanih termina se cuva tek kad ih korisnik potvrdi', async () => {
  const { id } = await book('10:00');
  await book('11:00', BOJAN);
  const range = fullDayRange(DATE, DATE, TZ)!;
  const save = (user: string, ack: string[]) =>
    as(user, (c, ctx) => createTimeOffChecked(c, ctx, { staffId: ANA, kind: 'sick', note: null, ...range }, ack));
  const first = await save(OWNER, []);
  assert.ok(!first.saved);
  assert.deepEqual(first.conflicts.map((c) => [c.id, c.time, c.clientPhone]), [[id, '10:00', '+381641112223']]);
  assert.equal((await getPool().query('SELECT 1 FROM time_off WHERE staff_id = $1', [ANA])).rowCount, 0);

  // U medjuvremenu stigao nov termin: opet upozorenje
  const late = await book('15:00');
  assert.equal((await save(OWNER, [id])).saved, false);
  assert.equal((await save(OWNER, [id, late.id])).saved, true);
  // Termini ostaju zakazani i upozorenje ostaje dok se ne rese
  const left = () => as(OWNER, (c, ctx) => loadTimeOffConflicts(c, ctx, [ANA], range));
  assert.equal((await left()).length, 2);
  await move(OWNER, input(id));
  assert.equal((await left()).length, 1);
  // Tudje termine kolega ne vidi ni kroz upozorenje
  await assert.rejects(save(BOJAN_USER, []), PanelError);
});

test('karton: isti telefon je jedan klijent, zaposleni vidi samo svoje klijente', async () => {
  const a = await book('10:00');
  await getPool().query(`UPDATE appointments SET status = 'completed' WHERE id = $1`, [a.id]);
  const b = await book('11:00', BOJAN);
  const c2 = await book('13:00', BOJAN, { name: 'Zoran', phone: '+381659998887' });

  const all = await as(OWNER, (c, ctx) => searchClients(c, ctx, ''));
  assert.deepEqual(all.map((c) => [c.name, c.visits]), [['Zoran', 0], ['Mira Petrović', 1]]);
  for (const q of ['petrovic', 'PETROVIĆ', '064 111', '+381 64 111']) {
    assert.deepEqual((await as(OWNER, (c, ctx) => searchClients(c, ctx, q))).map((c) => c.name), ['Mira Petrović'], q);
  }
  assert.deepEqual((await as(ANA_USER, (c, ctx) => searchClients(c, ctx, ''))).map((c) => c.name), ['Mira Petrović']);

  const card = await as(OWNER, (c, ctx) => loadClientCard(c, ctx, b.id));
  assert.deepEqual([card.appointments.length, card.completed, card.email], [2, 1, GUEST]);
  assert.equal((await as(ANA_USER, (c, ctx) => loadClientCard(c, ctx, a.id))).appointments.length, 1);
  await assert.rejects(as(ANA_USER, (c, ctx) => loadClientCard(c, ctx, c2.id)), PanelError);
});

test('beleske: vide se na kartonu, brise ih autor ili vlasnik, tekst nije u audit logu', async () => {
  const a = await book('10:00');
  const b = await book('11:00', BOJAN);
  await as(ANA_USER, (c, ctx) => addClientNote(c, ctx, a.id, '  Alergija na amonijak  '));
  const card = await as(BOJAN_USER, (c, ctx) => loadClientCard(c, ctx, b.id));
  assert.deepEqual(card.notes.map((n) => [n.body, n.authorName, n.canDelete]), [['Alergija na amonijak', 'Ana', false]]);
  const noteId = card.notes[0].id;
  await assert.rejects(as(BOJAN_USER, (c, ctx) => deleteClientNote(c, ctx, noteId)), PanelError);
  await assert.rejects(as(BOJAN_USER, (c, ctx) => addClientNote(c, ctx, a.id, 'x')), PanelError);
  await assert.rejects(as(ANA_USER, (c, ctx) => addClientNote(c, ctx, a.id, '   ')), PanelError);
  await as(OWNER, (c, ctx) => deleteClientNote(c, ctx, noteId));
  const audit = await getPool().query(`SELECT row_to_json(l)::text AS j FROM audit_log l WHERE organization_id = $1 AND object_type = 'client_note'`, [ORG]);
  assert.equal(audit.rowCount, 2);
  assert.ok(audit.rows.every((r) => !r.j.includes('amonijak')));
});
