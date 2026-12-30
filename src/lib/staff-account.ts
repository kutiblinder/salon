import { randomBytes } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import type { ClientBase, PoolClient } from 'pg';

export async function dropUserSessions(client: PoolClient, userId: string): Promise<void> {
  await client.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
}

export async function dropOrganizationSessions(client: PoolClient, organizationId: string): Promise<void> {
  await client.query(`DELETE FROM sessions WHERE organization_id = $1`, [organizationId]);
}

/**
 * Posle brisanja staff profila: skida ulogu staff. Ako nalog nije vlasnik/menadžer,
 * briše nalog (sesije i lozinka idu sa njim) da se više ne može prijaviti.
 */
export async function removeStaffLogin(
  client: PoolClient,
  organizationId: string,
  userId: string,
): Promise<void> {
  await client.query(
    `DELETE FROM memberships WHERE user_id = $1 AND organization_id = $2 AND role = 'staff'`,
    [userId, organizationId],
  );
  const keep = await client.query(
    `SELECT 1 FROM memberships
      WHERE user_id = $1 AND organization_id = $2 AND role IN ('owner', 'manager')`,
    [userId, organizationId],
  );
  if (keep.rows[0]) return;

  await client.query(`UPDATE appointments SET created_by_user_id = NULL WHERE created_by_user_id = $1`, [userId]);
  await dropUserSessions(client, userId);
  await client.query(`DELETE FROM users WHERE id = $1 AND organization_id = $2`, [userId, organizationId]);
}

/**
 * Pozvati pre dodele uloge postojećem nalogu salona. Registracija ne proverava email, pa je
 * nalog mogao da otvori neko drugi na tuđu adresu. Takvom nalogu (email nepotvrđen i još nema
 * nijednu ulogu) menja lozinku i gasi sesije, da stara lozinka ne dobije pristup panelu.
 * Vraća novu lozinku, ili null ako je nalog već poznat salonu i ništa nije menjano.
 */
export async function resetUnverifiedAccount(
  client: ClientBase,
  organizationId: string,
  userId: string,
  password: string | null,
): Promise<string | null> {
  const unverified = await client.query(
    `UPDATE users u SET email_verified = true, updated_at = now()
      WHERE u.id = $1 AND u.organization_id = $2 AND NOT u.email_verified
        AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)`,
    [userId, organizationId],
  );
  if (!unverified.rowCount) return null;

  const next = password ?? randomBytes(12).toString('base64url');
  await client.query(`DELETE FROM accounts WHERE user_id = $1 AND organization_id = $2`, [userId, organizationId]);
  await client.query(
    `INSERT INTO accounts (account_id, provider_id, user_id, organization_id, password)
     VALUES ($1::text, 'credential', $1::bigint, $2, $3)`,
    [userId, organizationId, await hashPassword(next)],
  );
  await client.query(`DELETE FROM sessions WHERE user_id = $1`, [userId]);
  return next;
}
