import type { PoolClient } from 'pg';
import { addDays, eachDateInclusive, localDateOf, weekdayMonday0, zonedTimeToUtcMs } from './time';
import { resolveShift, type ExceptionEntry, type WeeklyEntry } from './schedule';
import { loadSpecialHours } from '../hours/load';
import { limitShift, specialDay, type LocationSpecialHours } from '../hours/special';
import { computeSlots, mergeStaffSlots, type Interval } from './slots';

/** Najmanje vreme unapred za zakazivanje (minuti). Kasnije moze postati podesavanje salona. */
export const MIN_NOTICE_MIN = 30;
/** Koliko dana unapred se moze zakazati. */
export const MAX_DAYS_AHEAD = 90;

/**
 * Zauzeto: pending + confirmed (isto kao exclusion constraint u bazi), osim rezervacije kojoj je istekao rok.
 * Nju upis termina prvo prebaci u otkazane (expirePendingAppointments), pa ne zavisi od pozadinskog posla.
 */
const BUSY = `status IN ('pending', 'confirmed')
        AND NOT (status = 'pending' AND coalesce(pending_expires_at < now(), false))`;

/** Da li je lokalni datum lokacije u dozvoljenom prozoru (danas ... danas + MAX_DAYS_AHEAD). */
export function isBookableDate(date: string, nowMs: number, timezone: string): boolean {
  const today = localDateOf(nowMs, timezone);
  return date >= today && date <= addDays(today, MAX_DAYS_AHEAD);
}

export interface AvailabilityQuery {
  organizationId: string;
  locationId: string;
  serviceId: string;
  /** null = "bilo koji radnik" */
  staffId: string | null;
  /** Lokalni datum lokacije, 'YYYY-MM-DD' */
  date: string;
  nowMs: number;
  /** Najmanje vreme unapred; podrazumevano MIN_NOTICE_MIN (osoblje u panelu: 0) */
  minNoticeMin?: number;
  /** Termin koji se premesta: ne racuna se kao zauzet */
  excludeAppointmentId?: string;
}

export interface AvailabilityResult {
  date: string;
  timezone: string;
  service: { id: string; name: string; price: string; currency: string; durationMin: number; bufferMin: number };
  /** Zaposleni koji rade ovu uslugu na lokaciji (sa njihovim trajanjem usluge) */
  staff: { id: string; name: string; durationMin: number }[];
  /** Slobodni pocetci (ISO, UTC) i ko je slobodan u tom trenutku */
  slots: { start: string; staffIds: string[] }[];
}

interface LocationServiceRow {
  timezone: string;
  slot_step_min: number;
  duration_min: number;
  buffer_min: number;
  price: string;
  currency: string;
  service_name: string;
}
interface StaffRow {
  id: string;
  display_name: string;
  duration_override_min: number | null;
}
interface WeeklyRow {
  staff_id: string;
  location_id: string;
  weekday: number;
  start_hm: string;
  end_hm: string;
}
interface ExceptionRow {
  staff_id: string;
  location_id: string | null;
  work_date: string;
  start_hm: string | null;
  end_hm: string | null;
}
interface IntervalRow {
  staff_id: string;
  s: string;
  e: string;
}

/**
 * Ucitava podatke za jedan dan i racuna slobodne termine.
 * Vraca null ako lokacija ili usluga ne postoje / nisu aktivne u ovom salonu.
 * Pozivati unutar withTenant().
 */
