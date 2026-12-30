import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import { getSite } from '@/lib/site/data';
import { uniqueServices } from '@/lib/site/seo';
import { resolveTenantByHost } from '@/lib/tenant';
import { Announcements } from './_components/announcements';
import { LocationCard } from './_components/location-card';
import { Photo } from './_components/photo';
import { PriceList } from './_components/price-list';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return (await getSite()) ? { alternates: { canonical: '/' } } : {};
}

const HOME_SERVICES = 6;

export default async function HomePage() {
  if (!(await resolveTenantByHost((await headers()).get('host')))) return <PlatformHome />;
  const site = await getSite();
  if (!site) notFound();

  const { salon, content, offers, locations, notices, gallery } = site;
  const services = uniqueServices(offers);
  const [cover, ...photos] = gallery;
  // Crtica ostaje uz prethodnu rec, da red ne pocne crticom
  const title = (content['home.hero_title'] || salon.name).replace(/ ([–—]) /g, '\u00a0$1 ');
  const subtitle = content['home.hero_subtitle'];
  const intro = content['home.intro'];
  const now = Date.now();

  return (
    <main>
      <Announcements locations={locations} notices={notices} now={now} />
      <section className={`mx-auto grid max-w-[80rem] ${cover ? 'md:grid-cols-[1fr_1.15fr]' : ''}`}>
        {cover && (
          <Photo
            item={cover}
            priority
            sizes="(min-width: 768px) 55vw, 100vw"
            className="aspect-[3/2] w-full object-cover md:order-last md:aspect-auto md:h-full md:max-h-[36rem] md:min-h-[30rem]"
          />
        )}
        <div className="flex flex-col justify-center bg-(--salon-primary) px-4 py-9 text-(--salon-on-primary) md:py-16 md:pr-10 md:pl-[clamp(1rem,calc((100vw-68rem)/2+1rem),7rem)]">
          <h1 className="site-title">{title}</h1>
          {subtitle && <p className="mt-4 max-w-[34ch] text-lg leading-relaxed">{subtitle}</p>}
          <p className="mt-7">
            <Link
              href="/zakazivanje"
              className="inline-flex min-h-12 items-center rounded-md bg-(--salon-on-primary) px-6 font-semibold text-(--salon-primary) hover:opacity-90"
            >
              Zakaži termin
            </Link>
          </p>
        </div>
      </section>

      <div className="site-page space-y-16 pt-12!">
        <div className="grid gap-12 md:grid-cols-[1.25fr_1fr] md:gap-16">
          {services.length > 0 && (
            <section>
              <h2 className="site-heading">Usluge i cene</h2>
              <div className="mt-4">
                <PriceList rows={services.slice(0, HOME_SERVICES)} />
              </div>
              {services.length > HOME_SERVICES && (
                <p className="mt-4">
                  <Link href="/cenovnik" className="site-link">
                    Ceo cenovnik
                  </Link>
                </p>
              )}
            </section>
          )}
          <div className="space-y-10">
            {locations.length > 0 && (
              <section>
                <h2 className="site-heading">Gde smo</h2>
                <div className="mt-5 space-y-4">
                  {locations.map((l) => (
                    <LocationCard key={l.id} location={l} salonName={salon.name} showName={locations.length > 1} now={now} />
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>

        {(intro || photos.length > 0) && (
          <section className="grid gap-8 md:grid-cols-[1fr_1.25fr] md:items-center md:gap-16">
            {intro && (
              <div>
                <h2 className="site-heading">O salonu</h2>
                <p className="site-text mt-4">{intro}</p>
                <p className="mt-4">
                  <Link href="/o-nama" className="site-link">
                    Upoznajte tim
                  </Link>
                </p>
              </div>
            )}
            {photos.length > 0 && (
              <div className="grid grid-cols-2 gap-3">
                {photos.slice(0, 2).map((p) => (
                  <Photo
                    key={p.mediaId}
                    item={p}
                    sizes="(min-width: 768px) 300px, 50vw"
                    className="aspect-[4/5] w-full rounded-md object-cover"
                  />
                ))}
              </div>
            )}
          </section>
        )}
      </div>
    </main>
  );
}

function PlatformHome() {
  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="text-3xl font-semibold">Salon platforma</h1>
      <p className="mt-4 text-neutral-600">
        Nijedan salon nije izabran za ovaj domen. Za razvoj otvori <code>http://ateljekosic.rs:3000</code> (posle{' '}
        <code>npm run db:seed</code> i <code>npm run hosts:dev</code>).
      </p>
      <p className="mt-4 text-sm text-neutral-600">
        <Link href="/admin" className="underline">
          Admin
        </Link>
        {' · '}
        <Link href="/privatnost" className="underline">
          Politika privatnosti
        </Link>
      </p>
    </main>
  );
}
