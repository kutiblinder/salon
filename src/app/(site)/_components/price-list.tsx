import Link from 'next/link';
import { formatPrice } from '@/lib/panel/format';

export interface PriceRow {
  serviceId: string;
  locationId?: string;
  name: string;
  description: string | null;
  price: string;
  currency: string;
  durationMin: number;
  varies?: boolean;
}

/** Cenovnik kao u salonu: naziv, tackice, cena. Cela stavka vodi na zakazivanje te usluge. */
export function PriceList({ rows }: { rows: PriceRow[] }) {
  return (
    <ul>
      {rows.map((o) => (
        <li key={`${o.locationId ?? ''}-${o.serviceId}`} className="border-b border-(--site-line) last:border-b-0">
          <Link
            href={`/zakazivanje?serviceId=${o.serviceId}${o.locationId ? `&locationId=${o.locationId}` : ''}`}
            className="group block py-3.5"
          >
            <span className="flex items-baseline gap-2">
              <span className="font-semibold group-hover:underline">{o.name}</span>
              <span aria-hidden className="min-w-4 flex-1 border-b-2 border-dotted border-(--site-line)" />
              <span className="shrink-0 font-semibold tabular-nums">
                {o.varies ? 'od ' : ''}
                {formatPrice(o.price, o.currency)}
              </span>
            </span>
            <span className="site-muted mt-0.5 flex justify-between gap-4 text-[0.95rem]">
              <span>
                {o.durationMin} min{o.description ? ` · ${o.description}` : ''}
              </span>
              <span className="shrink-0 text-(--salon-readable)">Zakaži</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
