import { randomBytes } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import type { PoolClient } from 'pg';
import { writeAudit } from '../audit';
import { localDateOf } from '../availability/time';
import { formatTime } from './format';
import { dropUserSessions, resetUnverifiedAccount } from '../staff-account';
import { PanelError } from './core';
import { isUuid } from './schedule';
import type { Permission } from '../auth/permissions';
import type {
  CreateLoginResult,
  OrgService,
  StaffDetail,
  StaffListItem,
  StaffServiceAssignment,
  UpcomingAppointment,
} from './staff-types';

export type { CreateLoginResult, OrgService, StaffDetail, StaffListItem, StaffServiceAssignment } from './staff-types';

/** Panel i admin dele iste upise; dozvole proverava pozivalac kroz require / locationsFor. */
export interface StaffAccess {
  organizationId: string;
  actor: { userId: string };
  locations: { id: string }[];
  require(permission: Permission, resource?: { locationId?: string; staffId?: string }): void;
  locationsFor(permission: Permission): { id: string }[];
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UNIQUE_VIOLATION = '23505';

export function parseStaffName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().replace(/\s+/g, ' ');
  return name.length > 0 && name.length <= 80 ? name : null;
}

export function parseOptionalText(raw: unknown, maxLength: number): string | null | undefined {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return undefined;
  const text = raw.trim().replace(/\s+/g, ' ');
  if (text.length === 0) return null;
  if (text.length > maxLength) return undefined;
  return text;
}

export function parseEmail(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  return EMAIL.test(email) && email.length <= 254 ? email : null;
}

/** Prazno = koristi trajanje sa lokacije; neispravno = undefined. */
export function parseDurationOverride(raw: unknown): number | null | undefined {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' && typeof raw !== 'number') return undefined;
  const n = typeof raw === 'number' ? raw : Number(raw.trim());
  if (!Number.isInteger(n) || n <= 0 || n > 24 * 60) return undefined;
  return n;
}

export function parseIdList(values: unknown[]): string[] | null {
  const ids: string[] = [];
  for (const value of values) {
    if (value === '' || value === undefined || value === null) continue;
    if (!isUuid(value)) return null;
    ids.push(value.toLowerCase());
  }
  return [...new Set(ids)];
}

export function parseSortOrder(raw: unknown): number | null {
  if (raw === undefined || raw === null || raw === '') return 0;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isInteger(n) || n < 0 || n > 10_000) return null;
  return n;
}

export type ParsedStaffProfile =
  | { error: string }
  | {
      name: string;
      title: string | null;
      bio: string | null;
      sortOrder: number;
      locationIds: string[];
      services: StaffServiceAssignment[];
    };

export function parseStaffProfileForm(formData: FormData): ParsedStaffProfile {
  const name = parseStaffName(formData.get('name'));
  const title = parseOptionalText(formData.get('title'), 80);
  const bio = parseOptionalText(formData.get('bio'), 500);
  const sortOrder = parseSortOrder(formData.get('sortOrder'));
  const locationIds = parseIdList(formData.getAll('locationId'));
  const serviceIds = parseIdList(formData.getAll('serviceId'));
  if (!name) return { error: 'Unesite ime (do 80 karaktera).' };
  if (title === undefined) return { error: 'Titula je predugačka.' };
  if (bio === undefined) return { error: 'Opis je predugačak.' };
  if (sortOrder === null) return { error: 'Redosled mora biti nula ili pozitivan broj.' };
  if (!locationIds) return { error: 'Neispravan objekat.' };
  if (locationIds.length === 0) return { error: 'Izaberite bar jedan objekat.' };
  if (!serviceIds) return { error: 'Neispravna usluga.' };
  const services: StaffServiceAssignment[] = [];
  for (const serviceId of serviceIds) {
    const duration = parseDurationOverride(formData.get(`duration_${serviceId}`));
    if (duration === undefined) return { error: 'Trajanje usluge mora biti ceo broj minuta, ili prazno.' };
    services.push({ serviceId, durationOverrideMin: duration });
  }
  return { name, title, bio, sortOrder, locationIds, services };
}

