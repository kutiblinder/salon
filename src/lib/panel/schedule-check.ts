import type { PoolClient } from 'pg';
import { expirePendingAppointments } from '../appointments/expire';
import { resolveShift, type ExceptionEntry, type WeeklyEntry } from '../availability/schedule';
import { hmToMinutes } from '../availability/time';
import type { PanelContext } from './core';
import { deleteException, setWeeklyDay, updateShiftTemplate, upsertException } from './schedule';
import type { ShiftConflict } from './schedule-types';
import { loadTimeOffConflicts } from './time-off';

export type { ShiftConflict } from './schedule-types';

export type SaveShiftResult = { saved: true } | { saved: false; conflicts: ShiftConflict[] };

/** Predstojeci termini ovih radnika koji ne staju u njihovu smenu (izuzetak ima prednost nad nedeljnim). */
async function loadOutsideShift(client: PoolClient, ctx: PanelContext, staffIds: string[]): Promise<ShiftConflict[]> {
  const appointments = await loadTimeOffConflicts(client, ctx, staffIds, { startMs: 0, endMs: Date.UTC(2999, 0) });
  if (appointments.length === 0) return [];
  const staff = await client.query<{ id: string; name: string }>(
    `SELECT id, display_name AS name FROM staff WHERE id = ANY($1::bigint[]) AND organization_id = $2`,
    [staffIds, ctx.organizationId],
  );
  const weekly = await client.query<{ staff_id: string; location_id: string; weekday: number; start_hm: string; end_hm: string }>(
    `SELECT ws.staff_id, ws.location_id, ws.weekday, to_char(t.starts_at, 'HH24:MI') AS start_hm, to_char(t.ends_at, 'HH24:MI') AS end_hm
       FROM weekly_schedule ws JOIN shift_templates t ON t.id = ws.shift_template_id
      WHERE ws.staff_id = ANY($1::bigint[])`,
    [staffIds],
  );
  const exceptions = await client.query<{
    staff_id: string;
    work_date: string;
    location_id: string | null;
    start_hm: string | null;
    end_hm: string | null;
  }>(
    `SELECT se.staff_id, to_char(se.work_date, 'YYYY-MM-DD') AS work_date, se.location_id,
            to_char(t.starts_at, 'HH24:MI') AS start_hm, to_char(t.ends_at, 'HH24:MI') AS end_hm
       FROM schedule_exceptions se LEFT JOIN shift_templates t ON t.id = se.shift_template_id
      WHERE se.staff_id = ANY($1::bigint[]) AND se.work_date = ANY($2::date[])`,
    [staffIds, [...new Set(appointments.map((a) => a.date))]],
  );
  const names = new Map(staff.rows.map((s) => [s.id, s.name]));
  return appointments
    .filter((a) => {
      const shift = resolveShift({
        date: a.date,
        locationId: a.locationId,
        weekly: weekly.rows
          .filter((r) => r.staff_id === a.staffId)
          .map((r): WeeklyEntry => ({
            locationId: r.location_id,
            weekday: Number(r.weekday),
            shift: { start: r.start_hm, end: r.end_hm },
          })),
        exceptions: exceptions.rows
          .filter((r) => r.staff_id === a.staffId)
          .map((r): ExceptionEntry => ({
            workDate: r.work_date,
            locationId: r.location_id,
            shift: r.start_hm && r.end_hm ? { start: r.start_hm, end: r.end_hm } : null,
          })),
      });
      if (!shift) return true;
      const from = hmToMinutes(a.time);
      const durationMin = (Date.parse(a.endsAt) - Date.parse(a.startsAt)) / 60_000;
      return from < hmToMinutes(shift.start) || from + durationMin > hmToMinutes(shift.end);
    })
    .map((a) => ({ ...a, staffName: names.get(a.staffId) }));
}

/**
 * Izmena smena uz upozorenje, isto kao kod odsustva: ako zakazani termini posle izmene ostaju van
 * smene, izmena se vraca (savepoint) dok korisnik ne potvrdi bas te termine (acknowledged).
 * date: izuzetak za jedan dan prikazuje sve termine tog dana koji ne staju; ostale izmene samo one
 * koji su do sada stajali, da stara odstupanja ne traze potvrdu iznova.
 */
async function saveChecked(
  client: PoolClient,
  ctx: PanelContext,
  staffIds: string[],
  date: string | null,
  acknowledged: string[],
  change: () => Promise<void>,
): Promise<SaveShiftResult> {
  await expirePendingAppointments(client, ctx.organizationId);
  const before = date ? new Set<string>() : new Set((await loadOutsideShift(client, ctx, staffIds)).map((c) => c.id));
  await client.query('SAVEPOINT schedule_change');
  await change();
  const conflicts = (await loadOutsideShift(client, ctx, staffIds)).filter((c) => (date ? c.date === date : !before.has(c.id)));
  if (conflicts.some((c) => !acknowledged.includes(c.id))) {
    await client.query('ROLLBACK TO SAVEPOINT schedule_change');
    return { saved: false, conflicts };
  }
  await client.query('RELEASE SAVEPOINT schedule_change');
  return { saved: true };
}

export function upsertExceptionChecked(
  client: PoolClient,
  ctx: PanelContext,
  input: Parameters<typeof upsertException>[2],
  acknowledged: string[],
): Promise<SaveShiftResult> {
  return saveChecked(client, ctx, [input.staffId], input.date, acknowledged, () => upsertException(client, ctx, input));
}

export function deleteExceptionChecked(
  client: PoolClient,
  ctx: PanelContext,
  input: Parameters<typeof deleteException>[2],
  acknowledged: string[],
): Promise<SaveShiftResult> {
  return saveChecked(client, ctx, [input.staffId], input.date, acknowledged, () => deleteException(client, ctx, input));
}

export function setWeeklyDayChecked(
  client: PoolClient,
  ctx: PanelContext,
  input: Parameters<typeof setWeeklyDay>[2],
  acknowledged: string[],
): Promise<SaveShiftResult> {
  return saveChecked(client, ctx, [input.staffId], null, acknowledged, () => setWeeklyDay(client, ctx, input));
}

export async function updateShiftTemplateChecked(
  client: PoolClient,
  ctx: PanelContext,
  input: Parameters<typeof updateShiftTemplate>[2],
  acknowledged: string[],
): Promise<SaveShiftResult> {
  const users = await client.query<{ staff_id: string }>(
    `SELECT staff_id FROM weekly_schedule WHERE shift_template_id = $1
      UNION SELECT staff_id FROM schedule_exceptions WHERE shift_template_id = $1`,
    [input.templateId],
  );
  return saveChecked(client, ctx, users.rows.map((r) => r.staff_id), null, acknowledged, () =>
    updateShiftTemplate(client, ctx, input),
  );
}
