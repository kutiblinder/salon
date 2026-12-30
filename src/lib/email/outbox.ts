import type { ClientBase, Pool } from 'pg';
import { manageToken } from '../appointments/token';
import { sendEmail, type SendEmail } from './send';

type Queryable = ClientBase | Pool;

export const LINK = '{{link}}';
export const MAX_ATTEMPTS = 5;
/** Poruke sadrže lične podatke, pa se posle ovoga brišu. */
export const RETENTION_DAYS = 90;
const BATCH = 20;

export interface NewEmail {
  organizationId: string;
  appointmentId?: string | null;
  kind: string;
  to: string;
  replyTo?: string | null;
  subject: string;
  /** Tekst; mesto linka je {{link}} */
  body: string;
  linkBase?: string | null;
  /** Samo za auth poruke; token termina se izvodi iz appointmentId */
  linkToken?: string | null;
  dedupeKey?: string | null;
  expiresAt?: Date | null;
}

/** Upisuje poruku u red. Pozivati istim klijentom (transakcijom) kao i promenu na koju se odnosi. */
export async function enqueueEmail(client: Queryable, email: NewEmail): Promise<boolean> {
  const res = await client.query(
    `INSERT INTO email_outbox (organization_id, appointment_id, kind, to_email, reply_to, subject, body,
                               link_base, link_token, dedupe_key, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (dedupe_key) DO NOTHING`,
    [
      email.organizationId, email.appointmentId ?? null, email.kind, email.to, email.replyTo ?? null,
      email.subject, email.body, email.linkBase ?? null, email.linkToken ?? null,
      email.dedupeKey ?? null, email.expiresAt ?? null,
    ],
  );
  return (res.rowCount ?? 0) > 0;
}

export function emailLink(row: { linkBase: string | null; linkToken: string | null; appointmentId: string | null }) {
  if (!row.linkBase) return null;
  const token = row.linkToken ?? (row.appointmentId ? manageToken(row.appointmentId) : null);
  return token ? row.linkBase + token : null;
}

/** Adresa sajta salona za linkove u porukama (posao nema zahtev iz kog bi procitao Host). */
export async function siteOrigin(client: Queryable, organizationId: string): Promise<string> {
  const res = await client.query<{ slug: string; domain: string | null }>(
    `SELECT o.slug,
            (SELECT d.domain FROM organization_domains d
              WHERE d.organization_id = o.id AND d.verified_at IS NOT NULL
              ORDER BY d.created_at, d.domain LIMIT 1) AS domain
       FROM organizations o WHERE o.id = $1`,
    [organizationId],
  );
  const row = res.rows[0];
  if (!row) throw new Error(`Organization ${organizationId} not found`);
  const base = process.env.BASE_DOMAIN ?? 'localhost';
  if (process.env.NODE_ENV === 'production') return `https://${row.domain ?? `${row.slug}.${base}`}`;
  // Lokalno: poddomen radi i bez hosts fajla
  return `http://${row.slug}.${base}:${process.env.PORT ?? '3000'}`;
}

interface ClaimedRow {
  id: string;
  appointmentId: string | null;
  to: string;
  replyTo: string | null;
  subject: string;
  body: string;
  linkBase: string | null;
  linkToken: string | null;
  attempts: number;
}

export interface DeliveryResult {
  sent: number;
  skipped: number;
  failed: number;
}

/**
 * Šalje poruke koje su na redu. organizationId null = svi saloni (pozadinski posao).
 * SKIP LOCKED: dva posla u isto vreme ne uzimaju istu poruku. Red koji je ostao 'sending'
 * (proces prekinut) ponovo se uzima posle 10 minuta.
 */
export async function deliverDueEmails(
  db: Pool,
  organizationId: string | null,
  send: SendEmail = sendEmail,
): Promise<DeliveryResult> {
  const result: DeliveryResult = { sent: 0, skipped: 0, failed: 0 };
  await db.query(
    `UPDATE email_outbox SET status = 'cancelled', link_token = NULL
      WHERE status = 'queued' AND expires_at <= now()
        AND ($1::bigint IS NULL OR organization_id = $1::bigint)`,
    [organizationId],
  );
  for (;;) {
    const claimed = await db.query<ClaimedRow>(
      `UPDATE email_outbox SET status = 'sending', claimed_at = now(), attempts = attempts + 1
        WHERE id IN (
          SELECT id FROM email_outbox
           WHERE ((status = 'queued' AND send_after <= now())
               OR (status = 'sending' AND claimed_at < now() - interval '10 minutes'))
             AND ($1::bigint IS NULL OR organization_id = $1::bigint)
           ORDER BY send_after, id
           LIMIT ${BATCH}
           FOR UPDATE SKIP LOCKED)
      RETURNING id, appointment_id AS "appointmentId", to_email::text AS "to", reply_to::text AS "replyTo",
                subject, body, link_base AS "linkBase", link_token AS "linkToken", attempts`,
      [organizationId],
    );
    for (const row of claimed.rows) {
      try {
        const outcome = await send({
          id: row.id,
          to: row.to,
          replyTo: row.replyTo,
          subject: row.subject,
          text: row.body.replaceAll(LINK, () => emailLink(row) ?? ''),
        });
        // Lokalno token ostaje da bi link radio na strani "Poruke"
        const keepToken = outcome === 'skipped' && process.env.NODE_ENV !== 'production';
        await db.query(
          `UPDATE email_outbox
              SET status = $2, last_error = NULL, sent_at = CASE WHEN $2 = 'sent' THEN now() END,
                  link_token = CASE WHEN $3 THEN link_token END
            WHERE id = $1`,
          [row.id, outcome, keepToken],
        );
        result[outcome]++;
      } catch (error) {
        const giveUp = row.attempts >= MAX_ATTEMPTS;
        await db.query(
          `UPDATE email_outbox
              SET status = $2, last_error = $3, send_after = now() + make_interval(mins => $4)
            WHERE id = $1`,
          [row.id, giveUp ? 'failed' : 'queued', String(error).slice(0, 500), 2 ** row.attempts],
        );
        result.failed++;
      }
    }
    if (claimed.rows.length < BATCH) return result;
  }
}

export async function purgeOldEmails(db: Queryable): Promise<number> {
  const res = await db.query(
    `DELETE FROM email_outbox WHERE created_at < now() - make_interval(days => $1) AND status NOT IN ('queued', 'sending')`,
    [RETENTION_DAYS],
  );
  return res.rowCount ?? 0;
}
