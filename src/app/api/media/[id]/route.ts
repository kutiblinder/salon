import { getCurrentSession } from '@/lib/auth/session';
import { getPool } from '@/lib/db';
import { isUuid } from '@/lib/panel/schedule';
import { getMediaVariant, parseMediaSize } from '@/lib/media';
import { getObject } from '@/lib/storage';
import { resolveTenantByHost } from '@/lib/tenant';

export const dynamic = 'force-dynamic';

/**
 * GET /api/media/:id?size=s|m|og|icon — bez size original. Slika salona. Dozvoljeno sa domena tog salona
 * ili adminu platforme koji je usao u taj salon.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) return new Response(null, { status: 404 });

  const row = await getPool().query<{ organization_id: string; storage_key: string; mime_type: string }>(
    `SELECT organization_id, storage_key, mime_type FROM media WHERE id = $1`,
    [id],
  );
  const media = row.rows[0];
  if (!media) return new Response(null, { status: 404 });

  const host = request.headers.get('host');
  const tenant = await resolveTenantByHost(host);
  const session = await getCurrentSession(request.headers);
  const fromSalon = tenant?.id === media.organization_id && tenant.status !== 'inactive';
  const fromAdmin =
    session?.realm.kind === 'platform' && session.activeOrganizationId === media.organization_id;
  if (!fromSalon && !fromAdmin) return new Response(null, { status: 404 });

  const size = parseMediaSize(new URL(request.url).searchParams.get('size'));
  const original = size ? null : await getObject(media.storage_key);
  const file = size
    ? await getMediaVariant(media.storage_key, size)
    : original && { body: original, mime: media.mime_type };
  if (!file) return new Response(null, { status: 404 });

  return new Response(Uint8Array.from(file.body), {
    headers: {
      'Content-Type': file.mime,
      'Cache-Control': 'public, max-age=86400',
    },
  });
}
