import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { groupHours, todayHours } from './hours';

const day = (weekday: number, opens = '09:00', closes = '19:00') => ({ weekday, opens, closes });
const week = [0, 1, 2, 3, 4].map((d) => day(d));

describe('groupHours', () => {
  it('spaja uzastopne dane sa istim vremenom', () => {
    assert.deepEqual(groupHours([...week, day(5, '09:00', '15:00')]), [
      { days: 'Pon–Pet', time: '09:00–19:00' },
      { days: 'Sub', time: '09:00–15:00' },
      { days: 'Ned', time: 'zatvoreno' },
    ]);
  });
  it('ne spaja dane razdvojene zatvorenim danom', () => {
    assert.deepEqual(
      groupHours([day(0), day(2)]).map((g) => g.days),
      ['Pon', 'Uto', 'Sre', 'Čet–Ned'],
    );
  });
});

describe('todayHours', () => {
  // Nedelja 23:30 UTC = ponedeljak 00:30 u Beogradu
  const sundayNightUtc = Date.parse('2027-01-03T23:30:00Z');
  it('dan racuna u zoni objekta', () => {
    assert.equal(todayHours(week, sundayNightUtc, 'Europe/Belgrade'), 'Danas 09:00–19:00');
    assert.equal(todayHours(week, sundayNightUtc, 'UTC'), 'Danas zatvoreno');
  });
  it('posebno radno vreme ima prednost nad redovnim', () => {
    const special = {
      periods: [{ id: '1', from: '2027-01-04', to: '2027-01-04', hours: null, includeClosedDays: false, note: 'Božić' }],
      openWeekdays: [0],
    };
    assert.equal(todayHours(week, sundayNightUtc, 'Europe/Belgrade', special), 'Danas zatvoreno (Božić)');
  });
  it('bez unetog radnog vremena nema prikaza', () => {
    assert.equal(todayHours([], sundayNightUtc, 'Europe/Belgrade'), null);
  });
});
