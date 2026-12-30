import { getPool } from '../db';
import { currentRealm } from '../auth/realm';
import { enqueueEmail, LINK, siteOrigin } from './outbox';

export const VERIFY_TTL_SEC = 24 * 60 * 60;
export const RESET_TTL_SEC = 60 * 60;

/** Linkovi vode na nase stranice sa dugmetom: skeneri poste koji sami otvaraju linkove nista ne potvrdjuju. */
async function queueAuthEmail(
  to: string,
  token: string,
  opts: { kind: string; path: string; subject: string; lead: string; footer: string; ttlSec: number },
): Promise<void> {
  const realm = currentRealm();
  if (realm.kind !== 'salon') return;
  const pool = getPool();
  await enqueueEmail(pool, {
    organizationId: realm.organizationId,
    kind: opts.kind,
    to,
    subject: `${opts.subject} – ${realm.tenant.name}`,
    body: [opts.lead, LINK, opts.footer, realm.tenant.name].join('\n\n'),
    linkBase: `${await siteOrigin(pool, realm.organizationId)}${opts.path}?token=`,
    linkToken: token,
    expiresAt: new Date(Date.now() + opts.ttlSec * 1000),
  });
}

export function queueVerificationEmail(to: string, token: string): Promise<void> {
  return queueAuthEmail(to, token, {
    kind: 'auth.verify',
    path: '/potvrda-emaila',
    subject: 'Potvrdite email',
    lead: 'Otvoren je nalog sa ovom adresom. Potvrdite da je adresa vaša (link važi 24 sata):',
    footer: 'Ako niste vi otvorili nalog, nemojte potvrđivati i zanemarite ovu poruku.',
    ttlSec: VERIFY_TTL_SEC,
  });
}

export function queuePasswordResetEmail(to: string, token: string): Promise<void> {
  return queueAuthEmail(to, token, {
    kind: 'auth.reset',
    path: '/nova-lozinka',
    subject: 'Nova lozinka',
    lead: 'Zatražena je nova lozinka za vaš nalog. Postavite je ovde (link važi sat vremena):',
    footer: 'Ako niste vi to tražili, zanemarite ovu poruku. Lozinka ostaje ista.',
    ttlSec: RESET_TTL_SEC,
  });
}