function requireManage(ctx: StaffAccess, locationIds: string[] = []) {
  if (locationIds.length === 0) {
    if (ctx.locationsFor('staff.manage').length === 0) {
      throw new PanelError('Nemate dozvolu za ovu radnju.');
    }
    return;
  }
  for (const locationId of locationIds) {
    ctx.require('staff.manage', { locationId });
  }
}

function assertOrgLocations(ctx: StaffAccess, locationIds: string[]) {
  const allowed = new Set(ctx.locations.map((l) => l.id));
  if (locationIds.some((id) => !allowed.has(id))) throw new PanelError('Lokacija ne postoji.');
}

async function loadOwnedStaff(client: PoolClient, organizationId: string, staffId: string) {
  const res = await client.query<{ id: string }>(
    `SELECT id FROM staff WHERE id = $1 AND organization_id = $2`,
    [staffId, organizationId],
  );
  if (!res.rows[0]) throw new PanelError('Zaposleni ne postoji.');
}

export async function loadOrgServices(client: PoolClient, organizationId: string): Promise<OrgService[]> {
  const res = await client.query<OrgService>(
    `SELECT id, name FROM services WHERE organization_id = $1 AND is_active ORDER BY sort_order, name`,
    [organizationId],
  );
  return res.rows;
}

export async function listStaff(client: PoolClient, ctx: StaffAccess): Promise<StaffListItem[]> {
  requireManage(ctx);
  const res = await client.query<{
    id: string;
    name: string;
    title: string | null;
    is_active: boolean;
    location_names: string[] | null;
    email: string | null;
    upcoming: number;
    has_active_location: boolean;
  }>(
    `SELECT s.id, s.display_name AS name, s.title, s.is_active,
            array_remove(array_agg(l.name ORDER BY l.sort_order, l.name), NULL) AS location_names,
            u.email::text AS email,
            (SELECT count(*)::int FROM appointments a
              WHERE a.staff_id = s.id AND a.status IN ('pending', 'confirmed') AND a.ends_at > now()) AS upcoming,
            coalesce(bool_or(l.is_active), false) AS has_active_location
       FROM staff s
       LEFT JOIN staff_locations sl ON sl.staff_id = s.id
       LEFT JOIN locations l ON l.id = sl.location_id AND l.organization_id = s.organization_id
       LEFT JOIN users u ON u.id = s.user_id AND u.organization_id = s.organization_id
      WHERE s.organization_id = $1
      GROUP BY s.id, u.email
      ORDER BY s.is_active DESC, s.sort_order, s.display_name`,
    [ctx.organizationId],
  );
  return res.rows.map((r) => ({
    id: r.id,
    name: r.name,
    title: r.title,
    isActive: r.is_active,
    locationNames: r.location_names ?? [],
    email: r.email,
    upcoming: r.upcoming,
    hasActiveLocation: r.has_active_location,
  }));
}

export async function getStaff(client: PoolClient, ctx: StaffAccess, staffId: string): Promise<StaffDetail | null> {
  requireManage(ctx);
  const res = await client.query<{
    id: string;
    name: string;
    title: string | null;
    bio: string | null;
    is_active: boolean;
    sort_order: number;
    email: string | null;
  }>(
    `SELECT s.id, s.display_name AS name, s.title, s.bio, s.is_active, s.sort_order, u.email::text AS email
       FROM staff s
       LEFT JOIN users u ON u.id = s.user_id AND u.organization_id = s.organization_id
      WHERE s.id = $1 AND s.organization_id = $2`,
    [staffId, ctx.organizationId],
  );
  const row = res.rows[0];
  if (!row) return null;
  const locations = await client.query<{ location_id: string }>(
    `SELECT location_id FROM staff_locations WHERE staff_id = $1`,
    [staffId],
  );
  const services = await client.query<StaffServiceAssignment>(
    `SELECT service_id AS "serviceId", duration_override_min AS "durationOverrideMin"
       FROM staff_services WHERE staff_id = $1`,
    [staffId],
  );
  return {
    id: row.id,
    name: row.name,
    title: row.title,
    bio: row.bio,
    isActive: row.is_active,
    sortOrder: row.sort_order,
    locationIds: locations.rows.map((r) => r.location_id),
    services: services.rows,
    email: row.email,
  };
}

/**
 * Skida samo objekte koje forma prikazuje (selectable). Arhivirani objekat nije u formi: veza i
 * smene na njemu ostaju, da bi se vratile zajedno sa objektom.
 */
