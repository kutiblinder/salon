import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fitsPeriod, formatPeriod, hasEffect, limitShift, specialDay, type HourPeriod } from './special';

const period = (over: Partial<HourPeriod> = {}): HourPeriod => ({
  id: '1',
  from: '2027-01-04',
  to: '2027-01-10',
  hours: { start: '10:00', end: '14:00' },
  includeClosedDays: false,
  note: null,
  ...over,
});
/** Pon-Sub */
const salon = (p: HourPeriod) => ({ periods: [p], openWeekdays: [0, 1, 2, 3, 4, 5] });

describe('specialDay', () => {
  it('oba krajnja datuma su ukljucena', () => {
    assert.ok(specialDay(salon(period()), '2027-01-04'));
    assert.equal(specialDay(salon(period()), '2027-01-03'), null);
    assert.equal(specialDay(salon(period({ hours: null })), '2027-01-11'), null);
  });
  it('sati ne otvaraju nedelju, osim kad je to oznaceno; bez redovnog radnog vremena vaze svuda', () => {
    const sunday = '2027-01-10';
    assert.equal(specialDay(salon(period()), sunday), null);
    assert.ok(specialDay(salon(period({ includeClosedDays: true })), sunday));
    assert.ok(specialDay({ periods: [period()], openWeekdays: [] }, sunday));
  });
  it('hasEffect prepoznaje unos koji ne menja nijedan dan', () => {
    assert.equal(hasEffect(salon(period({ from: '2027-01-10' })), '2027-01-10', '2027-01-10'), false);
    assert.equal(hasEffect(salon(period()), '2027-01-04', '2027-01-10'), true);
  });
});

describe('limitShift', () => {
  const shift = { start: '08:00', end: '16:00' };
  it('sece smenu, ne produzava je, a zatvoreno je ukida', () => {
    assert.deepEqual(limitShift(shift, period()), { start: '10:00', end: '14:00' });
    assert.deepEqual(limitShift(shift, period({ hours: { start: '07:00', end: '22:00' } })), shift);
    assert.equal(limitShift(shift, period({ hours: null })), null);
    assert.equal(limitShift(shift, period({ hours: { start: '16:00', end: '20:00' } })), null);
    assert.equal(limitShift(null, period()), null);
    assert.deepEqual(limitShift(shift, null), shift);
  });
});

it('fitsPeriod: usluga mora cela da stane', () => {
  assert.equal(fitsPeriod(period(), '13:30', 30), true);
  assert.equal(fitsPeriod(period(), '13:45', 30), false);
  assert.equal(fitsPeriod(period(), '09:45', 30), false);
  assert.equal(fitsPeriod(period({ hours: null }), '11:00', 30), false);
});

it('formatPeriod', () => {
  assert.equal(formatPeriod('2027-01-07', '2027-01-07'), 'četvrtak, 7. januar');
  assert.equal(formatPeriod('2027-08-01', '2027-08-31', true), '1–31. avgust 2027.');
  assert.equal(formatPeriod('2026-12-28', '2027-01-03'), '28. decembar – 3. januar');
  assert.equal(formatPeriod('2026-12-28', '2027-01-03', true), '28. decembar 2026. – 3. januar 2027.');
});
