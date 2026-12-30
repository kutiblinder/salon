import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { resolveTenantByHost } from '@/lib/tenant';
import { VerifyEmailButton } from '../../_auth/auth-forms';

export const dynamic = 'force-dynamic';
// Token je u adresi: ne indeksirati i ne slati ga drugim sajtovima kroz Referer
export const metadata: Metadata = {
  title: 'Potvrda emaila',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const tenant = await resolveTenantByHost((await headers()).get('host'));
  if (!tenant) notFound();
  const { token } = await searchParams;
  if (typeof token !== 'string' || !token) notFound();

  return (
    <main className="mx-auto max-w-md p-6">
      <p className="text-sm text-neutral-500">{tenant.name}</p>
      <h1 className="mt-1 text-2xl font-semibold">Potvrda emaila</h1>
      <p className="mt-2 text-neutral-600">Ako niste vi otvorili nalog na ovom sajtu, nemojte potvrđivati.</p>
      <VerifyEmailButton token={token} />
    </main>
  );
}
