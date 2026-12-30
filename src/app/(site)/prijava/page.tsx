import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveRealmByHost } from '@/lib/auth/realm';
import { getCurrentSession } from '@/lib/auth/session';
import { SignInForm } from '../../_auth/auth-forms';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Prijava', robots: { index: false, follow: true } };

export default async function SignInPage() {
  const h = await headers();
  const realm = await resolveRealmByHost(h.get('host'));
  if (!realm) redirect('/');
  if (realm.kind === 'platform') redirect('/admin/prijava');
  if (await getCurrentSession(h)) redirect('/panel');

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <p className="text-sm text-(--site-muted)">{realm.tenant.name}</p>
      <h1 className="site-heading mt-1">Prijava</h1>
      <SignInForm redirectTo="/panel" />
      <p className="mt-4 text-sm">
        <Link href="/zaboravljena-lozinka" className="underline">
          Zaboravljena lozinka?
        </Link>
      </p>
      <p className="mt-6 text-sm text-(--site-muted)">
        Nemate nalog?{' '}
        <Link href="/registracija" className="font-medium underline">
          Registrujte se
        </Link>
      </p>
    </main>
  );
}
