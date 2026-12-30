import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSite } from '@/lib/site/data';
import { pricesDescription, salonWithCity } from '@/lib/site/seo';
import { PriceList } from '../_components/price-list';
import { PriceTabs } from './price-tabs';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  if (!site) return {};
  return {
    title: 'Cenovnik',
    description: pricesDescription(salonWithCity(site.salon, site.locations), site.offers),
    alternates: { canonical: '/cenovnik' },
  };
}

export default async function PricesPage() {
  const site = await getSite();
  if (!site) notFound();
  const { offers } = site;
  const locations = [...new Map(offers.map((o) => [o.locationId, o.locationName])).entries()].map(([id, name]) => ({
    id,
    name,
  }));

  return (
    <main className="site-page site-narrow">
      <h1 className="site-title">Cenovnik</h1>
      {offers.length === 0 ? (
        <p className="site-muted mt-5">Cenovnik još nije unet.</p>
      ) : (
        <>
          <p className="site-muted mt-3">Dodirnite uslugu da izaberete termin.</p>
          <div className="mt-6">
            {locations.length === 1 ? <PriceList rows={offers} /> : <PriceTabs locations={locations} offers={offers} />}
          </div>
        </>
      )}
    </main>
  );
}
