import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { resolveTenantByHost } from '@/lib/tenant';
import { ForgotPasswordForm } from '../../_auth/auth-forms';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Zaboravljena lozinka',
  robots: { index: false, follow: false },
};

export default async function Page() {
  const tenant = await resolveTenantByHost((await headers()).get('host'));
  if (!tenant) notFound();

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <p className="text-sm text-(--site-muted)">{tenant.name}</p>
      <h1 className="site-heading mt-1">Zaboravljena lozinka</h1>
      <p className="mt-2 text-(--site-muted)">Unesite email svog naloga, pa ćemo vam poslati link za novu lozinku.</p>
      <ForgotPasswordForm />
    </main>
  );
}