export async function getAvailability(
  client: PoolClient,
  q: AvailabilityQuery,
): Promise<AvailabilityResult | null> {
  // 1) Lokacija + usluga (cena i trajanje po lokaciji)
  const ls = await client.query<LocationServiceRow>(
    `SELECT l.timezone, l.slot_step_min, ls.duration_min, ls.buffer_min, ls.price::text AS price,
            ls.currency, s.name AS service_name
       FROM locations l
       JOIN location_services ls ON ls.location_id = l.id AND ls.is_active
       JOIN services s ON s.id = ls.service_id AND s.is_active AND s.organization_id = l.organization_id
      WHERE l.id = $1 AND l.organization_id = $2 AND l.is_active AND ls.service_id = $3`,
    [q.locationId, q.organizationId, q.serviceId],
  );
  const loc = ls.rows[0];
  if (!loc) return null;

  // 2) Zaposleni koji rade tu uslugu na toj lokaciji (opciono samo jedan izabrani)
  const staffRes = await client.query<StaffRow>(
    `SELECT st.id, st.display_name, ss.duration_override_min
       FROM staff st
       JOIN staff_locations sl ON sl.staff_id = st.id AND sl.location_id = $1
       JOIN staff_services ss ON ss.staff_id = st.id AND ss.service_id = $2
      WHERE st.organization_id = $3 AND st.is_active
        AND ($4::bigint IS NULL OR st.id = $4::bigint)
      ORDER BY st.sort_order, st.display_name`,
    [q.locationId, q.serviceId, q.organizationId, q.staffId],
  );
  const staff = staffRes.rows;

  const result: AvailabilityResult = {
    date: q.date,
    timezone: loc.timezone,
    service: {
      id: q.serviceId,
      name: loc.service_name,
      price: loc.price,
      currency: loc.currency,
      durationMin: loc.duration_min,
      bufferMin: loc.buffer_min,
    },
    staff: staff.map((s) => ({
      id: s.id,
      name: s.display_name,
      durationMin: s.duration_override_min ?? loc.duration_min,
    })),
    slots: [],
  };
  if (staff.length === 0) return result;
  const staffIds = staff.map((s) => s.id);

  // 3) Smene: nedeljni obrazac i izuzeci za taj datum
  const weekday = weekdayMonday0(q.date);
  const weeklyRes = await client.query<WeeklyRow>(
    `SELECT ws.staff_id, ws.location_id, ws.weekday,
            to_char(t.starts_at, 'HH24:MI') AS start_hm, to_char(t.ends_at, 'HH24:MI') AS end_hm
       FROM weekly_schedule ws
       JOIN shift_templates t ON t.id = ws.shift_template_id
      WHERE ws.staff_id = ANY($1::bigint[]) AND ws.weekday = $2`,
    [staffIds, weekday],
  );
  const exceptionRes = await client.query<ExceptionRow>(
    `SELECT se.staff_id, se.location_id, to_char(se.work_date, 'YYYY-MM-DD') AS work_date,
            to_char(t.starts_at, 'HH24:MI') AS start_hm, to_char(t.ends_at, 'HH24:MI') AS end_hm
       FROM schedule_exceptions se
       LEFT JOIN shift_templates t ON t.id = se.shift_template_id
      WHERE se.staff_id = ANY($1::bigint[]) AND se.work_date = $2::date`,
    [staffIds, q.date],
  );

  // 4) Prozor dana u UTC-u (lokalna ponoc do ponoci), za pauze i termine
  const dayStartMs = zonedTimeToUtcMs(q.date, '00:00', loc.timezone);
  const dayEndMs = zonedTimeToUtcMs(addDays(q.date, 1), '00:00', loc.timezone);
  const windowParams = [staffIds, new Date(dayStartMs).toISOString(), new Date(dayEndMs).toISOString()];

  const timeOffRes = await client.query<IntervalRow>(
    `SELECT staff_id,
            floor(extract(epoch FROM lower(during)) * 1000)::bigint::text AS s,
            floor(extract(epoch FROM upper(during)) * 1000)::bigint::text AS e
       FROM time_off
      WHERE staff_id = ANY($1::bigint[]) AND during && tstzrange($2::timestamptz, $3::timestamptz)`,
    windowParams,
  );

  const busyRes = await client.query<IntervalRow>(
    `SELECT staff_id,
            floor(extract(epoch FROM starts_at) * 1000)::bigint::text AS s,
            floor(extract(epoch FROM ends_at) * 1000)::bigint::text AS e
       FROM appointments
      WHERE organization_id = $4 AND staff_id = ANY($1::bigint[])
        AND ${BUSY}
        AND ($5::bigint IS NULL OR id <> $5::bigint)
        AND during && tstzrange($2::timestamptz, $3::timestamptz)`,
    [...windowParams, q.organizationId, q.excludeAppointmentId ?? null],
  );

  const special = (await loadSpecialHours(client, [q.locationId], q.date, q.date)).get(q.locationId);
  const timeOffByStaff = groupIntervals(timeOffRes.rows);
  const busyByStaff = groupIntervals(busyRes.rows);

  const earliestStartMs = q.nowMs + (q.minNoticeMin ?? MIN_NOTICE_MIN) * 60_000;
  result.slots = mergedSlotsForDate({
    date: q.date,
    locationId: q.locationId,
    timezone: loc.timezone,
    stepMin: loc.slot_step_min,
    bufferMin: loc.buffer_min,
    staff: result.staff,
    weekly: weeklyRes.rows,
    exceptions: exceptionRes.rows,
    special,
    timeOffByStaff,
    busyByStaff,
    earliestStartMs,
  }).map((m) => ({
    start: new Date(m.start).toISOString(),
    staffIds: m.staffIds,
  }));
  return result;
}

