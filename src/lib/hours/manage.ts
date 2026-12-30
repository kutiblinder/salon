import type { PoolClient } from 'pg';
import type { AdminContext } from '../admin/core';
import { writeAudit } from '../audit';
import { addDays, localDateOf } from '../availability/time';
import { formatTime } from '../panel/format';
import type { PanelContext } from '../panel/core';
import { isDate, parseShiftWindow } from '../panel/schedule';
import type { ShiftWindow } from '../availability/schedule';
import { UserFacingError } from '../user-error';
import { loadSpecialHours } from './load';
import { fitsPeriod, formatPeriod, hasEffect, specialDay, type LocationSpecialHours } from './special';
import { NOTICE_MAX, PERIOD_NOTE_MAX, type HoursConflict, type HoursLocation, type NoticeRow, type PeriodRow } from './types';

/** Najduzi period i koliko unapred se unosi (dani). */
const MAX_PERIOD_DAYS = 366;
const MAX_DAYS_AHEAD = 730;

/** Ko i nad cim sme: isto za panel salona i admin platforme. */
export interface HoursScope {
  organizationId: string;
  userId: string;
  /** Aktivni objekti koje nalog vidi */
  visible: HoursLocation[];
  /** Objekti kojima nalog menja radno vreme */
  manageable: HoursLocation[];
  /** Sme da objavi napomenu za ceo salon */
  wholeSalon: boolean;
  canViewClient(locationId: string, staffId: string): boolean;
}

export function panelHoursScope(ctx: PanelContext): HoursScope {
  return {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    visible: ctx.locationsFor('schedule.manage'),
    // Zaposleni sa "samo svoje" menja svoj raspored, ali ne i radno vreme objekta
    manageable: ctx.locations.filter((l) => ctx.canAll('schedule.manage', l.id)),
    wholeSalon: ctx.can('schedule.manage', { staffId: null }),
    canViewClient: (locationId, staffId) => ctx.can('clients.view', { locationId, staffId }),
  };
}

export async function adminHoursScope(client: PoolClient, ctx: AdminContext): Promise<HoursScope> {
  ctx.require('schedule.manage');
  const locations = await client.query<HoursLocation>(
    `SELECT id, name, timezone FROM locations WHERE organization_id = $1 AND is_active ORDER BY sort_order, name`,
    [ctx.organizationId],
  );
  return {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    visible: locations.rows,
    manageable: locations.rows,
    wholeSalon: true,
    canViewClient: () => ctx.can('clients.view'),
  };
}

function todayIn(locations: HoursLocation[], nowMs: number): string {
  return localDateOf(nowMs, locations[0]?.timezone ?? 'Europe/Belgrade');
}

function requireLocation(scope: HoursScope, locationId: string): HoursLocation {
  const location = scope.manageable.find((l) => l.id === locationId);
  if (!location) throw new UserFacingError('Nemate dozvolu za ovaj objekat.');
  return location;
}

function parseText(raw: unknown, max: number, tooLong: string): string | null {
  const text = typeof raw === 'string' ? raw.trim().replace(/\r\n/g, '\n') : '';
  if (text.length > max) throw new UserFacingError(tooLong);
  return text || null;
}

export interface PeriodInput {
  locationIds: string[];
  from: string;
  to: string;
  hours: ShiftWindow | null;
  includeClosedDays: boolean;
  note: string | null;
}

export function parsePeriodForm(form: FormData): PeriodInput {
  const from = form.get('fromDate');
  // Prazan zavrsni datum = jedan dan
  const to = form.get('toDate') || from;
  if (!isDate(from) || !isDate(to)) throw new UserFacingError('Unesite datum.');
  if (to < from) throw new UserFacingError('Završni datum ne može biti pre početnog.');
  const open = form.get('kind') === 'hours';
  const hours = open ? parseShiftWindow(form.get('opensAt'), form.get('closesAt')) : null;
  if (open && !hours) throw new UserFacingError('Unesite od kada do kada radite.');
  return {
    locationIds: [...new Set(form.getAll('locationId').map(String))],
    from,
    to,
    hours,
    includeClosedDays: open && form.get('includeClosedDays') === 'on',
    note: parseText(form.get('note'), PERIOD_NOTE_MAX, `Razlog može imati najviše ${PERIOD_NOTE_MAX} karaktera.`),
  };
}

