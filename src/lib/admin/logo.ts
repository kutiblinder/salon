import type { PoolClient } from 'pg';
import sharp from 'sharp';
import { writeAudit } from '../audit';
import { sniffImage } from '../images';
import { deleteMediaFiles } from '../media';
import { putObject } from '../storage';
import { AdminError, type AdminContext } from './core';

export const LOGO_MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

async function currentLogo(client: PoolClient, organizationId: string) {
  const res = await client.query<{ id: string; storage_key: string }>(
    `SELECT m.id, m.storage_key FROM organizations o JOIN media m ON m.id = o.logo_media_id WHERE o.id = $1 FOR UPDATE OF o`,
    [organizationId],
  );
  return res.rows[0] ?? null;
}

/** Vraca kljuc stare slike: sa diska se brise tek posle COMMIT-a. */
export async function setLogo(client: PoolClient, ctx: AdminContext, bytes: Buffer): Promise<string | null> {
  ctx.require('content.edit');
  if (bytes.length === 0 || bytes.length > LOGO_MAX_UPLOAD_BYTES) throw new AdminError('Logo mora biti do 2 MB.');
  if (!sniffImage(bytes)) throw new AdminError('Logo mora biti PNG, JPEG ili WebP.');
  // Providne ivice se seku, da logo u zaglavlju ne izgleda sitno
  let logo;
  try {
    logo = await sharp(bytes).rotate().trim().resize({ width: 640, height: 320, fit: 'inside', withoutEnlargement: true }).webp({ quality: 90 }).toBuffer({ resolveWithObject: true });
  } catch {
    throw new AdminError('Slika ne može da se pročita. Probajte drugi fajl.');
  }

  const old = await currentLogo(client, ctx.organizationId);
  const media = await client.query<{ id: string }>(
    `INSERT INTO media (organization_id, storage_key, mime_type, width, height, size_bytes, uploaded_by)
     VALUES ($1, 'pending', 'image/webp', $2, $3, $4, $5) RETURNING id`,
    [ctx.organizationId, logo.info.width, logo.info.height, logo.data.length, ctx.actor.userId],
  );
  const mediaId = media.rows[0].id;
  const key = `${ctx.organizationId}/${mediaId}.webp`;
  await client.query(`UPDATE media SET storage_key = $2 WHERE id = $1`, [mediaId, key]);
  await client.query(`UPDATE organizations SET logo_media_id = $2 WHERE id = $1`, [ctx.organizationId, mediaId]);
  if (old) await client.query(`DELETE FROM media WHERE id = $1`, [old.id]);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'logo.update',
    objectType: 'organization',
    objectId: ctx.organizationId,
    oldValue: { mediaId: old?.id ?? null },
    newValue: { mediaId },
  });
  await putObject(key, logo.data);
  return old?.storage_key ?? null;
}

export async function removeLogo(client: PoolClient, ctx: AdminContext): Promise<string | null> {
  ctx.require('content.edit');
  const old = await currentLogo(client, ctx.organizationId);
  if (!old) return null;
  await client.query(`DELETE FROM media WHERE id = $1`, [old.id]);
  await writeAudit(client, {
    organizationId: ctx.organizationId,
    userId: ctx.actor.userId,
    action: 'logo.delete',
    objectType: 'organization',
    objectId: ctx.organizationId,
    oldValue: { mediaId: old.id },
  });
  return old.storage_key;
}

export { deleteMediaFiles };
