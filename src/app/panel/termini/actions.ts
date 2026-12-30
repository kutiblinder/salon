'use server';

import { refresh } from 'next/cache';
import { getAvailability, isBookableDate } from '@/lib/availability/load';
import { isPanelStatusAction } from '@/lib/appointments/status';
import { parseStaffBooking } from '@/lib/appointments/validate';
import { PanelError, runPanelAction, type ActionResult } from '@/lib/panel/context';
import { createAppointmentByStaff, setAppointmentStatus } from '@/lib/panel/appointments';
import { loadMoveSlots, moveAppointment } from '@/lib/panel/move';
import { isAgreedVia } from '@/lib/panel/move-types';
import { formatTime } from '@/lib/panel/format';
import { isId } from '@/lib/ids';
import { isDate } from '@/lib/panel/schedule';
import { kickOutbox } from '@/lib/email/kick';

export async function changeAppointmentStatus(appointmentId: string, to: string): Promise<ActionResult> {
  if (typeof appointmentId !== 'string' || !isId(appointmentId) || !isPanelStatusAction(to)) {
    return { ok: false, error: 'Neispravan zahtev.' };
  }
  const result = await runPanelAction(async (client, ctx) => {
    await setAppointmentStatus(client, ctx, appointmentId, to, Date.now());
    kickOutbox(ctx.organizationId);
    return undefined;
  });
  if (result.ok) refresh();
  return result;
}

export interface SlotOption {
  start: string;
  label: string;
}

/** Slobodni termini za formu "Novi termin" (bez minimalnog vremena unapred). */
export async function loadPanelSlots(
  locationId: string,
  serviceId: string,
  staffId: string | null,
  date: string,
): Promise<ActionResult<SlotOption[]>> {
  if (
    !isId(locationId) || !isId(serviceId) ||
    (staffId !== null && !isId(staffId)) || !isDate(date)
  ) {
    return { ok: false, error: 'Neispravan zahtev.' };
  }
  return runPanelAction(async (client, ctx) => {
    ctx.require('appointments.manage', { locationId, staffId });
    const location = ctx.locations.find((l) => l.id === locationId);
    if (!location) throw new PanelError('Lokacija ne postoji.');
    const nowMs = Date.now();
    if (!isBookableDate(date, nowMs, location.timezone)) return [];
    const availability = await getAvailability(client, {
      organizationId: ctx.organizationId,
      locationId,
      serviceId,
      staffId,
      date,
      nowMs,
      minNoticeMin: 0,
    });
    if (!availability) throw new PanelError('Usluga se ne radi na ovoj lokaciji.');
    return availability.slots.map((s) => ({
      start: s.start,
      label: formatTime(new Date(s.start), location.timezone),
    }));
  });
}

/** Slobodni termini za premestanje jednog termina. */
export async function loadMoveOptions(appointmentId: string, staffId: string, date: string): Promise<ActionResult<SlotOption[]>> {
  if (!isId(appointmentId) || !isId(staffId) || !isDate(date)) return { ok: false, error: 'Neispravan zahtev.' };
  return runPanelAction(async (client, ctx) => {
    const { timezone, starts } = await loadMoveSlots(client, ctx, { appointmentId, staffId, date }, Date.now());
    return starts.map((start) => ({ start, label: formatTime(new Date(start), timezone) }));
  });
}

export async function moveAppointmentTo(input: {
  appointmentId: string;
  staffId: string;
  start: string;
  fromStaffId: string;
  fromStart: string;
  clientAgreed: boolean;
  agreedVia: string;
}): Promise<ActionResult<{ date: string; locationId: string }>> {
  const { appointmentId, staffId, fromStaffId, agreedVia } = input ?? {};
  const startMs = Date.parse(input?.start);
  const fromStartMs = Date.parse(input?.fromStart);
  if (
    !isId(appointmentId) || !isId(staffId) || !isId(fromStaffId) || !isAgreedVia(agreedVia) ||
    !Number.isFinite(startMs) || !Number.isFinite(fromStartMs)
  ) {
    return { ok: false, error: 'Neispravan zahtev.' };
  }
  const result = await runPanelAction(async (client, ctx) => {
    const moved = await moveAppointment(
      client,
      ctx,
      { appointmentId, staffId, startMs, fromStaffId, fromStartMs, clientAgreed: input.clientAgreed === true, agreedVia },
      Date.now(),
    );
    kickOutbox(ctx.organizationId);
    return moved;
  });
  if (result.ok) refresh();
  return result;
}

const BOOKING_ERRORS: Record<string, string> = {
  invalid_id: 'Izaberite uslugu.',
  invalid_start: 'Izaberite termin.',
  invalid_name: 'Unesite ime klijenta.',
  invalid_phone: 'Unesite ispravan broj telefona.',
  invalid_email: 'Email nije ispravan.',
  invalid_note: 'Napomena je predugačka.',
};

export type BookingFormState = ActionResult<{ message: string }> | null;

export async function bookAppointment(_prev: BookingFormState, formData: FormData): Promise<BookingFormState> {
  const parsed = parseStaffBooking(Object.fromEntries(formData));
  if (!parsed.ok) return { ok: false, error: BOOKING_ERRORS[parsed.error] ?? 'Proverite podatke.' };

  const result = await runPanelAction(async (client, ctx) => {
    kickOutbox(ctx.organizationId);
    return createAppointmentByStaff(client, ctx, parsed.value, Date.now());
  });
  if (!result.ok) return result;
  refresh();
  return { ok: true, data: { message: 'Termin je zakazan.' } };
}
