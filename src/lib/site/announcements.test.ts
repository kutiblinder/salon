import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { HourPeriod } from '../hours/special';
import { buildAnnouncements } from './announcements';
import type { SiteLocation, SiteNotice } from './types';

const NOW = Date.parse('2027-01-06T23:30:00Z'); // u Beogradu je vec 7. januar
const period = (from: string, to = from, over: Partial<HourPeriod> = {}): HourPeriod => ({
  id: from,
  from,
  to,
  hours: null,
  includeClosedDays: false,
  note: null,
  ...over,
});
const location = (id: string, name: string, periods: HourPeriod[]): SiteLocation => ({
  id,
  name,
  address: null,
  city: null,
  phone: null,
  email: null,
  timezone: 'Europe/Belgrade',
  hours: [],
  special: { periods, openWeekdays: [] },
});
const notice = (id: string, over: Partial<SiteNotice> = {}): SiteNotice => ({
  id,
  locationId: null,
  body: `Napomena ${id}`,
  from: '2027-01-01',
  to: null,
  ...over,
});

describe('buildAnnouncements', () => {
  it('danas i sutra po zoni objekta; prosle i daleke izmene se ne vide', () => {
    const items = buildAnnouncements(
      [
        location('1', 'A', [
          period('2027-01-06'),
          period('2027-01-07', undefined, { note: 'Božić' }),
          period('2027-01-08', undefined, { hours: { start: '09:00', end: '14:00' } }),
          period('2027-02-06'),
          period('2027-02-07'),
        ]),
      ],
      [],
      NOW,
    );
    assert.deepEqual(
      items.map((i) => i.kind === 'hours' && [i.when, i.what, i.note]),
      [
        ['Danas', 'zatvoreno', 'Božić'],
        ['Sutra', '09:00–14:00', null],
        ['Subota, 6. februar', 'zatvoreno', null],
      ],
    );
  });
  it('isti unos za sve objekte je jedan red bez naziva, razlicit nosi naziv objekta', () => {
    const items = buildAnnouncements(
      [location('1', 'A', [period('2027-01-10')]), location('2', 'B', [period('2027-01-10'), period('2027-01-12')])],
      [],
      NOW,
    );
    assert.deepEqual(items.map((i) => i.where), [null, 'B']);
  });
  it('napomene: samo aktuelne, ispred radnog vremena, i samo za aktivne objekte', () => {
    const items = buildAnnouncements(
      [location('1', 'A', [period('2027-01-07')]), location('2', 'B', [])],
      [
        notice('1'),
        notice('2', { to: '2027-01-06' }),
        notice('3', { from: '2027-01-08' }),
        notice('4', { locationId: '2', to: '2027-01-07' }),
        notice('5', { locationId: '99' }),
      ],
      NOW,
    );
    assert.deepEqual(items.map((i) => (i.kind === 'notice' ? [i.body, i.where] : i.when)), [
      ['Napomena 1', null],
      ['Napomena 4', 'B'],
      'Danas',
    ]);
  });
});
