import { addDays, localDateOf } from '../availability/time';
import { capitalize, formatPeriod, hoursLabel } from '../hours/special';
import type { SiteLocation, SiteNotice } from './types';

/** Koliko dana unapred sajt najavljuje posebno radno vreme. */
export const ANNOUNCE_DAYS = 30;

export interface HoursChange {
  key: string;
  /** "Danas", "Sutra" ili "Četvrtak, 7. januar" */
  when: string;
  /** "zatvoreno" ili "09:00–14:00" */
  what: string;
  note: string | null;
}

export type Announcement =
  | (HoursChange & { kind: 'hours'; where: string | null })
  | { kind: 'notice'; key: string; body: string; where: string | null };

/** Tekuce i najavljene izmene radnog vremena jednog objekta. */
export function locationChanges(location: Pick<SiteLocation, 'special' | 'timezone'>, nowMs: number): (HoursChange & { from: string })[] {
  const today = localDateOf(nowMs, location.timezone);
  return location.special.periods
    .filter((p) => p.to >= today && p.from <= addDays(today, ANNOUNCE_DAYS))
    .map((p) => ({
      key: [p.from, p.to, hoursLabel(p.hours), p.note].join('|'),
      from: p.from,
      when:
        p.from === p.to && p.from === today
          ? 'Danas'
          : p.from === p.to && p.from === addDays(today, 1)
            ? 'Sutra'
            : capitalize(formatPeriod(p.from, p.to)),
      what: hoursLabel(p.hours),
      note: p.note,
    }));
}

/** Sta se istice na vrhu pocetne: napomene, pa radno vreme po datumu. Isti unos za vise objekata je jedan red. */
export function buildAnnouncements(locations: SiteLocation[], notices: SiteNotice[], nowMs: number): Announcement[] {
  const many = locations.length > 1;
  const nameOf = (id: string) => locations.find((l) => l.id === id)?.name ?? null;
  const visibleNotices = notices
    .filter((n) => {
      const today = localDateOf(nowMs, locations.find((l) => l.id === n.locationId)?.timezone ?? locations[0]?.timezone ?? 'Europe/Belgrade');
      // Napomena za objekat koji je u arhivi se ne prikazuje
      if (n.locationId && !nameOf(n.locationId)) return false;
      return n.from <= today && (!n.to || n.to >= today);
    })
    .map((n): Announcement => ({
      kind: 'notice',
      key: `n${n.id}`,
      body: n.body,
      where: many && n.locationId ? nameOf(n.locationId) : null,
    }));

  const changes = new Map<string, { change: HoursChange & { from: string }; names: string[] }>();
  for (const l of locations) {
    for (const change of locationChanges(l, nowMs)) {
      const seen = changes.get(change.key);
      if (seen) seen.names.push(l.name);
      else changes.set(change.key, { change, names: [l.name] });
    }
  }
  const hours = [...changes.values()]
    .sort((a, b) => a.change.from.localeCompare(b.change.from))
    .map(({ change: { key, when, what, note }, names }): Announcement => ({
      kind: 'hours',
      key,
      when,
      what,
      note,
      where: names.length === locations.length ? null : names.join(', '),
    }));
  return [...visibleNotices, ...hours];
}
