/**
 * Red poruka nad pravom bazom: ko dobija koju poruku, podsetnik, ponovni pokusaj.
 * Slanje je zamenjeno laznom funkcijom i ograniceno na test salon.
 */
import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { testId } from '../test-id';
import { getPool, withTenant } from '../db';
import { addDays, localDateOf, zonedTimeToUtcMs } from '../availability/time';
import { createAppointment, createGuestAppointment, type BookingSource } from '../appointments/create';
import { cancelByToken, confirmByToken, getAppointmentByToken } from '../appointments/manage';
import { queueAppointmentEmails, queueReminders } from './appointments';
import { deliverDueEmails, enqueueEmail, MAX_ATTEMPTS } from './outbox';
import type { OutgoingEmail } from './send';

const TZ = 'Europe/Belgrade';
const ORG = testId();
const LOC = testId();
const SERVICE = testId();
const ANA = testId();
const ANA_USER = testId();
const OWNER = testId();
const SHIFT = testId();
const DATE = addDays(localDateOf(Date.now(), TZ), 7);
const GUEST = 'gost@example.com';

before(async () => {
  await getPool().query(`
    INSERT INTO organizations (id, name, slug, status) VALUES ('${ORG}', 'Mail test', 'mail-${ORG}', 'published');
    INSERT INTO locations (id, organization_id, name, address) VALUES ('${LOC}', '${ORG}', 'Lok', 'Glavna 1');
    INSERT INTO services (id, organization_id, name) VALUES ('${SERVICE}', '${ORG}', 'Šišanje');
    INSERT INTO location_services (location_id, service_id, price, duration_min) VALUES ('${LOC}', '${SERVICE}', 1500, 30);
    INSERT INTO users (id, organization_id, email, full_name) VALUES
      ('${OWNER}', '${ORG}', 'vlasnik@example.com', 'Vlasnik'), ('${ANA_USER}', '${ORG}', 'ana@example.com', 'Ana');
    INSERT INTO memberships (user_id, role, scope, organization_id) VALUES
      ('${OWNER}', 'owner', 'organization', '${ORG}'), ('${ANA_USER}', 'staff', 'organization', '${ORG}');
    INSERT INTO staff (id, organization_id, display_name, user_id) VALUES ('${ANA}', '${ORG}', 'Ana', '${ANA_USER}');
    INSERT INTO staff_locations (staff_id, location_id) VALUES ('${ANA}', '${LOC}');
    INSERT INTO staff_services (staff_id, service_id) VALUES ('${ANA}', '${SERVICE}');
    INSERT INTO shift_templates (id, location_id, name, starts_at, ends_at) VALUES ('${SHIFT}', '${LOC}', 'Dan', '09:00', '17:00');
    INSERT INTO weekly_schedule (staff_id, location_id, weekday, shift_template_id)
      SELECT '${ANA}', '${LOC}', d, '${SHIFT}' FROM generate_series(0, 6) d;`);
});

beforeEach(async () => {
  await getPool().query('DELETE FROM appointments WHERE organization_id = $1', [ORG]);
  await getPool().query('DELETE FROM email_outbox WHERE organization_id = $1', [ORG]);
});

after(async () => {
  await getPool().query('DELETE FROM organizations WHERE id = $1', [ORG]);
  await getPool().end();
});

const input = (hm: string) => ({
  locationId: LOC,
  serviceId: SERVICE,
  staffId: ANA,
  startMs: zonedTimeToUtcMs(DATE, hm, TZ),
  guest: { name: 'Gost Gostić', phone: '+381641234567', email: GUEST },
  note: null,
});

async function book(hm = '10:00') {
  const r = await withTenant(ORG, (c) => createGuestAppointment(c, ORG, input(hm), Date.now()));
  assert.ok(r.ok);
  return { id: r.appointment.id, token: r.token };
}

async function deliver() {
  const mails: OutgoingEmail[] = [];
  const result = await deliverDueEmails(getPool(), ORG, async (m) => {
    mails.push(m);
    return 'sent';
  });
  return { mails, result };
}
const kinds = async () =>
  (await getPool().query(`SELECT kind, to_email::text AS "to", status FROM email_outbox WHERE organization_id = $1 ORDER BY kind, to_email`, [ORG])).rows
    .map((r) => `${r.kind} ${r.to} ${r.status}`);

test('nov termin: klijent dobija link koji radi, vlasnik i radnik obavestenje', async () => {
  const { token } = await book();
  const { mails } = await deliver();
  assert.deepEqual(mails.map((m) => m.to).sort(), ['ana@example.com', GUEST, 'vlasnik@example.com']);

  const client = mails.find((m) => m.to === GUEST)!;
  assert.match(client.subject, /Termin je zakazan – Mail test/);
  assert.match(client.text, /Glavna 1/);
  assert.match(client.text, /10:00/);
  assert.ok(client.text.includes(`/termin/${token}`));
  // Formu popunjava bilo ko: tekst koji unese gost ne sme da ide na tudju adresu
  assert.ok(!client.text.includes('Gostić'));

  const owner = mails.find((m) => m.to === 'vlasnik@example.com')!;
  assert.match(owner.text, /Gost Gostić/);
  assert.ok(!owner.text.includes(token));
  // Token nije u bazi
  const rows = await getPool().query('SELECT row_to_json(e)::text AS j FROM email_outbox e WHERE organization_id = $1', [ORG]);
  assert.ok(rows.rows.every((r) => !r.j.includes(token)));

  assert.equal((await deliver()).mails.length, 0);
});

