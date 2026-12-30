import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { kyselyAdapter } from '@better-auth/kysely-adapter';
import { Kysely, PostgresDialect } from 'kysely';
import { normalizePhone } from '../appointments/validate';
import { getPool } from '../db';
import { loginDeniedReason } from './access';
import { realmScopedAdapter } from './adapter';
import { invalidateAuthCache } from './cache';
import { currentRealm } from './realm';
import { queuePasswordResetEmail, queueVerificationEmail, RESET_TTL_SEC, VERIFY_TTL_SEC } from '../email/auth';

declare global {
  // Jedna instanca izmedju hot-reload-a u razvoju
  var __salonAuth: ReturnType<typeof createAuth> | undefined;
  var __salonAuthHostsKey: string | undefined;
}

let extraHosts: string[] = [];

export { invalidateAuthCache };

/** Učitava proverene custom domene u allowedHosts (prijava na frizer.rs). */
export async function refreshCustomAuthHosts(): Promise<void> {
  const res = await getPool().query<{ domain: string }>(
    `SELECT domain FROM organization_domains WHERE verified_at IS NOT NULL ORDER BY domain`,
  );
  const hosts = res.rows.map((r) => r.domain);
  const key = hosts.join(',');
  extraHosts = hosts;
  if (globalThis.__salonAuthHostsKey === key) return;
  globalThis.__salonAuthHostsKey = key;
  globalThis.__salonAuth = undefined;
}

const timestamps = { createdAt: 'created_at', updatedAt: 'updated_at' } as const;
const scope = { type: 'string', required: false, input: false, fieldName: 'organization_id' } as const;

function createAuth() {
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool: getPool() }) });
  return betterAuth({
    secret: process.env.BETTER_AUTH_SECRET,
    // Domeni salona se dodaju dinamicki; dozvoljen je samo origin istog domena (vidi trustedOrigins)
    baseURL: {
      allowedHosts: authAllowedHosts(),
      protocol: process.env.NODE_ENV === 'production' ? 'https' : 'http',
    },
    trustedOrigins: (request) => (request ? [new URL(request.url).origin] : []),
    database: realmScopedAdapter(kyselyAdapter(db, { type: 'postgres', transaction: true })),
    advanced: {
      cookiePrefix: 'salon',
      database: { generateId: false },
      trustedProxyHeaders: process.env.NODE_ENV === 'production',
    },
    emailAndPassword: {
      enabled: true,
      // Prijava i zakazivanje rade i bez potvrde; moze postati obavezna kad proradi pravo slanje
      requireEmailVerification: false,
      autoSignIn: true,
      minPasswordLength: 8,
      resetPasswordTokenExpiresIn: RESET_TTL_SEC,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, token }) => queuePasswordResetEmail(user.email, token),
      // Link je stigao na tu adresu, pa je time i potvrdjena
      onPasswordReset: async ({ user }) => {
        await getPool().query(`UPDATE users SET email_verified = true, updated_at = now() WHERE id = $1`, [user.id]);
      },
    },
    emailVerification: {
      sendOnSignUp: true,
      expiresIn: VERIFY_TTL_SEC,
      sendVerificationEmail: ({ user, token }) => queueVerificationEmail(user.email, token),
    },
    user: {
      modelName: 'users',
      fields: { name: 'full_name', emailVerified: 'email_verified', ...timestamps },
      additionalFields: {
        organizationId: scope,
        phone: { type: 'string', required: false, input: true },
        privacyConsentAt: { type: 'date', required: false, input: false, fieldName: 'privacy_consent_at' },
      },
    },
    session: {
      modelName: 'sessions',
      fields: {
        userId: 'user_id',
        expiresAt: 'expires_at',
        ipAddress: 'ip_address',
        userAgent: 'user_agent',
        ...timestamps,
      },
      additionalFields: {
        organizationId: scope,
        activeOrganizationId: { type: 'string', required: false, input: false, fieldName: 'active_organization_id' },
      },
    },
    account: {
      modelName: 'accounts',
      fields: {
        accountId: 'account_id',
        providerId: 'provider_id',
        userId: 'user_id',
        accessToken: 'access_token',
        refreshToken: 'refresh_token',
        idToken: 'id_token',
        accessTokenExpiresAt: 'access_token_expires_at',
        refreshTokenExpiresAt: 'refresh_token_expires_at',
        ...timestamps,
      },
      additionalFields: { organizationId: scope },
    },
    verification: {
      modelName: 'verifications',
      fields: { expiresAt: 'expires_at', ...timestamps },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        const realm = currentRealm();
        if (realm.kind === 'salon' && realm.tenant.status === 'inactive') {
          // get-session sme da prođe; getCurrentSession i HTTP rute tretiraju nalog kao odjavljen.
          const path = ctx.path ?? '';
          if (path.startsWith('/sign-in') || path.startsWith('/sign-up') || path === '/sign-out') {
            throw new APIError('NOT_FOUND', { message: 'Sajt nije dostupan.' });
          }
        }
        if (realm.kind === 'platform' && ctx.path === '/request-password-reset') {
          throw new APIError('FORBIDDEN', { message: 'Nova lozinka se na platformi pravi skriptom.' });
        }
        if (ctx.path === '/sign-in/email' && realm.kind === 'salon') {
          const email = (ctx.body as { email?: unknown } | undefined)?.email;
          if (typeof email === 'string') {
            const client = await getPool().connect();
            try {
              const denied = await loginDeniedReason(client, { organizationId: realm.organizationId, email });
              if (denied) throw new APIError('FORBIDDEN', { message: denied });
            } finally {
              client.release();
            }
          }
        }
        if (ctx.path !== '/sign-up/email') return;
        // Na domenu platforme nema javne registracije (nalog admina pravi skripta)
        if (realm.kind === 'platform') {
          throw new APIError('FORBIDDEN', { message: 'Registracija nije dozvoljena na ovom domenu.' });
        }
        const body = (ctx.body ?? {}) as { privacyConsent?: unknown; phone?: unknown };
        if (body.privacyConsent !== true) {
          throw new APIError('BAD_REQUEST', { code: 'CONSENT_REQUIRED', message: 'Potrebna je saglasnost sa politikom privatnosti.' });
        }
        const phone = typeof body.phone === 'string' ? normalizePhone(body.phone) : null;
        if (!phone) throw new APIError('BAD_REQUEST', { code: 'INVALID_PHONE', message: 'Neispravan broj telefona.' });
        return { context: { body: { ...body, phone } } };
      }),
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => ({ data: { ...user, privacyConsentAt: new Date() } }),
        },
      },
      session: {
        create: {
          before: async (session) => {
            const realm = currentRealm();
            if (realm.kind !== 'salon') return;
            const client = await getPool().connect();
            try {
              const denied = await loginDeniedReason(client, {
                organizationId: realm.organizationId,
                userId: String(session.userId),
              });
              if (denied) throw new APIError('FORBIDDEN', { message: denied });
            } finally {
              client.release();
            }
          },
        },
      },
    },
  });
}

/** Domen platforme, subdomeni salona i provereni custom domeni (sa portom u razvoju). */
function authAllowedHosts(): string[] {
  const base = process.env.BASE_DOMAIN ?? 'localhost';
  const hosts = [base, `*.${base}`, `${base}:*`, `*.${base}:*`, ...extraHosts];
  for (const d of extraHosts) hosts.push(`${d}:*`);
  return hosts;
}

export function getAuth() {
  return (globalThis.__salonAuth ??= createAuth());
}

globalThis.__salonAuth = undefined;
