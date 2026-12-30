import { buildAnnouncements } from '@/lib/site/announcements';
import type { SiteLocation, SiteNotice } from '@/lib/site/types';

/** Traka sa napomenama i izmenama radnog vremena, na vrhu pocetne i zakazivanja. */
export function Announcements({ locations, notices, now }: { locations: SiteLocation[]; notices: SiteNotice[]; now: number }) {
  const items = buildAnnouncements(locations, notices, now);
  if (items.length === 0) return null;
  return (
    <section aria-label="Obaveštenja" className="site-announce">
      <ul className="mx-auto max-w-[68rem] space-y-3 px-4 py-4 text-lg leading-snug">
        {items.map((a) =>
          a.kind === 'notice' ? (
            <li key={a.key} className="whitespace-pre-line break-words">
              {a.where && <strong>{a.where}: </strong>}
              {a.body}
            </li>
          ) : (
            <li key={a.key}>
              <strong>
                {a.when}: {a.what === 'zatvoreno' ? 'zatvoreno' : `radimo ${a.what}`}
              </strong>
              {[a.note, a.where].filter(Boolean).map((t) => ` · ${t}`)}
            </li>
          ),
        )}
      </ul>
    </section>
  );
}
