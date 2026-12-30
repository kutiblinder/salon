import type { PoolClient } from 'pg';
import { writeAudit } from '../audit';
import { AdminError, type AdminContext } from './core';
import type { AdminLocationDetail, AdminLocationListItem, LocationHour } from './locations-types';

export type { AdminLocationDetail, AdminLocationListItem, LocationHour } from './locations-types';
export {
  parseHoursForm,
  parseLocationName,
  parseOptionalEmail,
  parseOptionalLine,
  parseSlotStep,
  parseSortOrder,
} from './locations-types';

function requireManage(ctx: AdminContext) {
  ctx.require('locations.manage');
}

export async function listLocations(client: PoolClient, ctx: AdminContext): Promise<AdminLocationListItem[]> {
  requireManage(ctx);
  const res = await client.query<AdminLocationListItem>(
    `SELECT id, name, address, city, is_active AS "isActive"
       FROM locations WHERE organization_id = $1
      ORDER BY is_active DESC, sort_order, name`,
    [ctx.organizationId],
  );
  return res.rows;
}

export async function getLocation(
  client: PoolClient,
  ctx: AdminContext,
  locationId: string,
): Promise<AdminLocationDetail | null> {
  requireManage(ctx);
  const res = await client.query<{
    id: string;
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
    timezone: string;
    slot_step_min: number;
    is_active: boolean;
    sort_order: number;
  }>(
    `SELECT id, name, address, city, phone, email::text AS email, timezone, slot_step_min, is_active, sort_order
       FROM locations WHERE id = $1 AND organization_id = $2`,
    [locationId, ctx.organizationId],
  );
  const row = res.rows[0];
  if (!row) return null;
  const hours = await client.query<{ weekday: number; opens: string; closes: string }>(
    `SELECT weekday, to_char(opens_at, 'HH24:MI') AS opens, to_char(closes_at, 'HH24:MI') AS closes
       FROM location_hours WHERE location_id = $1 ORDER BY weekday`,
    [locationId],
  );
  return {
    id: row.id,
    name: row.name,
    address: row.address,
    city: row.city,
    phone: row.phone,
    email: row.email,
    timezone: row.timezone,
    slotStepMin: row.slot_step_min,
    isActive: row.is_active,
    sortOrder: row.sort_order,
    hours: hours.rows,
  };
}

async function replaceHours(client: PoolClient, locationId: string, hours: LocationHour[]) {
  await client.query(`DELETE FROM location_hours WHERE location_id = $1`, [locationId]);
  for (const h of hours) {
    await client.query(
      `INSERT INTO location_hours (location_id, weekday, opens_at, closes_at) VALUES ($1, $2, $3::time, $4::time)`,
      [locationId, h.weekday, h.opens, h.closes],
    );
  }
}

async function copyOffersFromFirst(client: PoolClient, organizationId: string, newLocationId: string): Promise<number> {
  const first = await client.query<{ id: string }>(
    `SELECT id FROM locations
      WHERE organization_id = $1 AND is_active AND id <> $2
      ORDER BY sort_order, name, id LIMIT 1`,
    [organizationId, newLocationId],
  );
  if (!first.rows[0]) return 0;
  const copied = await client.query(
    `INSERT INTO location_services (location_id, service_id, price, duration_min, buffer_min, currency, is_active)
     SELECT $1, service_id, price, duration_min, buffer_min, currency, is_active
       FROM location_services WHERE location_id = $2
     ON CONFLICT DO NOTHING`,
    [newLocationId, first.rows[0].id],
  );
  return copied.rowCount ?? 0;
}

export async function createLocation(
  client: PoolClient,
  ctx: AdminContext,
  input: {
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
    slotStepMin: number;
    sortOrder: number;
    hours: LocationHour[];
  },
): Promise<{ id: string; copiedOffers: number }> {
  requireManage(ctx);
  const ins = await client.query<{ id: string }>(
    `INSERT INTO locations (organization_id, name, address, city, phone, email, timezone, slot_step_min, sort_order)
     VALUES ($1, $2, $3, $4, $5, $6, 'Europe/Belgrade', $7, $8) RETURNING id`,
    [
      ctx.organizationId,
      input.name,
      input.address,
      input.city,
      input.phone,
      input.email,
      input.slotStepMin,
      input.sortOrder,
    ],
  );
  const id = ins.rows[0].id;
  await replaceHours(client, id, input.hours);
  const copiedOffers = await copyOffersFromFirst(client, ctx.organizationId, id);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'locations.create',
    objectType: 'location',
    objectId: id,
    newValue: { name: input.name, city: input.city, copiedOffers },
  });
  return { id, copiedOffers };
}

