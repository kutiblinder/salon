'use client';

import { useState } from 'react';
import type { SiteOffer } from '@/lib/site/types';
import { PriceList } from '../_components/price-list';

/** Cene svih objekata su u HTML-u (i Google ih vidi), a prikazan je samo izabrani. */
export function PriceTabs({ locations, offers }: { locations: { id: string; name: string }[]; offers: SiteOffer[] }) {
  const [id, setId] = useState(locations[0]?.id ?? '');
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Objekat">
        {locations.map((l) => (
          <button key={l.id} type="button" aria-pressed={l.id === id} onClick={() => setId(l.id)} className="site-choice font-semibold">
            {l.name}
          </button>
        ))}
      </div>
      {locations.map((l) => (
        <section key={l.id} hidden={l.id !== id} className="mt-4">
          <h2 className="sr-only">{l.name}</h2>
          <PriceList rows={offers.filter((o) => o.locationId === l.id)} />
        </section>
      ))}
    </div>
  );
}
