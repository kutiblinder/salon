import type { PoolClient } from 'pg';
import { resolveShift, type ShiftWindow } from '../availability/schedule';
import { addDays, hmToMinutes, weekdayMonday0, zonedTimeToUtcMs } from '../availability/time';
import { loadSpecialHours } from '../hours/load';
import { fitsPeriod, limitShift, specialDay, type HourPeriod } from '../hours/special';
import { formatTime } from './format';
import type { PanelLocation } from './core';
import { TIME_OFF_LABELS, type TimeOffKind } from './time-off-types';

/** Smena i odsustva jednog radnika za jedan dan na jednoj lokaciji. */
export interface StaffDay {
  /** Vec ogranicena posebnim radnim vremenom objekta */
  shift: ShiftWindow | null;
  /** Posebno radno vreme objekta tog dana (praznik, skraceno) */
  period?: HourPeriod | null;
  timeOff: { kind: TimeOffKind; startsAt: Date; endsAt: Date }[];
}

export async function loadStaffDays(
  client: PoolClient,
  location: PanelLocation,
  date: string,
  staffIds: string[],
): Promise<Map<string, StaffDay>> {
  const weekly = await client.query<{ staff_id: string; location_id: string; start_hm: string; end_hm: string }>(
    `SELECT ws.staff_id, ws.location_id, to_char(t.starts_at, 'HH24:MI') AS start_hm, to_char(t.ends_at, 'HH24:MI') AS end_hm
       FROM weekly_schedule ws JOIN shift_templates t ON t.id = ws.shift_template_id
      WHERE ws.staff_id = ANY($1::bigint[]) AND ws.weekday = $2`,
    [staffIds, weekdayMonday0(date)],
  );
  const exceptions = await client.query<{
    staff_id: string;
    location_id: string | null;
    start_hm: string | null;
    end_hm: string | null;
  }>(
    `SELECT se.staff_id, se.location_id, to_char(t.starts_at, 'HH24:MI') AS start_hm, to_char(t.ends_at, 'HH24:MI') AS end_hm
       FROM schedule_exceptions se LEFT JOIN shift_templates t ON t.id = se.shift_template_id
      WHERE se.staff_id = ANY($1::bigint[]) AND se.work_date = $2::date`,
    [staffIds, date],
  );
  const timeOff = await client.query<{ staff_id: string; kind: TimeOffKind; starts_at: Date; ends_at: Date }>(
    `SELECT staff_id, kind, lower(during) AS starts_at, upper(during) AS ends_at
       FROM time_off
      WHERE staff_id = ANY($1::bigint[]) AND during && tstzrange($2::timestamptz, $3::timestamptz)
      ORDER BY lower(during)`,
    [
      staffIds,
      new Date(zonedTimeToUtcMs(date, '00:00', location.timezone)).toISOString(),
      new Date(zonedTimeToUtcMs(addDays(date, 1), '00:00', location.timezone)).toISOString(),
    ],
  );
  const special = await loadSpecialHours(client, [location.id], date, date);
  const period = specialDay(special.get(location.id), date);
  return new Map(
    staffIds.map((id) => [
      id,
      {
        period,
        shift: limitShift(resolveShift({
          date,
          locationId: location.id,
          weekly: weekly.rows
            .filter((r) => r.staff_id === id)
            .map((r) => ({ locationId: r.location_id, weekday: weekdayMonday0(date), shift: { start: r.start_hm, end: r.end_hm } })),
          exceptions: exceptions.rows
            .filter((r) => r.staff_id === id)
            .map((r) => ({
              workDate: date,
              locationId: r.location_id,
              shift: r.start_hm && r.end_hm ? { start: r.start_hm, end: r.end_hm } : null,
            })),
        }), period),
        timeOff: timeOff.rows
          .filter((r) => r.staff_id === id)
          .map((r) => ({ kind: r.kind, startsAt: r.starts_at, endsAt: r.ends_at })),
      },
    ]),
  );
}

interface CalendarItem {
  startsAt: Date;
  endsAt: Date;
  status: string;
  durationMin: number;
}

/**
 * Razlog zbog kog predstojeci termin verovatno ne moze da se odrzi (odsustvo, van smene,
 * radnik vise nije u objektu), ili null. day = undefined: radnik vise ne radi na lokaciji.
 */
export function scheduleWarning(a: CalendarItem, day: StaffDay | undefined, timeZone: string, nowMs: number): string | null {
  if ((a.status !== 'pending' && a.status !== 'confirmed') || a.endsAt.getTime() <= nowMs) return null;
  if (!day) return 'Radnik više ne radi u ovom objektu';
  const start = a.startsAt.getTime();
  // Pauza posle usluge (buffer) ne mora da stane u smenu, isto kao pri zakazivanju
  const end = start + a.durationMin * 60_000;
  const off = day.timeOff.find((t) => t.startsAt.getTime() < end && t.endsAt.getTime() > start);
  if (off) return `Radnik je tada odsutan (${TIME_OFF_LABELS[off.kind].toLowerCase()})`;
  if (day.period && !day.period.hours) return `Objekat je tog dana zatvoren${day.period.note ? ` (${day.period.note})` : ''}`;
  if (day.period && !fitsPeriod(day.period, formatTime(a.startsAt, timeZone), a.durationMin)) {
    return 'Termin je van posebnog radnog vremena objekta';
  }
  if (!day.shift) return 'Radnik tog dana ne radi u ovom objektu';
  const from = hmToMinutes(formatTime(a.startsAt, timeZone));
  if (from < hmToMinutes(day.shift.start) || from + a.durationMin > hmToMinutes(day.shift.end)) {
    return 'Termin je van smene radnika';
  }
  return null;
}

/** Minuti od lokalne ponoci izabranog dana, ograniceni na taj dan. */
export function minuteOfDay(at: Date, date: string, timeZone: string): number {
  if (at.getTime() <= zonedTimeToUtcMs(date, '00:00', timeZone)) return 0;
  if (at.getTime() >= zonedTimeToUtcMs(addDays(date, 1), '00:00', timeZone)) return 1440;
  return hmToMinutes(formatTime(at, timeZone));
}

/** Raspon kalendara u punim satima: obuhvata sve smene i termine; bez njih 9-17. */
export function calendarRange(spans: { from: number; to: number }[]): { from: number; to: number } {
  if (spans.length === 0) return { from: 540, to: 1020 };
  return {
    from: Math.floor(Math.min(...spans.map((s) => s.from)) / 60) * 60,
    to: Math.min(1440, Math.ceil(Math.max(...spans.map((s) => s.to)) / 60) * 60),
  };
}

/** Preklopljeni blokovi idu jedan pored drugog (npr. "nije došao" pa nov termin u isto vreme). */
export function assignLanes<T extends { from: number; to: number }>(items: T[]): (T & { lane: number; lanes: number })[] {
  const sorted = [...items].sort((a, b) => a.from - b.from || a.to - b.to);
  const out: (T & { lane: number; lanes: number })[] = [];
  let group: (T & { lane: number; lanes: number })[] = [];
  let groupEnd = -1;
  const close = () => {
    const lanes = Math.max(0, ...group.map((g) => g.lane + 1));
    for (const g of group) g.lanes = lanes;
    group = [];
  };
  for (const item of sorted) {
    if (item.from >= groupEnd) close();
    let lane = 0;
    while (group.some((g) => g.lane === lane && g.to > item.from)) lane++;
    const placed = { ...item, lane, lanes: 1 };
    group.push(placed);
    out.push(placed);
    groupEnd = Math.max(group.length === 1 ? -1 : groupEnd, item.to);
  }
  close();
  return out;
}