export interface OpenDatesQuery {
  organizationId: string;
  locationId: string;
  serviceId: string;
  staffId: string | null;
  from: string;
  to: string;
  nowMs: number;
}

/**
 * Datumi u [from, to] na koj ima bar jedan slobodan slot (isti algoritam kao getAvailability).
 * Prošli dani, vikendi bez smene i popunjeni dani nisu u listi.
 */
export async function getOpenDates(
  client: PoolClient,
  q: OpenDatesQuery,
): Promise<{ timezone: string; dates: string[] } | null> {
  const ls = await client.query<LocationServiceRow>(
    `SELECT l.timezone, l.slot_step_min, ls.duration_min, ls.buffer_min, ls.price::text AS price,
            ls.currency, s.name AS service_name
       FROM locations l
       JOIN location_services ls ON ls.location_id = l.id AND ls.is_active
       JOIN services s ON s.id = ls.service_id AND s.is_active AND s.organization_id = l.organization_id
      WHERE l.id = $1 AND l.organization_id = $2 AND l.is_active AND ls.service_id = $3`,
    [q.locationId, q.organizationId, q.serviceId],
  );
  const loc = ls.rows[0];
  if (!loc) return null;

  const staffRes = await client.query<StaffRow>(
    `SELECT st.id, st.display_name, ss.duration_override_min
       FROM staff st
       JOIN staff_locations sl ON sl.staff_id = st.id AND sl.location_id = $1
       JOIN staff_services ss ON ss.staff_id = st.id AND ss.service_id = $2
      WHERE st.organization_id = $3 AND st.is_active
        AND ($4::bigint IS NULL OR st.id = $4::bigint)
      ORDER BY st.sort_order, st.display_name`,
    [q.locationId, q.serviceId, q.organizationId, q.staffId],
  );
  const staff = staffRes.rows.map((s) => ({
    id: s.id,
    durationMin: s.duration_override_min ?? loc.duration_min,
  }));
  if (staff.length === 0) return { timezone: loc.timezone, dates: [] };

  const staffIds = staff.map((s) => s.id);
  const rangeStart = new Date(zonedTimeToUtcMs(q.from, '00:00', loc.timezone)).toISOString();
  const rangeEnd = new Date(zonedTimeToUtcMs(addDays(q.to, 1), '00:00', loc.timezone)).toISOString();

  const weeklyRes = await client.query<WeeklyRow>(
    `SELECT ws.staff_id, ws.location_id, ws.weekday,
            to_char(t.starts_at, 'HH24:MI') AS start_hm, to_char(t.ends_at, 'HH24:MI') AS end_hm
       FROM weekly_schedule ws
       JOIN shift_templates t ON t.id = ws.shift_template_id
      WHERE ws.staff_id = ANY($1::bigint[])`,
    [staffIds],
  );
  const exceptionRes = await client.query<ExceptionRow>(
    `SELECT se.staff_id, se.location_id, to_char(se.work_date, 'YYYY-MM-DD') AS work_date,
            to_char(t.starts_at, 'HH24:MI') AS start_hm, to_char(t.ends_at, 'HH24:MI') AS end_hm
       FROM schedule_exceptions se
       LEFT JOIN shift_templates t ON t.id = se.shift_template_id
      WHERE se.staff_id = ANY($1::bigint[]) AND se.work_date BETWEEN $2::date AND $3::date`,
    [staffIds, q.from, q.to],
  );
  const windowParams = [staffIds, rangeStart, rangeEnd];
  const timeOffRes = await client.query<IntervalRow>(
    `SELECT staff_id,
            floor(extract(epoch FROM lower(during)) * 1000)::bigint::text AS s,
            floor(extract(epoch FROM upper(during)) * 1000)::bigint::text AS e
       FROM time_off
      WHERE staff_id = ANY($1::bigint[]) AND during && tstzrange($2::timestamptz, $3::timestamptz)`,
    windowParams,
  );
  const busyRes = await client.query<IntervalRow>(
    `SELECT staff_id,
            floor(extract(epoch FROM starts_at) * 1000)::bigint::text AS s,
            floor(extract(epoch FROM ends_at) * 1000)::bigint::text AS e
       FROM appointments
      WHERE organization_id = $4 AND staff_id = ANY($1::bigint[])
        AND ${BUSY}
        AND during && tstzrange($2::timestamptz, $3::timestamptz)`,
    [...windowParams, q.organizationId],
  );

  const special = (await loadSpecialHours(client, [q.locationId], q.from, q.to)).get(q.locationId);
  const timeOffByStaff = groupIntervals(timeOffRes.rows);
  const busyByStaff = groupIntervals(busyRes.rows);
  const earliestStartMs = q.nowMs + MIN_NOTICE_MIN * 60_000;
  const dates: string[] = [];
  for (const date of eachDateInclusive(q.from, q.to)) {
    if (!isBookableDate(date, q.nowMs, loc.timezone)) continue;
    const slots = mergedSlotsForDate({
      date,
      locationId: q.locationId,
      timezone: loc.timezone,
      stepMin: loc.slot_step_min,
      bufferMin: loc.buffer_min,
      staff,
      weekly: weeklyRes.rows,
      exceptions: exceptionRes.rows.filter((r) => r.work_date === date),
      special,
      timeOffByStaff,
      busyByStaff,
      earliestStartMs,
    });
    if (slots.length > 0) dates.push(date);
  }
  return { timezone: loc.timezone, dates };
}