async function replaceLocations(client: PoolClient, staffId: string, locationIds: string[], selectable: string[]) {
  const removed = selectable.filter((id) => !locationIds.includes(id));
  await client.query(`DELETE FROM staff_locations WHERE staff_id = $1 AND location_id = ANY($2::bigint[])`, [staffId, removed]);
  await client.query(
    `DELETE FROM weekly_schedule WHERE staff_id = $1 AND location_id = ANY($2::bigint[])`,
    [staffId, removed],
  );
  await client.query(
    `DELETE FROM schedule_exceptions
      WHERE staff_id = $1 AND location_id = ANY($2::bigint[])`,
    [staffId, removed],
  );
  for (const locationId of locationIds) {
    await client.query(
      `INSERT INTO staff_locations (staff_id, location_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
      [staffId, locationId],
    );
  }
}

/** Forma prikazuje samo aktivne usluge: veza sa isključenom uslugom ostaje, da radi kad se usluga ponovo uključi. */
async function replaceServices(client: PoolClient, staffId: string, services: StaffServiceAssignment[]) {
  const ids = services.map((s) => s.serviceId);
  await client.query(
    `DELETE FROM staff_services ss
      USING services s
      WHERE s.id = ss.service_id AND s.is_active AND ss.staff_id = $1
        AND NOT (ss.service_id = ANY($2::bigint[]))`,
    [staffId, ids],
  );
  for (const service of services) {
    await client.query(
      `INSERT INTO staff_services (staff_id, service_id, duration_override_min)
       VALUES ($1, $2, $3)
       ON CONFLICT (staff_id, service_id) DO UPDATE SET duration_override_min = EXCLUDED.duration_override_min`,
      [staffId, service.serviceId, service.durationOverrideMin],
    );
  }
}

async function assertOrgServices(client: PoolClient, organizationId: string, serviceIds: string[]) {
  if (serviceIds.length === 0) return;
  const res = await client.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM services WHERE organization_id = $1 AND id = ANY($2::bigint[])`,
    [organizationId, serviceIds],
  );
  if (res.rows[0].n !== serviceIds.length) throw new PanelError('Usluga ne postoji.');
}

export async function createStaff(
  client: PoolClient,
  ctx: StaffAccess,
  input: {
    name: string;
    title: string | null;
    bio: string | null;
    sortOrder: number;
    locationIds: string[];
    services: StaffServiceAssignment[];
  },
): Promise<{ id: string }> {
  if (input.locationIds.length === 0) throw new PanelError('Izaberite bar jedan objekat.');
  requireManage(ctx, input.locationIds);
  assertOrgLocations(ctx, input.locationIds);
  await assertOrgServices(client, ctx.organizationId, input.services.map((s) => s.serviceId));

  const ins = await client.query<{ id: string }>(
    `INSERT INTO staff (organization_id, display_name, title, bio, sort_order)
     VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [ctx.organizationId, input.name, input.title, input.bio, input.sortOrder],
  );
  const id = ins.rows[0].id;
  await replaceLocations(client, id, input.locationIds, []);
  await replaceServices(client, id, input.services);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'staff.create',
    objectType: 'staff',
    objectId: id,
    newValue: { name: input.name, locationIds: input.locationIds, serviceIds: input.services.map((s) => s.serviceId) },
  });
  return { id };
}

export async function updateStaff(
  client: PoolClient,
  ctx: StaffAccess,
  input: {
    staffId: string;
    name: string;
    title: string | null;
    bio: string | null;
    sortOrder: number;
    locationIds: string[];
    services: StaffServiceAssignment[];
  },
): Promise<void> {
  if (input.locationIds.length === 0) throw new PanelError('Izaberite bar jedan objekat.');
  await loadOwnedStaff(client, ctx.organizationId, input.staffId);
  requireManage(ctx, input.locationIds);
  assertOrgLocations(ctx, input.locationIds);
  await assertOrgServices(client, ctx.organizationId, input.services.map((s) => s.serviceId));

  const prev = await client.query<{ display_name: string; user_id: string | null }>(
    `SELECT display_name, user_id FROM staff WHERE id = $1`,
    [input.staffId],
  );
  await client.query(
    `UPDATE staff SET display_name = $2, title = $3, bio = $4, sort_order = $5 WHERE id = $1`,
    [input.staffId, input.name, input.title, input.bio, input.sortOrder],
  );
  if (prev.rows[0]?.user_id) {
    await client.query(`UPDATE users SET full_name = $2 WHERE id = $1 AND organization_id = $3`, [
      prev.rows[0].user_id,
      input.name,
      ctx.organizationId,
    ]);
  }
  await replaceLocations(client, input.staffId, input.locationIds, ctx.locations.map((l) => l.id));
  await replaceServices(client, input.staffId, input.services);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'staff.update',
    objectType: 'staff',
    objectId: input.staffId,
    oldValue: prev.rows[0],
    newValue: {
      name: input.name,
      locationIds: input.locationIds,
      serviceIds: input.services.map((s) => s.serviceId),
    },
  });
}

/**
 * Pravi nalog za prijavu ili vezuje postojeci nalog istog salona (npr. klijenta).
 * Lozinka se vraca kad je nalog nov ili je zamenjena (resetUnverifiedAccount); nikad ne ide u audit log.
 */
export async function createStaffLogin(
  client: PoolClient,
  ctx: StaffAccess,
  input: { staffId: string; email: string; password: string | null },
): Promise<CreateLoginResult> {
  const staff = await client.query<{ user_id: string | null; display_name: string; location_id: string | null }>(
    `SELECT s.user_id, s.display_name, (SELECT sl.location_id FROM staff_locations sl WHERE sl.staff_id = s.id LIMIT 1) AS location_id
       FROM staff s WHERE s.id = $1 AND s.organization_id = $2`,
    [input.staffId, ctx.organizationId],
  );
  const row = staff.rows[0];
  if (!row) throw new PanelError('Zaposleni ne postoji.');
  if (row.user_id) throw new PanelError('Ovaj zaposleni već ima nalog.');
  requireManage(ctx, row.location_id ? [row.location_id] : []);

  const existing = await client.query<{ id: string }>(
    `SELECT id FROM users WHERE email = $1 AND organization_id = $2`,
    [input.email, ctx.organizationId],
  );
  let userId = existing.rows[0]?.id ?? null;
  let generated: string | null = null;
  const isNew = userId === null;
  const password = input.password && input.password.length >= 8 ? input.password : null;

  if (userId) {
    const taken = await client.query<{ is_active: boolean; display_name: string }>(
      `SELECT is_active, display_name FROM staff WHERE user_id = $1`,
      [userId],
    );
    if (taken.rows[0]) {
      throw new PanelError(
        taken.rows[0].is_active
          ? 'Taj nalog je već vezan za drugog zaposlenog.'
          : `Taj nalog je već vezan za zaposlenog u arhivi (${taken.rows[0].display_name}). Vratite ga iz arhive.`,
      );
    }
    generated = await resetUnverifiedAccount(client, ctx.organizationId, userId, password);
  } else {
    generated = password ?? randomBytes(12).toString('base64url');
    try {
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO users (organization_id, email, full_name, email_verified) VALUES ($1, $2, $3, true) RETURNING id`,
        [ctx.organizationId, input.email, row.display_name],
      );
      userId = inserted.rows[0].id;
      await client.query(
        `INSERT INTO accounts (account_id, provider_id, user_id, organization_id, password)
         VALUES ($1::text, 'credential', $1::bigint, $2, $3)`,
        [userId, ctx.organizationId, await hashPassword(generated)],
      );
    } catch (error) {
      if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
        throw new PanelError('Taj email već postoji u ovom salonu.');
      }
      throw error;
    }
  }

  await client.query(
    `INSERT INTO memberships (user_id, role, scope, organization_id)
     VALUES ($1, 'staff', 'organization', $2) ON CONFLICT DO NOTHING`,
    [userId, ctx.organizationId],
  );
  try {
    await client.query(`UPDATE staff SET user_id = $1 WHERE id = $2 AND organization_id = $3`, [
      userId,
      input.staffId,
      ctx.organizationId,
    ]);
  } catch (error) {
    if ((error as { code?: string }).code === UNIQUE_VIOLATION) {
      throw new PanelError('Taj nalog je već vezan za drugog zaposlenog.');
    }
    throw error;
  }

  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'staff.login.create',
    objectType: 'staff',
    objectId: input.staffId,
    newValue: { email: input.email, linkedExisting: !isNew, passwordReset: !isNew && generated !== null },
  });
  return generated ? { kind: isNew ? 'created' : 'reset', email: input.email, password: generated } : { kind: 'linked', email: input.email };
}