test('potvrda emailom: salon dobija obavestenje tek kad gost potvrdi', async () => {
  await getPool().query('UPDATE organizations SET guest_confirm_email = true WHERE id = $1', [ORG]);
  try {
    const { token } = await book();
    assert.deepEqual(await kinds(), [`appointment.confirm ${GUEST} queued`]);
    await deliver();
    assert.deepEqual(await withTenant(ORG, (c) => confirmByToken(c, ORG, token)), { ok: true });
    assert.deepEqual((await deliver()).mails.map((m) => m.to).sort(), ['ana@example.com', GUEST, 'vlasnik@example.com']);

    // Otkaz pre potvrde: salon za taj termin nije ni znao
    const other = await book('14:00');
    await withTenant(ORG, (c) => cancelByToken(c, ORG, other.token));
    assert.deepEqual((await deliver()).mails.map((m) => m.to), [GUEST]);
  } finally {
    await getPool().query('UPDATE organizations SET guest_confirm_email = false WHERE id = $1', [ORG]);
  }
});

test('otkaz: neposlate poruke klijentu se povlace, salon dobija obavestenje', async () => {
  const { token } = await book();
  await withTenant(ORG, (c) => cancelByToken(c, ORG, token));
  assert.deepEqual(await kinds(), [
    `appointment.cancelled ${GUEST} queued`,
    `appointment.confirmed ${GUEST} cancelled`,
    'salon.cancelled ana@example.com queued',
    'salon.cancelled vlasnik@example.com queued',
    'salon.new ana@example.com queued',
    'salon.new vlasnik@example.com queued',
  ]);
});

test('termin koji unese salon: poruku dobija samo klijent', async () => {
  const source: BookingSource = { kind: 'staff', createdByUserId: OWNER };
  const r = await withTenant(ORG, (c) => createAppointment(c, ORG, input('11:00'), Date.now(), source));
  assert.ok(r.ok);
  assert.deepEqual(await kinds(), [`appointment.confirmed ${GUEST} queued`]);
});

test('ako upis termina propadne, nema ni poruke', async () => {
  await assert.rejects(
    withTenant(ORG, async (c) => {
      const r = await createGuestAppointment(c, ORG, input('12:00'), Date.now());
      assert.ok(r.ok);
      throw new Error('rollback');
    }),
    /rollback/,
  );
  assert.deepEqual(await kinds(), []);
});

async function move(id: string, startsIn: string, createdAgo: string) {
  await getPool().query(
    `UPDATE appointments SET starts_at = now() + $2::interval, ends_at = now() + $2::interval + interval '30 minutes',
            created_at = now() - $3::interval WHERE id = $1`,
    [id, startsIn, createdAgo],
  );
}
const remind = () => withTenant(ORG, (c) => queueReminders(c, ORG));

test('podsetnik: jednom, dan ranije, sa istim linkom', async () => {
  const { id, token } = await book();
  await deliver();
  await move(id, '30 hours', '5 days');
  assert.equal(await remind(), 0);
  await move(id, '23 hours', '5 days');
  assert.equal(await remind(), 1);
  assert.equal(await remind(), 0);
  const { mails } = await deliver();
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /Podsetnik/);
  assert.ok(mails[0].text.includes(`/termin/${token}`));
  assert.equal((await withTenant(ORG, (c) => getAppointmentByToken(c, ORG, token)))?.canCancel, true);
});

test('podsetnik ne ide za otkazan ni za termin zakazan u poslednji cas', async () => {
  const a = await book('10:00');
  await move(a.id, '20 hours', '2 hours');
  assert.equal(await remind(), 0);
  await move(a.id, '20 hours', '5 days');
  assert.equal(await remind(), 1);
  await withTenant(ORG, async (c) => {
    await c.query(`UPDATE appointments SET status = 'cancelled_by_salon' WHERE id = $1`, [a.id]);
    await queueAppointmentEmails(c, ORG, a.id, 'cancelled_by_salon');
  });
  assert.ok((await kinds()).includes(`appointment.reminder ${GUEST} cancelled`));
  assert.equal(await remind(), 0);
});

test('termin sa starim nasumicnim tokenom: podsetnik nema link koji ne bi radio', async () => {
  const { id } = await book();
  await deliver();
  await getPool().query(`UPDATE appointments SET manage_token_hash = 'stari-${id}' WHERE id = $1`, [id]);
  await move(id, '23 hours', '5 days');
  await remind();
  const { mails } = await deliver();
  assert.ok(!mails[0].text.includes('/termin/'));
});

test('neuspelo slanje: ponovni pokusaj kasnije, pa odustajanje; istekle se ne salju', async () => {
  const mail = { organizationId: ORG, kind: 'test', to: GUEST, subject: 's', body: 't' };
  await enqueueEmail(getPool(), mail);
  await enqueueEmail(getPool(), { ...mail, kind: 'test.expired', expiresAt: new Date(Date.now() - 1000) });
  const failing = () => deliverDueEmails(getPool(), ORG, async () => { throw new Error('pad'); });
  assert.equal((await failing()).failed, 1);
  assert.equal((await failing()).failed, 0, 'ceka pre sledeceg pokusaja');
  for (let i = 1; i < MAX_ATTEMPTS; i++) {
    await getPool().query('UPDATE email_outbox SET send_after = now() WHERE organization_id = $1', [ORG]);
    assert.equal((await failing()).failed, 1);
  }
  const rows = await getPool().query(`SELECT kind, status, last_error FROM email_outbox WHERE organization_id = $1 ORDER BY kind`, [ORG]);
  assert.deepEqual(rows.rows, [
    { kind: 'test', status: 'failed', last_error: 'Error: pad' },
    { kind: 'test.expired', status: 'cancelled', last_error: null },
  ]);
});