function groupIntervals(rows: IntervalRow[]): Map<string, Interval[]> {
  const m = new Map<string, Interval[]>();
  for (const r of rows) {
    const list = m.get(r.staff_id) ?? [];
    list.push({ start: Number(r.s), end: Number(r.e) });
    m.set(r.staff_id, list);
  }
  return m;
}

function mergedSlotsForDate(args: {
  date: string;
  locationId: string;
  timezone: string;
  stepMin: number;
  bufferMin: number;
  staff: { id: string; durationMin: number }[];
  weekly: WeeklyRow[];
  exceptions: ExceptionRow[];
  special: LocationSpecialHours | undefined;
  timeOffByStaff: Map<string, Interval[]>;
  busyByStaff: Map<string, Interval[]>;
  earliestStartMs: number;
}): { start: number; staffIds: string[] }[] {
  const period = specialDay(args.special, args.date);
  const perStaff = args.staff.map((s) => {
    const weekly: WeeklyEntry[] = args.weekly
      .filter((r) => r.staff_id === s.id)
      .map((r) => ({ locationId: r.location_id, weekday: r.weekday, shift: { start: r.start_hm, end: r.end_hm } }));
    const exceptions: ExceptionEntry[] = args.exceptions
      .filter((r) => r.staff_id === s.id)
      .map((r) => ({
        workDate: r.work_date,
        locationId: r.location_id,
        shift: r.start_hm && r.end_hm ? { start: r.start_hm, end: r.end_hm } : null,
      }));
    const shift = limitShift(resolveShift({ date: args.date, locationId: args.locationId, weekly, exceptions }), period);
    const starts = computeSlots({
      date: args.date,
      timezone: args.timezone,
      stepMin: args.stepMin,
      durationMin: s.durationMin,
      bufferMin: args.bufferMin,
      shift,
      timeOff: args.timeOffByStaff.get(s.id) ?? [],
      busy: args.busyByStaff.get(s.id) ?? [],
      earliestStartMs: args.earliestStartMs,
    });
    return { staffId: s.id, starts };
  });
  return mergeStaffSlots(perStaff);
}
