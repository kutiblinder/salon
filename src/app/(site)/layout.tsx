import type { Metadata } from 'next';
import { Figtree, Marcellus } from 'next/font/google';
import Link from 'next/link';
import { headers } from 'next/headers';
import { getCurrentSession } from '@/lib/auth/session';
import { isSalonUnavailable } from '@/lib/auth/access';
import { readableOnWhite, textOnPrimary } from '@/lib/admin/theme';
import { resolveTenantByHost } from '@/lib/tenant';
import { getSite } from '@/lib/site/data';
import { buildJsonLd, homeDescription, homeTitle, jsonLdHtml, salonWithCity } from '@/lib/site/seo';
import { SalonUnavailable } from '@/lib/site/unavailable';
import { MobileBar, SiteNav } from './site-nav';

export const dynamic = 'force-dynamic';

// Next ih preuzme pri build-u i servira sa naseg domena: posetilac ne salje zahtev Google-u
const display = Marcellus({ subsets: ['latin', 'latin-ext'], weight: '400', variable: '--font-display' });
const body = Figtree({ subsets: ['latin', 'latin-ext'], variable: '--font-body' });

export async function generateMetadata(): Promise<Metadata> {
  const tenant = await resolveTenantByHost((await headers()).get('host'));
  if (!tenant) return { title: 'Salon platforma' };
  const site = await getSite();
  if (!site) {
    return { title: { absolute: 'Sajt nije dostupan' }, robots: { index: false, follow: false } };
  }
  const { salon, origin, locations, content, gallery } = site;
  const cover = gallery[0];
  return {
    metadataBase: new URL(origin),
    title: { default: homeTitle(salon, locations, content), template: `%s · ${salonWithCity(salon, locations)}` },
    description: homeDescription(salon, locations, content),
    robots: salon.status === 'published' ? undefined : { index: false, follow: false },
    icons: {
      icon: salon.logo
        ? `/api/media/${salon.logo.mediaId}?size=icon`
        : `/ikonica?v=${(salon.primaryColor ?? '#171717').slice(1)}`,
    },
    openGraph: {
      type: 'website',
      siteName: salon.name,
      locale: 'sr_RS',
      images: cover
        ? [{ url: `/api/media/${cover.mediaId}?size=og`, width: 1200, height: 630, alt: cover.altText ?? salon.name }]
        : undefined,
    },
  };
}

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const h = await headers();
  const tenant = await resolveTenantByHost(h.get('host'));
  if (!tenant) return children;
  if (isSalonUnavailable(tenant.status)) return <SalonUnavailable />;
  const site = await getSite();
  if (!site) return children;

  const session = await getCurrentSession(h);
  const { salon, origin, locations, offers, gallery } = site;
  const primary = salon.primaryColor ?? '#171717';
  const colors = {
    '--salon-primary': primary,
    '--salon-on-primary': textOnPrimary(primary) === 'white' ? '#ffffff' : '#171717',
    '--salon-readable': readableOnWhite(primary),
  } as React.CSSProperties;
  const jsonLd = buildJsonLd({ salon, origin, locations, offers, coverId: gallery[0]?.mediaId ?? null });
  const phones = locations.map((l) => l.phone).filter((p) => p !== null);

  return (
    <div className={`site ${display.variable} ${body.variable}`} style={colors}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }} />
      <a href="#sadrzaj" className="sr-only focus:not-sr-only focus:p-3">
        Preskoči na sadržaj
      </a>
      {salon.status === 'draft' && (
        <p className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-950">Ovaj sajt još nije objavljen.</p>
      )}
      <header className="border-b border-(--site-line) bg-white">
        <div className="mx-auto flex max-w-[68rem] flex-wrap items-center gap-x-8 px-4 sm:flex-nowrap">
          <Link href="/" className="flex min-h-16 min-w-0 flex-1 items-center sm:flex-none">
            {salon.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/media/${salon.logo.mediaId}`}
                alt={salon.name}
                width={salon.logo.width ?? undefined}
                height={salon.logo.height ?? undefined}
                className="h-11 w-auto max-w-52 object-contain object-left"
              />
            ) : (
              <span className="truncate font-(family-name:--font-display) text-2xl">{salon.name}</span>
            )}
          </Link>
          <div className="order-last w-full sm:order-none sm:w-auto sm:flex-1">
            <SiteNav />
          </div>
          <Link href={session ? '/nalog' : '/prijava'} className="inline-flex min-h-11 items-center text-[0.95rem] hover:underline">
            {session ? 'Moj nalog' : 'Prijava'}
          </Link>
          <Link href="/zakazivanje" className="site-btn hidden min-h-11! sm:inline-flex">
            Zakaži termin
          </Link>
        </div>
      </header>

      <div id="sadrzaj" className="flex-1">
        {children}
      </div>

      <footer className="border-t border-(--site-line) bg-(--site-tint)">
        <div className="mx-auto grid max-w-[68rem] gap-6 px-4 py-8 text-[0.95rem] sm:grid-cols-[2fr_1fr]">
          <div>
            <p className="font-(family-name:--font-display) text-xl">{salon.name}</p>
            <ul className="mt-2 space-y-1">
              {locations.map((l) => (
                <li key={l.id}>
                  {[l.address, l.city].filter(Boolean).join(', ') || l.name}
                  {l.phone && (
                    <>
                      {' · '}
                      <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`} className="whitespace-nowrap hover:underline">
                        {l.phone}
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <p className="sm:text-right">
            <Link href="/privatnost" className="inline-flex min-h-11 items-center underline sm:min-h-0">
              Politika privatnosti
            </Link>
          </p>
        </div>
      </footer>
      <MobileBar phone={phones.length === 1 ? phones[0] : null} />
    </div>
  );
}
