import type { ClientBase } from 'pg';
import { hashManageToken, manageToken } from '../appointments/token';
import { formatLocalDateTime, formatPrice } from '../panel/format';
import { enqueueEmail, LINK, siteOrigin, type NewEmail } from './outbox';

export type AppointmentEvent =
  | 'created'
  | 'confirmed_by_client'
  | 'confirmed_by_salon'
  | 'cancelled_by_client'
  | 'cancelled_by_salon'
  | 'moved';

/** Podaci o premestanju: staro vreme i radnik, i ko je premestio (on ne dobija obavestenje). */
export interface MoveInfo {
  oldStaffId: string;
  oldStaffName: string;
  oldStartsAt: Date;
  actorUserId: string;
}

interface Row {
  id: string;
  organizationId: string;
  salonName: string;
  status: string;
  staffId: string;
  startsAt: Date;
  pendingExpiresAt: Date | null;
  wasConfirmed: boolean;
  timezone: string;
  serviceName: string;
  price: string;
  staffName: string;
  staffEmail: string | null;
  locationName: string;
  locationAddress: string | null;
  locationCity: string | null;
  locationPhone: string | null;
  locationEmail: string | null;
  clientName: string;
  clientPhone: string | null;
  clientEmail: string | null;
  enteredBySalon: boolean;
  tokenHash: string | null;
}

const SELECT = `
  SELECT a.id, a.organization_id AS "organizationId", o.name AS "salonName", a.status, a.staff_id AS "staffId",
         a.starts_at AS "startsAt", a.pending_expires_at AS "pendingExpiresAt",
         a.confirmed_at IS NOT NULL AS "wasConfirmed", l.timezone,
         a.service_name_snapshot AS "serviceName", a.price_snapshot::text AS price,
         st.display_name AS "staffName", su.email::text AS "staffEmail",
         l.name AS "locationName", l.address AS "locationAddress", l.city AS "locationCity",
         l.phone AS "locationPhone", l.email::text AS "locationEmail",
         coalesce(a.guest_name, u.full_name) AS "clientName", coalesce(a.guest_phone, u.phone) AS "clientPhone",
         coalesce(u.email, a.guest_email)::text AS "clientEmail",
         a.created_by_user_id IS NOT NULL AS "enteredBySalon", a.manage_token_hash AS "tokenHash"
    FROM appointments a
    JOIN organizations o ON o.id = a.organization_id
    JOIN locations l ON l.id = a.location_id
    JOIN staff st ON st.id = a.staff_id
    LEFT JOIN users su ON su.id = st.user_id AND st.is_active
    LEFT JOIN users u ON u.id = a.client_user_id`;

function details(a: Row): string {
  const place = [a.locationName, a.locationAddress, a.locationCity].filter(Boolean).join(', ');
  return [
    `Usluga: ${a.serviceName}`,
    `Kod: ${a.staffName}`,
    `Vreme: ${formatLocalDateTime(a.startsAt.toISOString(), a.timezone)}`,
    `Mesto: ${place}`,
    `Cena: ${formatPrice(a.price)}`,
  ].join('\n');
}

/** Ime i napomena gosta ne idu u poruku klijentu: formu popunjava bilo ko, za bilo čiji email. */
function clientEmail(a: Row, origin: string, kind: string, subject: string, lead: string, linkText: string | null) {
  // Termini od pre izvedenih tokena imaju drugi hash: za njih link ne bi radio
  const linkable = linkText !== null && a.tokenHash === hashManageToken(manageToken(a.id));
  const contact = a.locationPhone ? `Pitanja: ${a.locationPhone}` : null;
  return {
    organizationId: a.organizationId,
    appointmentId: a.id,
    kind,
    to: a.clientEmail as string,
    replyTo: a.locationEmail,
    subject: `${subject} – ${a.salonName}`,
    body: [lead, details(a), linkable ? `${linkText} ${LINK}` : null, contact, a.salonName].filter(Boolean).join('\n\n'),
    linkBase: linkable ? `${origin}/termin/` : null,
  } satisfies NewEmail;
}

const CANCEL_LINK = 'Pregled ili otkazivanje termina:';

/** Email objekta (ili vlasnici ako ga nema) i radnik kod kog je termin. */
async function salonRecipients(client: ClientBase, a: Row): Promise<string[]> {
  let base = a.locationEmail ? [a.locationEmail] : [];
  if (base.length === 0) {
    const owners = await client.query<{ email: string }>(
      `SELECT DISTINCT u.email::text AS email FROM users u JOIN memberships m ON m.user_id = u.id
        WHERE u.organization_id = $1 AND m.role = 'owner'`,
      [a.organizationId],
    );
    base = owners.rows.map((r) => r.email);
  }
  if (a.staffEmail) base.push(a.staffEmail);
  return [...new Set(base.map((e) => e.toLowerCase()))];
}

