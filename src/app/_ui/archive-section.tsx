import type { ReactNode } from 'react';

/** Arhiva na dnu liste, zatvorena dok je korisnik ne otvori. */
export function ArchiveSection({ count, children }: { count: number; children: ReactNode }) {
  if (count === 0) return null;
  return (
    <details className="mt-8">
      <summary className="cursor-pointer font-medium text-neutral-700">Arhiva ({count})</summary>
      <p className="mt-1 text-sm text-neutral-600">Ne vide se na sajtu i ne primaju termine. Stari termini su sačuvani.</p>
      <div className="mt-3">{children}</div>
    </details>
  );
}