/** Predstojeci termini koji ne staju u posebno radno vreme (period ih ne otkazuje). */
async function loadConflicts(
  client: PoolClient,
  scope: HoursScope,
  special: Map<string, LocationSpecialHours>,
): Promise<(HoursConflict & { periodId: string })[]> {
  const res = await client.query<{
    id: string;
    location_id: string;
    staff_id: string;
    staff: string;
    starts_at: Date;
    duration: number;
    timezone: string;
    service: string;
    name: string;
    phone: string | null;
  }>(
    `SELECT a.id, a.location_id, a.staff_id, st.display_name AS staff, a.starts_at, a.duration_snapshot_min AS duration,
            l.timezone, a.service_name_snapshot AS service,
            coalesce(a.guest_name, u.full_name) AS name, coalesce(a.guest_phone, u.phone) AS phone
       FROM appointments a
       JOIN locations l ON l.id = a.location_id
       JOIN staff st ON st.id = a.staff_id
       LEFT JOIN users u ON u.id = a.client_user_id
      WHERE a.organization_id = $1 AND a.location_id = ANY($2::bigint[]) AND a.status IN ('pending', 'confirmed')
        AND a.starts_at + make_interval(mins => a.duration_snapshot_min) > now()
      ORDER BY a.starts_at`,
    [scope.organizationId, [...special.keys()]],
  );
  return res.rows.flatMap((r) => {
    const date = localDateOf(r.starts_at.getTime(), r.timezone);
    const time = formatTime(r.starts_at, r.timezone);
    const period = specialDay(special.get(r.location_id), date);
    if (!period || fitsPeriod(period, time, r.duration)) return [];
    return {
      periodId: period.id,
      id: r.id,
      date,
      time,
      locationId: r.location_id,
      serviceName: r.service,
      staffName: r.staff,
      clientName: r.name,
      clientPhone: scope.canViewClient(r.location_id, r.staff_id) ? r.phone : null,
    };
  });
}

/** Tekuci i buduci periodi vidljivih objekata, sa terminima koji su i dalje zakazani. */
export async function loadPeriods(client: PoolClient, scope: HoursScope, nowMs: number): Promise<PeriodRow[]> {
  const today = todayIn(scope.visible, nowMs);
  const special = await loadSpecialHours(client, scope.visible.map((l) => l.id), today, '9999-12-31');
  // Spisak klijenata vide samo oni koji menjaju radno vreme
  const managed = new Map([...special].filter(([id]) => scope.manageable.some((l) => l.id === id)));
  const conflicts = await loadConflicts(client, scope, managed);
  return scope.visible
    .flatMap((l) =>
      (special.get(l.id)?.periods ?? []).map((p) => ({
        ...p,
        locationId: l.id,
        locationName: l.name,
        canManage: managed.has(l.id),
        conflicts: conflicts.filter((c) => c.periodId === p.id),
      })),
    )
    .sort((a, b) => a.from.localeCompare(b.from));
}

export type SavePeriodResult = { saved: true } | { saved: false; conflicts: HoursConflict[] };

/**
 * Upis posebnog radnog vremena za jedan ili vise objekata. Ako ima termina van tog vremena, ne cuva
 * se dok korisnik ne potvrdi bas te termine (acknowledged); termini ostaju, salon zove klijente.
 */
