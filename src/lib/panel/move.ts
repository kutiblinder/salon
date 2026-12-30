import type { PoolClient } from 'pg';
import { writeAudit } from '../audit';
import { expirePendingAppointments } from '../appointments/expire';
import type { AppointmentStatus } from '../appointments/status';
import { getAvailability, isBookableDate, type AvailabilityResult } from '../availability/load';
import { localDateOf } from '../availability/time';
import { queueAppointmentEmails } from '../email/appointments';
import { PanelError, type PanelContext } from './core';
import { isAgreedVia, type AgreedVia } from './move-types';

interface MovableAppointment {
  id: string;
  locationId: string;
  staffId: string;
  staffName: string;
  serviceId: string;
  startsAt: Date;
  endsAt: Date;
  status: AppointmentStatus;
  timezone: string;
}

/** Premesta se samo potvrdjen termin koji jos nije prosao (klijent koji kasni moze na kasnije danas). */
export function isMovable(status: AppointmentStatus, endsAtMs: number, nowMs: number): boolean {
  return status === 'confirmed' && endsAtMs > nowMs;
}

async function loadMovable(
  client: PoolClient,
  ctx: PanelContext,
  appointmentId: string,
  nowMs: number,
  lock: boolean,
): Promise<MovableAppointment> {
  const res = await client.query<MovableAppointment>(
    `SELECT a.id, a.location_id AS "locationId", a.staff_id AS "staffId", st.display_name AS "staffName",
            a.service_id AS "serviceId", a.starts_at AS "startsAt", a.ends_at AS "endsAt", a.status, l.timezone
       FROM appointments a
       JOIN staff st ON st.id = a.staff_id
       JOIN locations l ON l.id = a.location_id
      WHERE a.id = $1 AND a.organization_id = $2 ${lock ? 'FOR UPDATE OF a' : ''}`,
    [appointmentId, ctx.organizationId],
  );
  const a = res.rows[0];
  if (!a) throw new PanelError('Termin ne postoji.');
  ctx.require('appointments.manage', { locationId: a.locationId, staffId: a.staffId });
  if (!isMovable(a.status, a.endsAt.getTime(), nowMs)) throw new PanelError('Ovaj termin više ne može da se premesti.');
  return a;
}

async function availabilityFor(
  client: PoolClient,
  ctx: PanelContext,
  a: MovableAppointment,
  staffId: string,
  date: string,
  nowMs: number,
): Promise<AvailabilityResult> {
  ctx.require('appointments.manage', { locationId: a.locationId, staffId });
  const availability = await getAvailability(client, {
    organizationId: ctx.organizationId,
    locationId: a.locationId,
    serviceId: a.serviceId,
    staffId,
    date,
    nowMs,
    minNoticeMin: 0,
    excludeAppointmentId: a.id,
  });
  if (!availability) throw new PanelError('Ova usluga više nije u ponudi, pa termin ne može da se premesti.');
  if (availability.staff.length === 0) throw new PanelError('Izabrani radnik ne radi ovu uslugu u ovom objektu.');
  return availability;
}

/** Slobodni pocetci za premestanje; sam termin koji se premesta ne racuna se kao zauzet. */
export async function loadMoveSlots(
  client: PoolClient,
  ctx: PanelContext,
  input: { appointmentId: string; staffId: string; date: string },
  nowMs: number,
): Promise<{ timezone: string; starts: string[] }> {
  const a = await loadMovable(client, ctx, input.appointmentId, nowMs, false);
  if (!isBookableDate(input.date, nowMs, a.timezone)) return { timezone: a.timezone, starts: [] };
  const availability = await availabilityFor(client, ctx, a, input.staffId, input.date, nowMs);
  return {
    timezone: a.timezone,
    starts: availability.slots
      .map((s) => s.start)
      .filter((s) => input.staffId !== a.staffId || Date.parse(s) !== a.startsAt.getTime()),
  };
}

export interface MoveInput {
  appointmentId: string;
  staffId: string;
  startMs: number;
  /** Stanje koje je korisnik video kad je pitao klijenta: saglasnost vazi samo za tu promenu */
  fromStaffId: string;
  fromStartMs: number;
  /** Salon potvrdjuje da je klijent pristao; bez toga nema premestanja */
  clientAgreed: boolean;
  agreedVia: AgreedVia;
}

/**
 * Premesta termin na drugo vreme i/ili radnika. Cena ostaje dogovorena, a trajanje je
 * trajanje novog radnika. Konacnu zastitu od duplog zakazivanja daje no_double_booking.
 */
export async function moveAppointment(
  client: PoolClient,
  ctx: PanelContext,
  input: MoveInput,
  nowMs: number,
): Promise<{ date: string; locationId: string }> {
  if (input.clientAgreed !== true || !isAgreedVia(input.agreedVia)) {
    throw new PanelError('Prvo pitajte klijenta da li mu promena odgovara, pa označite da je pristao.');
  }
  await expirePendingAppointments(client, ctx.organizationId);
  const a = await loadMovable(client, ctx, input.appointmentId, nowMs, true);
  if (a.staffId !== input.fromStaffId || a.startsAt.getTime() !== input.fromStartMs) {
    throw new PanelError('Termin je u međuvremenu promenjen. Osvežite stranicu.');
  }
  if (input.staffId === a.staffId && input.startMs === a.startsAt.getTime()) {
    throw new PanelError('Izaberite drugo vreme ili drugog radnika.');
  }

  const date = localDateOf(input.startMs, a.timezone);
  if (!isBookableDate(date, nowMs, a.timezone)) throw new PanelError('Izaberite datum u narednih 90 dana.');
  const availability = await availabilityFor(client, ctx, a, input.staffId, date, nowMs);
  if (!availability.slots.some((s) => Date.parse(s.start) === input.startMs)) {
    throw new PanelError('Termin više nije slobodan. Izaberite drugi.');
  }
  const staff = availability.staff[0];
  const startsAt = new Date(input.startMs).toISOString();
  const endsAt = new Date(input.startMs + (staff.durationMin + availability.service.bufferMin) * 60_000).toISOString();

  try {
    await client.query(
      `UPDATE appointments SET staff_id = $2, starts_at = $3, ends_at = $4, duration_snapshot_min = $5 WHERE id = $1`,
      [a.id, staff.id, startsAt, endsAt, staff.durationMin],
    );
  } catch (error) {
    if ((error as { code?: string }).code === '23P01') throw new PanelError('Termin je upravo zauzet. Izaberite drugi.');
    throw error;
  }
  await client.query(
    `INSERT INTO appointment_moves (organization_id, appointment_id, old_staff_id, old_staff_name, new_staff_id,
                                    new_staff_name, old_starts_at, new_starts_at, agreed_via, moved_by_user_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [
      ctx.organizationId, a.id, a.staffId, a.staffName, staff.id, staff.name,
      a.startsAt.toISOString(), startsAt, input.agreedVia, ctx.actor.userId,
    ],
  );
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'appointment.move',
    objectType: 'appointment',
    objectId: a.id,
    oldValue: { staffId: a.staffId, startsAt: a.startsAt.toISOString() },
    newValue: { staffId: staff.id, startsAt, clientAgreedVia: input.agreedVia },
  });
  await queueAppointmentEmails(client, ctx.organizationId, a.id, 'moved', {
    oldStaffId: a.staffId,
    oldStaffName: a.staffName,
    oldStartsAt: a.startsAt,
    actorUserId: ctx.actor.userId,
  });
  return { date, locationId: a.locationId };
}
