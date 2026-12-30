import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { resolveRealmByHost } from '@/lib/auth/realm';
import { getCurrentSession } from '@/lib/auth/session';
import { SignUpForm } from '../../_auth/auth-forms';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Registracija', robots: { index: false, follow: true } };

export default async function SignUpPage() {
  const h = await headers();
  const realm = await resolveRealmByHost(h.get('host'));
  if (!realm) redirect('/');
  if (realm.kind === 'platform') redirect('/admin/prijava');
  if (await getCurrentSession(h)) redirect('/nalog');

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <p className="text-sm text-(--site-muted)">{realm.tenant.name}</p>
      <h1 className="site-heading mt-1">Registracija</h1>
      <p className="mt-2 text-sm text-(--site-muted)">Nalog važi za sve objekte salona {realm.tenant.name}.</p>
      <SignUpForm redirectTo="/nalog" />
      <p className="mt-6 text-sm text-(--site-muted)">
        Već imate nalog?{' '}
        <Link href="/prijava" className="font-medium underline">
          Prijavite se
        </Link>
      </p>
    </main>
  );
}
