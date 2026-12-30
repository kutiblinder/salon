import type { PoolClient } from 'pg';
import { writeAudit } from '../audit';
import type { AppointmentStatus } from '../appointments/status';
import { PanelError, type PanelContext } from './core';

export const CLIENTS_PAGE_SIZE = 50;
export const NOTE_MAX = 1000;

export interface ClientListItem {
  /** Poslednji termin klijenta: preko njega se otvara karton (telefon ne ide u adresu stranice) */
  appointmentId: string;
  name: string;
  phone: string;
  visits: number;
  lastAt: string;
}

export interface ClientCard {
  name: string;
  phone: string;
  email: string | null;
  hasAccount: boolean;
  completed: number;
  noShow: number;
  cancelledByClient: number;
  appointments: {
    id: string;
    startsAt: Date;
    timezone: string;
    status: AppointmentStatus;
    serviceName: string;
    staffName: string;
    locationId: string;
    locationName: string;
    price: string;
    clientName: string;
    clientNote: string | null;
  }[];
  /** Isti nalog zakazivao i sa drugim brojem: to je poseban karton */
  otherPhones: { phone: string; appointmentId: string }[];
  notes: { id: string; body: string; authorName: string | null; createdAt: Date; canDelete: boolean }[];
}

/** Parovi (lokacija, radnik) cije klijente nalog sme da vidi; zaposleni samo svoje. */
async function visiblePairs(client: PoolClient, ctx: PanelContext): Promise<[string[], string[]]> {
  const res = await client.query<{ location_id: string; staff_id: string }>(
    `SELECT DISTINCT location_id, staff_id FROM appointments WHERE organization_id = $1`,
    [ctx.organizationId],
  );
  const ok = res.rows.filter((r) => ctx.can('clients.view', { locationId: r.location_id, staffId: r.staff_id }));
  return [ok.map((r) => r.location_id), ok.map((r) => r.staff_id)];
}

/** "Petrović" i "petrovic" su isto; koristi se i u SQL-u (translate) i za unos. */
const FROM_CHARS = 'čćžšđ';
const TO_CHARS = 'cczsd';
function plain(text: string): string {
  return [...text.toLowerCase()].map((c) => (FROM_CHARS.includes(c) ? TO_CHARS[FROM_CHARS.indexOf(c)] : c)).join('');
}

export async function searchClients(client: PoolClient, ctx: PanelContext, query: string): Promise<ClientListItem[]> {
  const [locationIds, staffIds] = await visiblePairs(client, ctx);
  if (locationIds.length === 0) return [];
  const name = plain(query.trim());
  // "064 123" -> "64123", jer je u bazi +38164123...
  const digits = /^[\d\s+/().-]+$/.test(name) ? name.replace(/\D/g, '').replace(/^(00381|381|0)/, '') : '';
  const res = await client.query<ClientListItem & { lastAt: Date }>(
    `SELECT * FROM (
       SELECT DISTINCT ON (phone) id AS "appointmentId", name, phone, starts_at AS "lastAt",
              (count(*) FILTER (WHERE status = 'completed') OVER (PARTITION BY phone))::int AS visits,
              bool_or(position($4 IN translate(lower(name), '${FROM_CHARS}', '${TO_CHARS}')) > 0)
                OVER (PARTITION BY phone) AS name_match
         FROM (SELECT a.id, a.starts_at, a.status, coalesce(a.guest_name, u.full_name) AS name,
                      coalesce(a.guest_phone, u.phone) AS phone
                 FROM appointments a
                 JOIN unnest($2::bigint[], $3::bigint[]) AS p(l, s) ON p.l = a.location_id AND p.s = a.staff_id
                 LEFT JOIN users u ON u.id = a.client_user_id
                WHERE a.organization_id = $1) x
        WHERE phone IS NOT NULL
        ORDER BY phone, starts_at DESC) c
      WHERE $4 = '' OR name_match OR ($5 <> '' AND position($5 IN phone) > 0)
      ORDER BY "lastAt" DESC LIMIT ${CLIENTS_PAGE_SIZE}`,
    [ctx.organizationId, locationIds, staffIds, name, digits],
  );
  return res.rows.map((r) => ({
    appointmentId: r.appointmentId,
    name: r.name,
    phone: r.phone,
    visits: r.visits,
    lastAt: r.lastAt.toISOString(),
  }));
}

/** Telefon klijenta sa termina, uz proveru da nalog sme da vidi tog klijenta. */
async function requireClientPhone(client: PoolClient, ctx: PanelContext, appointmentId: string): Promise<string> {
  const res = await client.query<{ location_id: string; staff_id: string; phone: string | null }>(
    `SELECT a.location_id, a.staff_id, coalesce(a.guest_phone, u.phone) AS phone
       FROM appointments a LEFT JOIN users u ON u.id = a.client_user_id
      WHERE a.id = $1 AND a.organization_id = $2`,
    [appointmentId, ctx.organizationId],
  );
  const row = res.rows[0];
  if (!row?.phone) throw new PanelError('Klijent ne postoji.');
  ctx.require('clients.view', { locationId: row.location_id, staffId: row.staff_id });
  return row.phone;
}

