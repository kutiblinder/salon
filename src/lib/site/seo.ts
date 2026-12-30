import type { HourPeriod } from '../hours/special';
import { businessLabel } from './business';
import type { SiteLocation, SiteOffer, SiteSalon } from './types';
import { formatPrice } from '../panel/format';

const DESCRIPTION_MAX = 155;

/** Sece na granici reci, da opis u pretrazi ne bude prekinut usred reci. */
export function clip(text: string, max = DESCRIPTION_MAX): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > 0 ? cut.slice(0, space) : cut).replace(/[\s,.;:–—-]+$/, '')}…`;
}

function mainCity(locations: Pick<SiteLocation, 'city'>[]): string | null {
  return locations.find((l) => l.city)?.city ?? null;
}

/** "Atelje Kosić, Zemun": dodatak naslovu svake stranice. */
export function salonWithCity(salon: Pick<SiteSalon, 'name'>, locations: Pick<SiteLocation, 'city'>[]): string {
  const city = mainCity(locations);
  return city && !salon.name.includes(city) ? `${salon.name}, ${city}` : salon.name;
}

export function homeTitle(
  salon: Pick<SiteSalon, 'name' | 'schemaType'>,
  locations: Pick<SiteLocation, 'city'>[],
  content: Record<string, string>,
): string {
  if (content['seo.title']) return content['seo.title'];
  // "Frizer Zemun — Atelje Kosić" je vec dobar naslov; "Dobrodošli" nije
  const hero = content['home.hero_title'];
  if (hero?.includes(salon.name) && hero !== salon.name) return hero;
  const city = mainCity(locations);
  return `${salon.name} · ${businessLabel(salon.schemaType)}${city ? `, ${city}` : ''}`;
}

export function homeDescription(
  salon: Pick<SiteSalon, 'name' | 'schemaType'>,
  locations: Pick<SiteLocation, 'city'>[],
  content: Record<string, string>,
): string {
  if (content['seo.description']) return content['seo.description'];
  const own = [content['home.hero_subtitle'], content['home.intro']].filter(Boolean).join(' ');
  return clip(own || `${businessLabel(salon.schemaType)} ${salonWithCity(salon, locations)}. Zakažite termin online.`);
}

export function pricesDescription(name: string, offers: SiteOffer[]): string {
  const list = uniqueServices(offers)
    .slice(0, 5)
    .map((s) => `${s.name} ${s.varies ? 'od ' : ''}${formatPrice(s.price, s.currency)}`);
  return clip(list.length > 0 ? `Cenovnik, ${name}: ${list.join(', ')}.` : `Cenovnik usluga, ${name}.`);
}

export function contactDescription(name: string, locations: SiteLocation[]): string {
  const list = locations.map((l) => [l.address, l.city, l.phone].filter(Boolean).join(', ')).filter(Boolean);
  return clip(`${name}: ${list.length > 0 ? list.join('; ') : 'adresa, telefon i radno vreme'}.`);
}

export interface UniqueService {
  serviceId: string;
  name: string;
  description: string | null;
  price: string;
  currency: string;
  durationMin: number;
  /** Cena nije ista u svim objektima: prikazuje se najniza, sa "od" */
  varies: boolean;
}

/** Jedna stavka po usluzi za ceo salon (cenovnik ima red po objektu). */
export function uniqueServices(offers: SiteOffer[]): UniqueService[] {
  const byId = new Map<string, UniqueService>();
  for (const o of offers) {
    const seen = byId.get(o.serviceId);
    if (!seen) {
      byId.set(o.serviceId, {
        serviceId: o.serviceId,
        name: o.name,
        description: o.description,
        price: o.price,
        currency: o.currency,
        durationMin: o.durationMin,
        varies: false,
      });
    } else if (Number(o.price) !== Number(seen.price)) {
      seen.varies = true;
      if (Number(o.price) < Number(seen.price)) seen.price = o.price;
    }
  }
  return [...byId.values()];
}

const SCHEMA_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];

/** Zatvoreno se po pravilima Google-a pise kao 00:00–00:00. */
function specialSpec(p: HourPeriod, { special }: SiteLocation) {
  const onlyOpenDays = p.hours && !p.includeClosedDays && special.openWeekdays.length > 0;
  return {
    '@type': 'OpeningHoursSpecification',
    validFrom: p.from,
    validThrough: p.to,
    dayOfWeek: onlyOpenDays ? special.openWeekdays.map((d) => `https://schema.org/${SCHEMA_DAYS[d]}`) : undefined,
    opens: p.hours?.start ?? '00:00',
    closes: p.hours?.end ?? '00:00',
  };
}

function priceRange(offers: SiteOffer[]): string | undefined {
  if (offers.length === 0) return undefined;
  const prices = offers.map((o) => Number(o.price));
  const [min, max] = [Math.min(...prices), Math.max(...prices)];
  const currency = offers[0].currency;
  return min === max
    ? formatPrice(String(min), currency)
    : `${formatPrice(String(min), currency)} – ${formatPrice(String(max), currency)}`;
}

/**
 * schema.org: svaki objekat je zaseban lokal (adresa, telefon, radno vreme), jer Google mapira
 * lokal na adresu. Salon sa vise objekata je organizacija koja ih povezuje.
 */
export function buildJsonLd(input: {
  salon: Pick<SiteSalon, 'name' | 'schemaType' | 'logo' | 'status'>;
  origin: string;
  locations: SiteLocation[];
  offers: SiteOffer[];
  coverId: string | null;
}): Record<string, unknown> {
  const { salon, origin, locations, offers, coverId } = input;
  const organizationId = `${origin}/#salon`;
  const image = coverId ? `${origin}/api/media/${coverId}` : undefined;
  const logo = salon.logo ? `${origin}/api/media/${salon.logo.mediaId}` : undefined;
  const many = locations.length > 1;

  const places = locations.map((l) => ({
    '@type': salon.schemaType,
    '@id': many ? `${origin}/kontakt#objekat-${l.id}` : organizationId,
    name: many ? `${salon.name} ${l.name}` : salon.name,
    url: many ? `${origin}/kontakt#objekat-${l.id}` : `${origin}/`,
    image,
    logo,
    telephone: l.phone ?? undefined,
    email: l.email ?? undefined,
    priceRange: priceRange(offers.filter((o) => o.locationId === l.id)),
    address:
      l.address || l.city
        ? {
            '@type': 'PostalAddress',
            streetAddress: l.address ?? undefined,
            addressLocality: l.city ?? undefined,
            addressCountry: 'RS',
          }
        : undefined,
    openingHoursSpecification:
      l.hours.length > 0
        ? l.hours.map((h) => ({
            '@type': 'OpeningHoursSpecification',
            dayOfWeek: `https://schema.org/${SCHEMA_DAYS[h.weekday]}`,
            opens: h.opens,
            closes: h.closes,
          }))
        : undefined,
    specialOpeningHoursSpecification: l.special.periods.length > 0 ? l.special.periods.map((p) => specialSpec(p, l)) : undefined,
    parentOrganization: many ? { '@id': organizationId } : undefined,
    potentialAction:
      salon.status === 'published'
        ? { '@type': 'ReserveAction', target: `${origin}/zakazivanje`, name: 'Zakazivanje termina' }
        : undefined,
  }));

  const organization = { '@type': 'Organization', '@id': organizationId, name: salon.name, url: `${origin}/`, image, logo };
  return { '@context': 'https://schema.org', '@graph': places.length === 1 ? places : [organization, ...places] };
}

/** "<" mora da se kodira: naziv salona sa "</script>" bi inace prekinuo skriptu. */
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
