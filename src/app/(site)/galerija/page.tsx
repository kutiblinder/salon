import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getSite } from '@/lib/site/data';
import { clip, salonWithCity } from '@/lib/site/seo';
import { Photo } from '../_components/photo';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  if (!site) return {};
  const captions = site.gallery.map((g) => g.caption).filter(Boolean).join(', ');
  return {
    title: 'Galerija',
    description: clip(`Slike iz salona ${salonWithCity(site.salon, site.locations)}${captions ? `: ${captions}` : ''}.`),
    alternates: { canonical: '/galerija' },
    // Prazna galerija nema sta da ponudi pretrazi
    ...(site.gallery.length === 0 ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function GalleryPage() {
  const site = await getSite();
  if (!site) notFound();

  return (
    <main className="site-page">
      <h1 className="site-title">Galerija</h1>
      {site.gallery.length === 0 ? (
        <p className="site-muted mt-5">Još nema slika.</p>
      ) : (
        <ul className="mt-6 grid gap-4 sm:grid-cols-2">
          {site.gallery.map((item, i) => (
            <li key={item.mediaId} className={i === 0 ? 'sm:col-span-2' : ''}>
              <figure>
                <Photo
                  item={item}
                  priority={i === 0}
                  sizes={i === 0 ? '(min-width: 1088px) 1056px, 100vw' : '(min-width: 1088px) 520px, (min-width: 640px) 50vw, 100vw'}
                  className={`w-full rounded-md object-cover ${i === 0 ? 'aspect-[3/2] sm:aspect-[2/1]' : 'aspect-[3/2]'}`}
                />
                {item.caption && <figcaption className="site-muted mt-2">{item.caption}</figcaption>}
              </figure>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