export async function loadClientCard(client: PoolClient, ctx: PanelContext, appointmentId: string): Promise<ClientCard> {
  const phone = await requireClientPhone(client, ctx, appointmentId);
  const [locationIds, staffIds] = await visiblePairs(client, ctx);
  const res = await client.query<ClientCard['appointments'][number] & { email: string | null; hasAccount: boolean }>(
    `SELECT a.id, a.starts_at AS "startsAt", l.timezone, a.status, a.service_name_snapshot AS "serviceName",
            st.display_name AS "staffName", l.id AS "locationId", l.name AS "locationName",
            a.price_snapshot::text AS price, coalesce(a.guest_name, u.full_name) AS "clientName",
            a.client_note AS "clientNote", coalesce(u.email, a.guest_email)::text AS email, u.id IS NOT NULL AS "hasAccount"
       FROM appointments a
       JOIN unnest($2::bigint[], $3::bigint[]) AS p(l, s) ON p.l = a.location_id AND p.s = a.staff_id
       JOIN locations l ON l.id = a.location_id
       JOIN staff st ON st.id = a.staff_id
       LEFT JOIN users u ON u.id = a.client_user_id
      WHERE a.organization_id = $1 AND coalesce(a.guest_phone, u.phone) = $4
      ORDER BY a.starts_at DESC`,
    [ctx.organizationId, locationIds, staffIds, phone],
  );
  const notes = await client.query<{ id: string; body: string; author: string | null; author_id: string | null; created_at: Date }>(
    `SELECT n.id, n.body, u.full_name AS author, n.created_by_user_id AS author_id, n.created_at
       FROM client_notes n LEFT JOIN users u ON u.id = n.created_by_user_id
      WHERE n.organization_id = $1 AND n.client_phone = $2
      ORDER BY n.created_at DESC, n.id DESC`,
    [ctx.organizationId, phone],
  );
  const others = await client.query<{ phone: string; appointmentId: string }>(
    `SELECT DISTINCT ON (a.guest_phone) a.guest_phone AS phone, a.id AS "appointmentId"
       FROM appointments a
       JOIN unnest($2::bigint[], $3::bigint[]) AS p(l, s) ON p.l = a.location_id AND p.s = a.staff_id
      WHERE a.organization_id = $1 AND a.guest_phone <> $4
        AND a.client_user_id IN (SELECT x.client_user_id FROM appointments x WHERE x.id = ANY($5::bigint[]))
      ORDER BY a.guest_phone, a.starts_at DESC`,
    [ctx.organizationId, locationIds, staffIds, phone, res.rows.map((r) => r.id)],
  );
  const count = (status: AppointmentStatus) => res.rows.filter((r) => r.status === status).length;
  return {
    name: res.rows[0].clientName,
    phone,
    email: res.rows.find((r) => r.email)?.email ?? null,
    hasAccount: res.rows.some((r) => r.hasAccount),
    completed: count('completed'),
    noShow: count('no_show'),
    cancelledByClient: count('cancelled_by_client'),
    appointments: res.rows,
    otherPhones: others.rows,
    notes: notes.rows.map((n) => ({
      id: n.id,
      body: n.body,
      authorName: n.author,
      createdAt: n.created_at,
      canDelete: canDeleteNote(ctx, n.author_id),
    })),
  };
}

/** Svoju belesku brise autor; tudju nalog koji vidi sve klijente salona (vlasnik). */
function canDeleteNote(ctx: PanelContext, authorId: string | null): boolean {
  return authorId === ctx.actor.userId || ctx.can('clients.view', { locationId: null, staffId: null });
}

/** Tekst beleske ne ide u audit log: inace bi ostao i posle brisanja. */
export async function addClientNote(client: PoolClient, ctx: PanelContext, appointmentId: string, raw: unknown): Promise<void> {
  const body = typeof raw === 'string' ? raw.trim() : '';
  if (!body) throw new PanelError('Upišite belešku.');
  if (body.length > NOTE_MAX) throw new PanelError(`Beleška može imati najviše ${NOTE_MAX} znakova.`);
  const phone = await requireClientPhone(client, ctx, appointmentId);
  const res = await client.query<{ id: string }>(
    `INSERT INTO client_notes (organization_id, client_phone, body, created_by_user_id) VALUES ($1, $2, $3, $4) RETURNING id`,
    [ctx.organizationId, phone, body, ctx.actor.userId],
  );
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'client_note.create',
    objectType: 'client_note',
    objectId: res.rows[0].id,
  });
}

export async function deleteClientNote(client: PoolClient, ctx: PanelContext, noteId: string): Promise<void> {
  const res = await client.query<{ created_by_user_id: string | null }>(
    `SELECT created_by_user_id FROM client_notes WHERE id = $1 AND organization_id = $2 FOR UPDATE`,
    [noteId, ctx.organizationId],
  );
  if (!res.rows[0]) throw new PanelError('Beleška ne postoji.');
  if (!canDeleteNote(ctx, res.rows[0].created_by_user_id)) throw new PanelError('Nemate dozvolu za ovu radnju.');
  await client.query(`DELETE FROM client_notes WHERE id = $1`, [noteId]);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'client_note.delete',
    objectType: 'client_note',
    objectId: noteId,
  });
}
