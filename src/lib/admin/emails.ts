import type { PoolClient } from 'pg';
import { emailLink, LINK } from '../email/outbox';
import type { AdminContext } from './core';

export const EMAILS_PAGE_SIZE = 100;

export const EMAIL_STATUS_LABELS: Record<string, string> = {
  queued: 'Čeka slanje',
  sending: 'Šalje se',
  sent: 'Poslato',
  skipped: 'Nije poslato (nema ključa)',
  failed: 'Neuspelo',
  cancelled: 'Otkazano',
};

export interface OutboxItem {
  id: string;
  to: string;
  subject: string;
  text: string;
  /** Samo u razvoju: na serveru bi admin preko linka mogao da promeni lozinku klijenta */
  link: string | null;
  status: string;
  lastError: string | null;
  createdAt: Date;
}

/** Poslednje poruke salona u koji je admin usao. */
export async function listSalonEmails(client: PoolClient, ctx: AdminContext): Promise<OutboxItem[]> {
  ctx.require('clients.view');
  const res = await client.query<{
    id: string;
    to: string;
    subject: string;
    body: string;
    status: string;
    lastError: string | null;
    createdAt: Date;
    linkBase: string | null;
    linkToken: string | null;
    appointmentId: string | null;
  }>(
    `SELECT id, to_email::text AS "to", subject, body, status, last_error AS "lastError", created_at AS "createdAt",
            link_base AS "linkBase", link_token AS "linkToken", appointment_id AS "appointmentId"
       FROM email_outbox WHERE organization_id = $1
      ORDER BY created_at DESC, id DESC LIMIT ${EMAILS_PAGE_SIZE}`,
    [ctx.organizationId],
  );
  const showLinks = process.env.NODE_ENV !== 'production';
  return res.rows.map((r) => ({
    id: r.id,
    to: r.to,
    subject: r.subject,
    text: r.body.replaceAll(LINK, '[link]'),
    link: showLinks ? emailLink(r) : null,
    status: r.status,
    lastError: r.lastError,
    createdAt: r.createdAt,
  }));
}
