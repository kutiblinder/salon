import Link from 'next/link';

export interface ConflictItem {
  id: string;
  date: string;
  time: string;
  locationId: string;
  serviceName: string;
  staffName?: string;
  clientName: string;
  clientPhone: string | null;
}

/** Termini koji ostaju zakazani: salon mora da pozove svakog klijenta. */
export function ConflictList({ conflicts, linkToPanel = true }: { conflicts: ConflictItem[]; linkToPanel?: boolean }) {
  return (
    <ul className="mt-2 space-y-1">
      {conflicts.map((c) => {
        const [y, m, d] = c.date.split('-').map(Number);
        const label = `${d}.${m}.${y}. u ${c.time}, ${c.clientName}`;
        return (
          <li key={c.id}>
            {linkToPanel ? (
              <Link href={`/panel/termini?lokacija=${c.locationId}&datum=${c.date}&termin=${c.id}`} className="font-medium underline">
                {label}
              </Link>
            ) : (
              <span className="font-medium">{label}</span>
            )}
            {` · ${c.serviceName}${c.staffName ? `, ${c.staffName}` : ''}`}
            {c.clientPhone && (
              <>
                {' · '}
                <a href={`tel:${c.clientPhone}`} className="underline">
                  {c.clientPhone}
                </a>
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
