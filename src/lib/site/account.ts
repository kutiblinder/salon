import type { PoolClient } from 'pg';
import { isUuid } from '../panel/schedule';
import { writeAudit } from '../audit';
import { CAN_CANCEL, cancelOwnAppointment } from '../appointments/manage';
import { normalizePhone } from '../appointments/validate';

export interface AccountAppointment {
  id: string;
  status: string;
  startsAt: string;
  timezone: string;
  serviceName: string;
  price: string;
  staffName: string;
  locationName: string;
  locationId: string;
  serviceId: string;
  canCancel: boolean;
}

export async function listClientAppointments(
  client: PoolClient,
  organizationId: string,
  userId: string,
): Promise<AccountAppointment[]> {
  const res = await client.query<{
    id: string;
    status: string;
    starts_at: Date;
    timezone: string;
    service_name: string;
    price: string;
    staff_name: string;
    location_name: string;
    location_id: string;
    service_id: string;
    can_cancel: boolean;
  }>(
    `SELECT a.id, a.status, a.starts_at, l.timezone, a.service_name_snapshot AS service_name,
            a.price_snapshot::text AS price, st.display_name AS staff_name, l.name AS location_name,
            a.location_id, a.service_id,
            (${CAN_CANCEL}) AS can_cancel
       FROM appointments a
       JOIN locations l ON l.id = a.location_id
       JOIN staff st ON st.id = a.staff_id
      WHERE a.organization_id = $1 AND a.client_user_id = $2
      ORDER BY a.starts_at DESC
      LIMIT 50`,
    [organizationId, userId],
  );
  return res.rows.map((r) => ({
    id: r.id,
    status: r.status,
    startsAt: r.starts_at.toISOString(),
    timezone: r.timezone,
    serviceName: r.service_name,
    price: r.price,
    staffName: r.staff_name,
    locationName: r.location_name,
    locationId: r.location_id,
    serviceId: r.service_id,
    canCancel: r.can_cancel,
  }));
}

export async function cancelClientAppointment(
  client: PoolClient,
  organizationId: string,
  userId: string,
  appointmentId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(appointmentId)) return { ok: false, error: 'Neispravan zahtev.' };
  const result = await cancelOwnAppointment(client, organizationId, userId, appointmentId);
  if (result.ok) return { ok: true };
  if (result.error === 'not_found') return { ok: false, error: 'Termin nije pronađen.' };
  return { ok: false, error: 'Ovaj termin se više ne može otkazati.' };
}

/** Ime zaposlenog dolazi iz njegovog profila (panel, Zaposleni), pa ga nalog ne menja sam. */
export async function hasStaffProfile(client: PoolClient, organizationId: string, userId: string): Promise<boolean> {
  const res = await client.query('SELECT 1 FROM staff WHERE user_id = $1 AND organization_id = $2', [userId, organizationId]);
  return (res.rowCount ?? 0) > 0;
}

/**
 * Klijent menja svoje ime i telefon. Predstojeci termini sa starim podacima naloga dobijaju nove,
 * da salon ne zove pogresan broj; termin unet sa drugim brojem i stari termini se ne diraju.
 */
export async function updateClientProfile(
  client: PoolClient,
  organizationId: string,
  userId: string,
  input: { name: unknown; phone: unknown },
): Promise<{ ok: true } | { ok: false; error: string }> {
  const res = await client.query<{ full_name: string; phone: string | null }>(
    `SELECT full_name, phone FROM users WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
    [userId, organizationId],
  );
  const old = res.rows[0];
  if (!old) return { ok: false, error: 'Nalog ne postoji.' };

  let name = old.full_name;
  if (!(await hasStaffProfile(client, organizationId, userId))) {
    name = typeof input.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
    if (!name || name.length > 100) return { ok: false, error: 'Unesite ime i prezime (do 100 karaktera).' };
  }
  const phone = typeof input.phone === 'string' ? normalizePhone(input.phone) : null;
  if (!phone) return { ok: false, error: 'Unesite ispravan broj telefona, npr. 064 123 4567.' };

  const changed = [...(name !== old.full_name ? ['name'] : []), ...(phone !== old.phone ? ['phone'] : [])];
  if (changed.length === 0) return { ok: true };

  await client.query(`UPDATE users SET full_name = $3, phone = $4, updated_at = now() WHERE id = $1 AND organization_id = $2`, [
    userId,
    organizationId,
    name,
    phone,
  ]);
  await client.query(
    `UPDATE appointments
        SET guest_name = CASE WHEN guest_name = $3 THEN $4 ELSE guest_name END,
            guest_phone = CASE WHEN guest_phone = $5 THEN $6 ELSE guest_phone END
      WHERE client_user_id = $1 AND organization_id = $2 AND status IN ('pending', 'confirmed') AND starts_at > now()`,
    [userId, organizationId, old.full_name, name, old.phone, phone],
  );
  // Licni podaci ne idu u audit log, samo sta je menjano
  await writeAudit(client, {
    organizationId,
    userId,
    action: 'account.update',
    objectType: 'user',
    objectId: userId,
    newValue: { changed },
  });
  return { ok: true };
}