export async function updateLocation(
  client: PoolClient,
  ctx: AdminContext,
  input: {
    locationId: string;
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
    slotStepMin: number;
    sortOrder: number;
    hours: LocationHour[];
  },
): Promise<void> {
  requireManage(ctx);
  const prev = await client.query<{ name: string }>(
    `SELECT name FROM locations WHERE id = $1 AND organization_id = $2`,
    [input.locationId, ctx.organizationId],
  );
  if (!prev.rows[0]) throw new AdminError('Objekat ne postoji.');

  await client.query(
    `UPDATE locations
        SET name = $2, address = $3, city = $4, phone = $5, email = $6,
            slot_step_min = $7, sort_order = $8
      WHERE id = $1 AND organization_id = $9`,
    [
      input.locationId,
      input.name,
      input.address,
      input.city,
      input.phone,
      input.email,
      input.slotStepMin,
      input.sortOrder,
      ctx.organizationId,
    ],
  );
  await replaceHours(client, input.locationId, input.hours);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'locations.update',
    objectType: 'location',
    objectId: input.locationId,
    oldValue: prev.rows[0],
    newValue: { name: input.name, city: input.city },
  });
}

/** Predstojeci termini na objektu i radnici koji bi bez njega ostali bez aktivnog objekta. */
export async function loadLocationUsage(
  client: PoolClient,
  ctx: AdminContext,
  locationId: string,
): Promise<{ upcoming: number; staffWithoutOther: string[] }> {
  requireManage(ctx);
  const upcoming = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM appointments
      WHERE location_id = $1 AND organization_id = $2 AND status IN ('pending', 'confirmed') AND ends_at > now()`,
    [locationId, ctx.organizationId],
  );
  const staff = await client.query<{ name: string }>(
    `SELECT s.display_name AS name
       FROM staff s JOIN staff_locations sl ON sl.staff_id = s.id
      WHERE sl.location_id = $1 AND s.organization_id = $2 AND s.is_active
        AND NOT EXISTS (SELECT 1 FROM staff_locations o JOIN locations l ON l.id = o.location_id
                         WHERE o.staff_id = s.id AND l.is_active AND l.id <> $1)
      ORDER BY s.sort_order, s.display_name`,
    [locationId, ctx.organizationId],
  );
  return { upcoming: upcoming.rows[0].n, staffWithoutOther: staff.rows.map((r) => r.name) };
}

/**
 * Arhiviranje umesto brisanja: objekat se sklanja sa sajta i iz panela, a termini, cene i smene ostaju.
 * Sa predstojecim terminima se odbija: panel arhiviran objekat ne prikazuje, pa bi ostali nevidljivi.
 */
export async function archiveLocation(
  client: PoolClient,
  ctx: AdminContext,
  locationId: string,
): Promise<{ staffWithoutOther: string[] }> {
  requireManage(ctx);
  // Zakljucava sve objekte salona: dva istovremena arhiviranja ne smeju da ugase i poslednji
  const all = await client.query<{ id: string; name: string; is_active: boolean }>(
    `SELECT id, name, is_active FROM locations WHERE organization_id = $1 ORDER BY id FOR UPDATE`,
    [ctx.organizationId],
  );
  const row = all.rows.find((r) => r.id === locationId);
  if (!row) throw new AdminError('Objekat ne postoji.');
  if (!row.is_active) return { staffWithoutOther: [] };
  if (!all.rows.some((r) => r.is_active && r.id !== locationId)) {
    throw new AdminError('Mora ostati bar jedan aktivan objekat.');
  }
  const usage = await loadLocationUsage(client, ctx, locationId);
  if (usage.upcoming > 0) {
    throw new AdminError(
      `Na ovom objektu ima zakazanih termina: ${usage.upcoming}. Salon prvo treba da pozove klijente i otkaže termine u panelu.`,
    );
  }
  await client.query(`UPDATE locations SET is_active = false WHERE id = $1`, [locationId]);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'locations.archive',
    objectType: 'location',
    objectId: locationId,
    oldValue: { name: row.name },
  });
  return { staffWithoutOther: usage.staffWithoutOther };
}

export async function restoreLocation(client: PoolClient, ctx: AdminContext, locationId: string): Promise<void> {
  requireManage(ctx);
  const res = await client.query<{ name: string }>(
    `UPDATE locations SET is_active = true WHERE id = $1 AND organization_id = $2 AND NOT is_active RETURNING name`,
    [locationId, ctx.organizationId],
  );
  if (!res.rows[0]) throw new AdminError('Objekat nije u arhivi.');
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'locations.restore',
    objectType: 'location',
    objectId: locationId,
    newValue: { name: res.rows[0].name },
  });
}
