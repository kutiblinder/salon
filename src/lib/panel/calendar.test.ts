import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zonedTimeToUtcMs } from '../availability/time';
import { assignLanes, calendarRange, minuteOfDay, scheduleWarning, type StaffDay } from './calendar';

const TZ = 'Europe/Belgrade';
const DATE = '2027-01-12';
const at = (hm: string, date = DATE) => new Date(zonedTimeToUtcMs(date, hm, TZ));
const item = (from: string, to: string, status = 'confirmed') => ({ startsAt: at(from), endsAt: at(to), status, durationMin: 30 });
const day = (over: Partial<StaffDay> = {}): StaffDay => ({ shift: { start: '09:00', end: '17:00' }, timeOff: [], ...over });
const NOW = at('08:00').getTime();

test('upozorenje: odsustvo, van smene, ne radi, vise nije u objektu', () => {
  assert.equal(scheduleWarning(item('10:00', '10:30'), day(), TZ, NOW), null);
  const sick = day({ timeOff: [{ kind: 'sick', startsAt: at('00:00'), endsAt: at('00:00', '2027-01-13') }] });
  assert.match(scheduleWarning(item('10:00', '10:30'), sick, TZ, NOW)!, /odsutan \(bolovanje\)/);
  assert.match(scheduleWarning(item('08:30', '09:00'), day(), TZ, NOW)!, /van smene/);
  assert.match(scheduleWarning(item('16:45', '17:15'), day(), TZ, NOW)!, /van smene/);
  assert.match(scheduleWarning(item('10:00', '10:30'), day({ shift: null }), TZ, NOW)!, /ne radi/);
  assert.match(scheduleWarning(item('10:00', '10:30'), undefined, TZ, NOW)!, /više ne radi/);
});

test('upozorenje ne ide za prosle i otkazane, ni kad samo pauza posle usluge izlazi iz smene', () => {
  assert.equal(scheduleWarning(item('10:00', '10:30', 'cancelled_by_client'), day({ shift: null }), TZ, NOW), null);
  assert.equal(scheduleWarning(item('10:00', '10:30'), day({ shift: null }), TZ, at('11:00').getTime()), null);
  assert.equal(scheduleWarning(item('16:30', '17:15'), day(), TZ, NOW), null);
  const pauseAfter = day({ timeOff: [{ kind: 'break', startsAt: at('10:30'), endsAt: at('11:00') }] });
  assert.equal(scheduleWarning(item('10:00', '10:45'), pauseAfter, TZ, NOW), null);
});

test('raspon kalendara i minuti u danu', () => {
  assert.deepEqual(calendarRange([]), { from: 540, to: 1020 });
  assert.deepEqual(calendarRange([{ from: 555, to: 1000 }, { from: 600, to: 1021 }]), { from: 540, to: 1080 });
  assert.equal(minuteOfDay(at('09:15'), DATE, TZ), 555);
  assert.equal(minuteOfDay(at('12:00', '2027-01-11'), DATE, TZ), 0);
  assert.equal(minuteOfDay(at('00:00', '2027-01-13'), DATE, TZ), 1440);
});

test('preklopljeni blokovi idu jedan pored drugog, ostali punom sirinom', () => {
  const lanes = assignLanes([
    { id: 'c', from: 700, to: 730 },
    { id: 'a', from: 600, to: 660 },
    { id: 'b', from: 630, to: 690 },
    { id: 'd', from: 730, to: 760 },
  ]);
  assert.deepEqual(lanes.map((l) => [l.id, l.lane, l.lanes]), [['a', 0, 2], ['b', 1, 2], ['c', 0, 1], ['d', 0, 1]]);
});

test('scheduleWarning: objekat je zatvoren ili radi skraceno', () => {
  const period = { id: '1', from: '2000-01-01', to: '2100-01-01', includeClosedDays: false, note: 'Božić' };
  const closed = day({ shift: null, period: { ...period, hours: null } });
  assert.match(scheduleWarning(item('10:00', '10:30'), closed, TZ, NOW)!, /zatvoren \(Božić\)/);
  const short = day({ period: { ...period, hours: { start: '09:00', end: '12:00' } } });
  assert.match(scheduleWarning(item('13:00', '13:30'), short, TZ, NOW)!, /posebnog radnog vremena/);
  assert.equal(scheduleWarning(item('10:00', '10:30'), short, TZ, NOW), null);
});