/** Predstojeci aktivni termini radnika, najblizi prvi. */
export async function loadUpcomingForStaff(client: PoolClient, organizationId: string, staffId: string): Promise<UpcomingAppointment[]> {
  const res = await client.query<{
    id: string;
    starts_at: Date;
    timezone: string;
    client_name: string;
    service: string;
    location_id: string;
    location_name: string;
    location_active: boolean;
  }>(
    `SELECT a.id, a.starts_at, l.timezone, coalesce(a.guest_name, u.full_name) AS client_name,
            a.service_name_snapshot AS service, l.id AS location_id, l.name AS location_name, l.is_active AS location_active
       FROM appointments a
       JOIN locations l ON l.id = a.location_id
       LEFT JOIN users u ON u.id = a.client_user_id
      WHERE a.staff_id = $1 AND a.organization_id = $2 AND a.status IN ('pending', 'confirmed') AND a.ends_at > now()
      ORDER BY a.starts_at`,
    [staffId, organizationId],
  );
  return res.rows.map((r) => ({
    id: r.id,
    date: localDateOf(r.starts_at.getTime(), r.timezone),
    time: formatTime(r.starts_at, r.timezone),
    clientName: r.client_name,
    serviceName: r.service,
    locationId: r.location_id,
    locationName: r.location_name,
    locationActive: r.location_active,
  }));
}