export async function createPeriod(
  client: PoolClient,
  scope: HoursScope,
  input: PeriodInput,
  acknowledged: string[],
  nowMs: number,
): Promise<SavePeriodResult> {
  if (input.locationIds.length === 0) throw new UserFacingError('Izaberite objekat.');
  const locations = input.locationIds.map((id) => requireLocation(scope, id));
  const today = todayIn(locations, nowMs);
  if (input.to < today) throw new UserFacingError('Taj period je već prošao.');
  if (input.to > addDays(today, MAX_DAYS_AHEAD)) throw new UserFacingError('Unesite datum u naredne dve godine.');
  if (input.to > addDays(input.from, MAX_PERIOD_DAYS)) throw new UserFacingError('Period može trajati najviše godinu dana.');

  const existing = await loadSpecialHours(client, input.locationIds, input.from, input.to);
  const planned = new Map<string, LocationSpecialHours>();
  for (const l of locations) {
    const current = existing.get(l.id);
    const taken = current?.periods[0];
    if (taken) {
      throw new UserFacingError(
        `${l.name} već ima posebno radno vreme (${formatPeriod(taken.from, taken.to, true)}). Prvo obrišite taj unos.`,
      );
    }
    const special = {
      periods: [{ id: l.id, from: input.from, to: input.to, hours: input.hours, includeClosedDays: input.includeClosedDays, note: input.note }],
      openWeekdays: current?.openWeekdays ?? [],
    };
    if (!hasEffect(special, input.from, input.to)) {
      throw new UserFacingError(`${l.name} tada inače ne radi. Ako ipak radite, označite „Radimo i danima kad je inače zatvoreno“.`);
    }
    planned.set(l.id, special);
  }

  const conflicts = await loadConflicts(client, scope, planned);
  if (conflicts.some((c) => !acknowledged.includes(c.id))) return { saved: false, conflicts };

  for (const l of locations) {
    let id: string;
    try {
      const ins = await client.query<{ id: string }>(
        `INSERT INTO location_hour_periods
           (organization_id, location_id, starts_on, ends_on, opens_at, closes_at, include_closed_days, note)
         VALUES ($1, $2, $3::date, $4::date, $5::time, $6::time, $7, $8) RETURNING id`,
        [
          scope.organizationId,
          l.id,
          input.from,
          input.to,
          input.hours?.start ?? null,
          input.hours?.end ?? null,
          input.includeClosedDays,
          input.note,
        ],
      );
      id = ins.rows[0].id;
    } catch (error) {
      // Neko je istovremeno upisao preklopljen period
      if ((error as { code?: string }).code === '23P01') {
        throw new UserFacingError(`${l.name} već ima posebno radno vreme u tom periodu. Osvežite stranicu.`);
      }
      throw error;
    }
    await writeAudit(client, {
      organizationId: scope.organizationId,
      userId: scope.userId,
      action: 'hours.period.create',
      objectType: 'location_hour_period',
      objectId: id,
      newValue: {
        locationId: l.id,
        from: input.from,
        to: input.to,
        hours: input.hours,
        includeClosedDays: input.includeClosedDays,
        note: input.note,
        keptAppointments: conflicts.filter((c) => c.locationId === l.id).length,
      },
    });
  }
  return { saved: true };
}