/** Poruke klijentu i salonu o promeni termina. Pozivati u istoj transakciji, posle promene. */
export async function queueAppointmentEmails(
  client: ClientBase,
  organizationId: string,
  appointmentId: string,
  event: AppointmentEvent,
  move?: MoveInfo,
): Promise<void> {
  const res = await client.query<Row>(`${SELECT} WHERE a.id = $1 AND a.organization_id = $2`, [
    appointmentId,
    organizationId,
  ]);
  const a = res.rows[0];
  if (!a) return;
  const cancelled = event === 'cancelled_by_client' || event === 'cancelled_by_salon';
  // Neposlate poruke sa starim vremenom vise ne vaze
  if (cancelled || event === 'moved') {
    await client.query(
      `UPDATE email_outbox SET status = 'cancelled'
        WHERE appointment_id = $1 AND status = 'queued' AND kind LIKE 'appointment.%'`,
      [a.id],
    );
  }
  if (a.startsAt.getTime() <= Date.now()) return;

  const emails: NewEmail[] = [];
  const origin = await siteOrigin(client, organizationId);
  if (a.clientEmail) {
    if (event === 'moved' && move) {
      const old = `${formatLocalDateTime(move.oldStartsAt.toISOString(), a.timezone)}, kod: ${move.oldStaffName}`;
      emails.push(clientEmail(a, origin, 'appointment.moved', 'Termin je promenjen',
        `Vaš termin je promenjen po dogovoru sa salonom.\n\nRanije: ${old}\n\nNovi termin:`, CANCEL_LINK));
    } else if (event === 'created' && a.status === 'pending') {
      emails.push({
        ...clientEmail(a, origin, 'appointment.confirm', 'Potvrdite termin',
          'Termin je rezervisan. Potvrdite ga u roku od sat vremena, inače se oslobađa.', 'Potvrda termina:'),
        expiresAt: a.pendingExpiresAt,
      });
    } else if (event === 'cancelled_by_salon') {
      emails.push(clientEmail(a, origin, 'appointment.cancelled', 'Termin je otkazan',
        'Nažalost, salon je otkazao vaš termin. Izvinite zbog neprijatnosti.', null));
    } else if (event === 'cancelled_by_client') {
      emails.push(clientEmail(a, origin, 'appointment.cancelled', 'Termin je otkazan', 'Vaš termin je otkazan.', null));
    } else {
      emails.push(clientEmail(a, origin, 'appointment.confirmed', 'Termin je zakazan', 'Vaš termin je potvrđen.', CANCEL_LINK));
    }
  }

  const isNew = a.status === 'confirmed' && !a.enteredBySalon && (event === 'created' || event === 'confirmed_by_client');
  // Za termin koji gost nije ni potvrdio salon nije dobio obavestenje, pa ne dobija ni otkaz
  if (isNew || (event === 'cancelled_by_client' && a.wasConfirmed)) {
    const title = isNew ? 'Nov termin' : 'Klijent je otkazao termin';
    const when = formatLocalDateTime(a.startsAt.toISOString(), a.timezone);
    for (const to of await salonRecipients(client, a)) {
      emails.push({
        organizationId: a.organizationId,
        appointmentId: a.id,
        kind: isNew ? 'salon.new' : 'salon.cancelled',
        to,
        subject: `${title}: ${when}`,
        body: [title + '.', `Klijent: ${a.clientName}\nTelefon: ${a.clientPhone ?? '-'}\n${details(a)}`].join('\n\n'),
      });
    }
  }
  if (event === 'moved' && move) {
    // Radnici kojih se tice promena, osim onog ko je premestio termin
    const workers = await client.query<{ email: string }>(
      `SELECT DISTINCT u.email::text AS email FROM staff s JOIN users u ON u.id = s.user_id
        WHERE s.id = ANY($1::bigint[]) AND s.is_active AND u.id <> $2`,
      [[move.oldStaffId, a.staffId], move.actorUserId],
    );
    const old = formatLocalDateTime(move.oldStartsAt.toISOString(), a.timezone);
    for (const { email: to } of workers.rows) {
      emails.push({
        organizationId: a.organizationId,
        appointmentId: a.id,
        kind: 'salon.moved',
        to,
        subject: `Termin je premešten: ${formatLocalDateTime(a.startsAt.toISOString(), a.timezone)}`,
        body: [
          'Termin je premešten.',
          `Ranije: ${old}, kod: ${move.oldStaffName}`,
          `Klijent: ${a.clientName}\nTelefon: ${a.clientPhone ?? '-'}\n${details(a)}`,
        ].join('\n\n'),
      });
    }
  }
  for (const email of emails) await enqueueEmail(client, email);
}

/**
 * Podsetnik dan ranije, jednom po terminu i vremenu (dedupe_key): premesten termin dobija nov. Termini zakazani manje od 36 h unapred ga
 * ne dobijaju: potvrda im je tek stigla. Obradjuje sve salone (vlasnik tabela, kao expire posao).
 */
export async function queueReminders(client: ClientBase, organizationId: string | null = null): Promise<number> {
  const due = await client.query<Row>(
    `${SELECT}
      WHERE a.status = 'confirmed' AND o.status = 'published'
        AND a.starts_at > now() + interval '1 hour' AND a.starts_at <= now() + interval '24 hours'
        AND a.created_at < a.starts_at - interval '36 hours'
        AND coalesce(u.email, a.guest_email) IS NOT NULL
        AND ($1::bigint IS NULL OR a.organization_id = $1::bigint)
        AND NOT EXISTS (SELECT 1 FROM email_outbox e WHERE e.dedupe_key = 'reminder:' || a.id || ':' || floor(extract(epoch FROM a.starts_at))::bigint)
      ORDER BY a.starts_at`,
    [organizationId],
  );
  let queued = 0;
  for (const a of due.rows) {
    const origin = await siteOrigin(client, a.organizationId);
    const added = await enqueueEmail(client, {
      ...clientEmail(a, origin, 'appointment.reminder', 'Podsetnik za termin',
        'Podsećamo vas na zakazan termin. Ako ne možete da dođete, otkažite ga da bi mesto dobio neko drugi.', CANCEL_LINK),
      dedupeKey: `reminder:${a.id}:${Math.floor(a.startsAt.getTime() / 1000)}`,
      expiresAt: a.startsAt,
    });
    if (added) queued++;
  }
  return queued;
}
