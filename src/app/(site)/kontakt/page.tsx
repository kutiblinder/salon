import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSite } from '@/lib/site/data';
import { contactDescription } from '@/lib/site/seo';
import { LocationCard } from '../_components/location-card';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  if (!site) return {};
  return {
    title: 'Kontakt i radno vreme',
    description: contactDescription(site.salon.name, site.locations),
    alternates: { canonical: '/kontakt' },
  };
}

export default async function ContactPage() {
  const site = await getSite();
  if (!site) notFound();
  const { salon, content, locations } = site;
  const note = content['contact.note'];
  const now = Date.now();

  return (
    <main className="site-page">
      <h1 className="site-title">Kontakt</h1>
      {note && <p className="site-text mt-5 text-lg">{note}</p>}
      {locations.length === 0 ? (
        <p className="site-muted mt-5">Adresa još nije uneta.</p>
      ) : (
        <>
          <h2 className="sr-only">Objekti</h2>
          <div className="mt-8 grid gap-4 sm:grid-cols-2">
            {locations.map((l) => (
              <LocationCard key={l.id} location={l} salonName={salon.name} showName={locations.length > 1} showChanges now={now} />
            ))}
          </div>
        </>
      )}
    </main>
  );
}