export async function deletePeriod(client: PoolClient, scope: HoursScope, id: string): Promise<void> {
  const res = await client.query<{ location_id: string; value: unknown }>(
    `SELECT location_id, jsonb_build_object('locationId', location_id::text, 'from', starts_on, 'to', ends_on,
              'opens', opens_at, 'closes', closes_at, 'includeClosedDays', include_closed_days, 'note', note) AS value
       FROM location_hour_periods WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
    [id, scope.organizationId],
  );
  const old = res.rows[0];
  if (!old) throw new UserFacingError('Unos više ne postoji.');
  requireLocation(scope, old.location_id);
  await client.query(`DELETE FROM location_hour_periods WHERE id = $1`, [id]);
  await writeAudit(client, {
    organizationId: scope.organizationId,
    userId: scope.userId,
    action: 'hours.period.delete',
    objectType: 'location_hour_period',
    objectId: id,
    oldValue: old.value,
  });
}

export interface NoticeInput {
  /** null = ceo salon */
  locationId: string | null;
  body: string;
  /** null = od danas */
  from: string | null;
  to: string | null;
}

export function parseNoticeForm(form: FormData): NoticeInput {
  const body = parseText(form.get('body'), NOTICE_MAX, `Napomena može imati najviše ${NOTICE_MAX} karaktera.`);
  if (!body) throw new UserFacingError('Upišite tekst napomene.');
  const date = (name: string) => {
    const raw = form.get(name);
    if (!raw) return null;
    if (!isDate(raw)) throw new UserFacingError('Datum nije ispravan.');
    return raw;
  };
  return { body, locationId: String(form.get('locationId') ?? '') || null, from: date('fromDate'), to: date('toDate') };
}

export async function createNotice(client: PoolClient, scope: HoursScope, input: NoticeInput, nowMs: number): Promise<void> {
  if (input.locationId) requireLocation(scope, input.locationId);
  else if (!scope.wholeSalon) throw new UserFacingError('Izaberite objekat za koji važi napomena.');
  const today = todayIn(scope.manageable, nowMs);
  const from = input.from ?? today;
  if (input.to && input.to < from) throw new UserFacingError('Završni datum ne može biti pre početnog.');
  if (input.to && input.to < today) throw new UserFacingError('Taj period je već prošao.');
  const ins = await client.query<{ id: string }>(
    `INSERT INTO site_notices (organization_id, location_id, body, starts_on, ends_on)
     VALUES ($1, $2, $3, $4::date, $5::date) RETURNING id`,
    [scope.organizationId, input.locationId, input.body, from, input.to],
  );
  await writeAudit(client, {
    organizationId: scope.organizationId,
    userId: scope.userId,
    action: 'notice.create',
    objectType: 'site_notice',
    objectId: ins.rows[0].id,
    newValue: { locationId: input.locationId, body: input.body, from, to: input.to },
  });
}

export async function deleteNotice(client: PoolClient, scope: HoursScope, id: string): Promise<void> {
  const res = await client.query<{ location_id: string | null; value: unknown }>(
    `SELECT location_id, jsonb_build_object('locationId', location_id::text, 'body', body, 'from', starts_on, 'to', ends_on) AS value
       FROM site_notices WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
    [id, scope.organizationId],
  );
  const old = res.rows[0];
  if (!old) throw new UserFacingError('Napomena više ne postoji.');
  if (old.location_id) requireLocation(scope, old.location_id);
  else if (!scope.wholeSalon) throw new UserFacingError('Napomenu za ceo salon menja vlasnik.');
  await client.query(`DELETE FROM site_notices WHERE id = $1`, [id]);
  await writeAudit(client, {
    organizationId: scope.organizationId,
    userId: scope.userId,
    action: 'notice.delete',
    objectType: 'site_notice',
    objectId: id,
    oldValue: old.value,
  });
}

/** Napomene koje su na sajtu ili tek treba da se pojave. */
export async function loadNotices(client: PoolClient, scope: HoursScope, nowMs: number): Promise<NoticeRow[]> {
  const res = await client.query<Omit<NoticeRow, 'canManage'>>(
    `SELECT n.id, n.location_id AS "locationId", l.name AS "locationName", n.body,
            to_char(n.starts_on, 'YYYY-MM-DD') AS "from", to_char(n.ends_on, 'YYYY-MM-DD') AS "to"
       FROM site_notices n LEFT JOIN locations l ON l.id = n.location_id
      WHERE n.organization_id = $1 AND (n.ends_on IS NULL OR n.ends_on >= $2::date)
        AND (n.location_id IS NULL OR n.location_id = ANY($3::bigint[]))
      ORDER BY n.starts_on DESC, n.id DESC`,
    [scope.organizationId, todayIn(scope.visible, nowMs), scope.visible.map((l) => l.id)],
  );
  return res.rows.map((n) => ({
    ...n,
    canManage: n.locationId ? scope.manageable.some((l) => l.id === n.locationId) : scope.wholeSalon,
  }));
}