async function requireManageStaff(client: PoolClient, ctx: StaffAccess, staffId: string) {
  // FOR UPDATE: termin koji se upravo zakazuje kod ovog radnika mora prvo da se zavrsi
  const res = await client.query<{ display_name: string; user_id: string | null; is_active: boolean }>(
    `SELECT display_name, user_id, is_active FROM staff WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
    [staffId, ctx.organizationId],
  );
  if (!res.rows[0]) throw new PanelError('Zaposleni ne postoji.');
  const loc = await client.query<{ location_id: string }>(`SELECT location_id FROM staff_locations WHERE staff_id = $1`, [staffId]);
  requireManage(ctx, loc.rows.map((r) => r.location_id));
  return res.rows[0];
}

export type ArchiveStaffResult = { archived: true } | { archived: false; upcoming: UpcomingAppointment[] };

/**
 * Arhiviranje umesto brisanja: radnik se ne vidi na sajtu, ne prima termine i ne moze da se prijavi,
 * a termini, raspored i nalog ostaju. Ako ima predstojece termine, korisnik mora da potvrdi bas njih
 * (acknowledged); prijava tako moze odmah da se ugasi i kad klijenti jos nisu pozvani.
 */
export async function archiveStaff(
  client: PoolClient,
  ctx: StaffAccess,
  staffId: string,
  acknowledged: string[],
): Promise<ArchiveStaffResult> {
  const staff = await requireManageStaff(client, ctx, staffId);
  if (!staff.is_active) return { archived: true };
  const upcoming = await loadUpcomingForStaff(client, ctx.organizationId, staffId);
  if (upcoming.some((a) => !acknowledged.includes(a.id))) return { archived: false, upcoming };

  await client.query(`UPDATE staff SET is_active = false WHERE id = $1`, [staffId]);
  if (staff.user_id) await dropUserSessions(client, staff.user_id);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'staff.archive',
    objectType: 'staff',
    objectId: staffId,
    oldValue: { name: staff.display_name },
    newValue: { upcomingAppointments: upcoming.length },
  });
  return { archived: true };
}

/** Vraca radnika sa ranijim objektima, uslugama, smenama i nalogom. */
export async function restoreStaff(client: PoolClient, ctx: StaffAccess, staffId: string): Promise<void> {
  const staff = await requireManageStaff(client, ctx, staffId);
  if (staff.is_active) return;
  await client.query(`UPDATE staff SET is_active = true WHERE id = $1`, [staffId]);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'staff.restore',
    objectType: 'staff',
    objectId: staffId,
    newValue: { name: staff.display_name },
  });
}
