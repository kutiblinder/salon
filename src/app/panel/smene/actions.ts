'use server';

import { refresh } from 'next/cache';
import { PanelError, runPanelAction, type ActionResult } from '@/lib/panel/context';
import {
  createShiftTemplate,
  deleteShiftTemplate,
  isDate,
  isUuid,
  isWeekday,
  parseShiftWindow,
  parseTemplateName,
} from '@/lib/panel/schedule';
import {
  deleteExceptionChecked,
  setWeeklyDayChecked,
  updateShiftTemplateChecked,
  upsertExceptionChecked,
  type SaveShiftResult,
  type ShiftConflict,
} from '@/lib/panel/schedule-check';

/** conflicts: izmena NIJE sacuvana, zakazani termini bi ostali van smene */
export type ShiftActionResult = ActionResult<{ message: string; conflicts?: ShiftConflict[] }>;
export type FormState = ShiftActionResult | null;

function outcome(result: SaveShiftResult, message: string): { message: string; conflicts?: ShiftConflict[] } {
  return result.saved ? { message } : { message: '', conflicts: result.conflicts };
}

/** ID-jevi termina za koje je korisnik potvrdio da ce pozvati klijente. */
function parseAcknowledged(ids: unknown): string[] {
  return Array.isArray(ids) ? ids.map(String).filter(isUuid) : [];
}

function refreshed<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) refresh();
  return result;
}

export async function saveTemplate(_prev: FormState, formData: FormData): Promise<FormState> {
  const locationId = String(formData.get('locationId') ?? '');
  const templateId = String(formData.get('templateId') ?? '');
  const name = parseTemplateName(formData.get('name'));
  const window = parseShiftWindow(formData.get('startsAt'), formData.get('endsAt'));
  if (!isUuid(locationId) || !name) return { ok: false, error: 'Unesite naziv šablona (do 80 karaktera).' };
  if (!window) return { ok: false, error: 'Kraj smene mora biti posle početka, u istom danu.' };
  const acknowledged = parseAcknowledged(formData.getAll('acknowledged'));

  const result = await runPanelAction(async (client, ctx) => {
    if (templateId) {
      if (!isUuid(templateId)) throw new PanelError('Neispravan zahtev.');
      const input = { templateId, name, start: window.start, end: window.end };
      return outcome(await updateShiftTemplateChecked(client, ctx, input, acknowledged), 'Šablon je sačuvan.');
    }
    await createShiftTemplate(client, ctx, { locationId, name, start: window.start, end: window.end });
    return { message: 'Šablon je dodat.' };
  });
  return refreshed(result);
}

export async function removeTemplate(templateId: string): Promise<ActionResult> {
  if (!isUuid(templateId)) return { ok: false, error: 'Neispravan zahtev.' };
  return refreshed(
    await runPanelAction(async (client, ctx) => {
      await deleteShiftTemplate(client, ctx, templateId);
      return undefined;
    }),
  );
}

/** Prazan templateId = ne radi na ovoj lokaciji. '__other__' = ne diraj drugi objekat. */
export async function saveWeeklyDay(
  staffId: string,
  locationId: string,
  weekday: number,
  templateId: string,
  acknowledged: string[],
): Promise<ShiftActionResult> {
  if (!isUuid(staffId) || !isUuid(locationId) || !isWeekday(weekday)) {
    return { ok: false, error: 'Neispravan zahtev.' };
  }
  if (templateId === '__other__') return { ok: true, data: { message: '' } };
  if (templateId !== '' && !isUuid(templateId)) return { ok: false, error: 'Neispravan zahtev.' };
  return refreshed(
    await runPanelAction(async (client, ctx) => {
      const input = { staffId, locationId, weekday, templateId: templateId === '' ? null : templateId };
      return outcome(await setWeeklyDayChecked(client, ctx, input, parseAcknowledged(acknowledged)), '');
    }),
  );
}

export async function saveException(_prev: FormState, formData: FormData): Promise<FormState> {
  const locationId = String(formData.get('locationId') ?? '');
  const staffId = String(formData.get('staffId') ?? '');
  const date = String(formData.get('date') ?? '');
  const kind = String(formData.get('kind') ?? '');
  const templateId = String(formData.get('templateId') ?? '');
  if (!isUuid(locationId) || !isUuid(staffId) || !isDate(date)) {
    return { ok: false, error: 'Izaberite radnika i datum.' };
  }
  if (kind !== 'off' && kind !== 'shift') return { ok: false, error: 'Izaberite vrstu izuzetka.' };
  if (kind === 'shift' && !isUuid(templateId)) return { ok: false, error: 'Izaberite šablon smene.' };
  const acknowledged = parseAcknowledged(formData.getAll('acknowledged'));

  const result = await runPanelAction(async (client, ctx) => {
    const input =
      kind === 'off'
        ? { staffId, date, kind: 'off' as const, locationId }
        : { staffId, date, kind: 'shift' as const, locationId, templateId };
    return outcome(await upsertExceptionChecked(client, ctx, input, acknowledged), 'Izuzetak je sačuvan.');
  });
  return refreshed(result);
}

export async function removeException(
  staffId: string,
  date: string,
  locationId: string,
  acknowledged: string[],
): Promise<ShiftActionResult> {
  if (!isUuid(staffId) || !isDate(date) || !isUuid(locationId)) return { ok: false, error: 'Neispravan zahtev.' };
  return refreshed(
    await runPanelAction(async (client, ctx) => {
      const input = { staffId, date, locationId };
      return outcome(await deleteExceptionChecked(client, ctx, input, parseAcknowledged(acknowledged)), '');
    }),
  );
}
