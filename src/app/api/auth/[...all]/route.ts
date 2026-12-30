import { getAuth, refreshCustomAuthHosts } from '@/lib/auth/auth';
import { kickOutbox } from '@/lib/email/kick';
import { resolveRealmByHost, runInRealm } from '@/lib/auth/realm';

export const dynamic = 'force-dynamic';

/** Better Auth rute (/api/auth/sign-in/email, /sign-up/email, /sign-out, ...), u prostoru iz Host headera. */
async function handle(request: Request): Promise<Response> {
  const realm = await resolveRealmByHost(request.headers.get('host'));
  if (!realm) return Response.json({ error: 'tenant_not_found' }, { status: 404 });
  if (realm.kind === 'salon' && realm.tenant.status === 'inactive') {
    return Response.json({ error: 'site_unavailable', message: 'Sajt nije dostupan.' }, { status: 404 });
  }
  await refreshCustomAuthHosts();
  const response = await runInRealm(realm, () => getAuth().handler(request));
  if (realm.kind === 'salon' && request.method === 'POST') kickOutbox(realm.organizationId);
  return response;
}

export const GET = handle;
export const POST = handle;
