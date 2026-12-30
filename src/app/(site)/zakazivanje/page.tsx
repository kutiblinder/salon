import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';
import { withTenant } from '@/lib/db';
import { getCurrentSession } from '@/lib/auth/session';
import { getSite } from '@/lib/site/data';
import { loadBookingCatalog } from '@/lib/site/load';
import { clip, salonWithCity, uniqueServices } from '@/lib/site/seo';
import { Announcements } from '../_components/announcements';
import { BookingForm } from './booking-form';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  if (!site) return {};
  const services = uniqueServices(site.offers).map((s) => s.name).slice(0, 5).join(', ');
  return {
    title: 'Zakazivanje termina',
    description: clip(`Zakažite termin online, ${salonWithCity(site.salon, site.locations)}${services ? `: ${services}` : ''}.`),
    // Isto za sve ?serviceId= / ?locationId= varijante
    alternates: { canonical: '/zakazivanje' },
  };
}

export default async function BookingPage({
  searchParams,
}: {
  searchParams: Promise<{ locationId?: string; serviceId?: string }>;
}) {
  const site = await getSite();
  if (!site) notFound();
  const { salon } = site;
  const session = await getCurrentSession(await headers());
  const isClient = session?.realm.kind === 'salon';
  const q = await searchParams;
  const catalog = await withTenant(salon.id, (client) => loadBookingCatalog(client, salon.id));

  return (
    <>
      <Announcements locations={site.locations} notices={site.notices} now={Date.now()} />
      <main className="site-page site-narrow">
        <h1 className="site-title">Zakazivanje</h1>
        {salon.status !== 'published' ? (
          <p className="site-muted mt-4">Zakazivanje je dostupno kad salon objavi sajt.</p>
        ) : catalog.locations.length === 0 || catalog.offers.length === 0 ? (
          <p className="site-muted mt-4">Trenutno nema usluga za zakazivanje.</p>
        ) : (
          <>
            <p className="site-muted mt-3">
              {isClient ? (
                'Ime i telefon su popunjeni sa vašeg naloga.'
              ) : (
                <>
                  Nalog nije potreban.{' '}
                  {salon.guestConfirmEmail && 'Na email stiže link: potvrdite termin u roku od sat vremena ili se oslobađa. '}
                  Već imate nalog?{' '}
                  <Link href="/prijava" className="site-link">
                    Prijavite se
                  </Link>
                </>
              )}
            </p>
            <div className="mt-7">
              <BookingForm
                catalog={catalog}
                initialLocationId={q.locationId}
                initialServiceId={q.serviceId}
                client={
                  session && isClient ? { name: session.user.name, email: session.user.email, phone: session.user.phone } : null
                }
              />
            </div>
          </>
        )}
      </main>
    </>
  );
}
