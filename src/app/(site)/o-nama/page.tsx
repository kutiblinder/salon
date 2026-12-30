import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { withTenant } from '@/lib/db';
import { getSite } from '@/lib/site/data';
import { loadSiteStaff } from '@/lib/site/load';
import { clip } from '@/lib/site/seo';
import { Photo } from '../_components/photo';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const site = await getSite();
  if (!site) return {};
  const body = site.content['about.body'];
  return {
    title: 'O nama',
    description: body ? clip(body) : `Ko radi u salonu ${site.salon.name}.`,
    alternates: { canonical: '/o-nama' },
  };
}

export default async function AboutPage() {
  const site = await getSite();
  if (!site) notFound();
  const { salon, content, gallery } = site;
  const staff = await withTenant(salon.id, (client) => loadSiteStaff(client, salon.id));
  const body = content['about.body'];
  const photo = gallery[0];

  return (
    <main className="site-page">
      <div className={photo ? 'grid gap-8 md:grid-cols-[1.1fr_1fr] md:gap-14' : ''}>
        <div>
          <h1 className="site-title">{content['about.title'] || 'O nama'}</h1>
          {body ? (
            <p className="site-text mt-5 text-lg">{body}</p>
          ) : (
            <p className="site-muted mt-5">Tekst o salonu još nije unet.</p>
          )}
        </div>
        {photo && (
          <Photo item={photo} sizes="(min-width: 768px) 480px, 100vw" className="aspect-[4/3] w-full rounded-md object-cover" />
        )}
      </div>
      {staff.length > 0 && (
        <section className="mt-14">
          <h2 className="site-heading">Tim</h2>
          <ul className="mt-5 grid gap-x-10 sm:grid-cols-2">
            {staff.map((s) => (
              <li key={s.id} className="border-t border-(--site-line) py-5">
                <h3 className="text-lg font-semibold">{s.name}</h3>
                {s.title && <p className="site-muted">{s.title}</p>}
                {s.bio && <p className="site-text mt-2">{s.bio}</p>}
              </li>
            ))}
          </ul>
          <p className="mt-4">
            <Link href="/zakazivanje" className="site-btn">
              Zakaži termin
            </Link>
          </p>
        </section>
      )}
    </main>
  );
}
