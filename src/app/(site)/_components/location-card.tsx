import { specialDay } from '@/lib/hours/special';
import { localDateOf } from '@/lib/availability/time';
import { locationChanges } from '@/lib/site/announcements';
import { groupHours, todayHours } from '@/lib/site/hours';
import type { SiteLocation } from '@/lib/site/types';

export function mapUrl(location: Pick<SiteLocation, 'address' | 'city'>, salonName: string): string | null {
  if (!location.address) return null;
  const query = [salonName, location.address, location.city].filter(Boolean).join(', ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function LocationCard({
  location: l,
  salonName,
  showName,
  showChanges = false,
  now,
}: {
  location: SiteLocation;
  salonName: string;
  showName: boolean;
  /** Spisak najavljenih izmena radnog vremena (na pocetnoj su vec u traci na vrhu) */
  showChanges?: boolean;
  now: number;
}) {
  const map = mapUrl(l, salonName);
  const today = todayHours(l.hours, now, l.timezone, l.special);
  const special = specialDay(l.special, localDateOf(now, l.timezone)) !== null;
  const changes = showChanges ? locationChanges(l, now) : [];
  const place = [l.address, l.city].filter(Boolean).join(', ');
  return (
    <article id={`objekat-${l.id}`} className="scroll-mt-4 rounded-md border border-(--site-line) bg-white p-5">
      <h3 className="text-lg font-semibold">{showName ? l.name : place || l.name}</h3>
      {showName && place && <p className="mt-0.5">{place}</p>}
      {today && <p className={`mt-0.5 ${special ? 'font-semibold text-(--salon-readable)' : 'site-muted'}`}>{today}</p>}
      {l.hours.length > 0 && (
        <dl className="mt-4 grid max-w-56 grid-cols-[auto_1fr] gap-x-6 gap-y-1 text-[0.95rem]">
          {groupHours(l.hours).map((g) => (
            <div key={g.days} className="contents">
              <dt className="site-muted">{g.days}</dt>
              <dd className="tabular-nums">{g.time}</dd>
            </div>
          ))}
        </dl>
      )}
      {changes.length > 0 && (
        <div className="mt-4 rounded-md bg-(--site-tint) px-4 py-3">
          <p className="font-semibold">Izmene radnog vremena</p>
          <ul className="mt-1 space-y-1">
            {changes.map((c) => (
              <li key={c.key}>
                {c.when}: {c.what}
                {c.note && ` (${c.note})`}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        {l.phone && (
          <a href={`tel:${l.phone.replace(/[^\d+]/g, '')}`} className="site-btn-outline">
            {l.phone}
          </a>
        )}
        {map && (
          <a href={map} target="_blank" rel="noopener" className="site-btn-outline">
            Otvori mapu
          </a>
        )}
      </div>
      {l.email && (
        <p className="mt-3">
          <a href={`mailto:${l.email}`} className="site-link">
            {l.email}
          </a>
        </p>
      )}
    </article>
  );
}
