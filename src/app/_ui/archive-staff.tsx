'use client';

import Link from 'next/link';
import { startTransition, useActionState } from 'react';
import type { ArchiveStaffState, UpcomingAppointment } from '@/lib/panel/staff-types';

/** Predstojeci termini arhiviranog radnika. Link vodi u panel; admin platforme panel nema. */
export function UpcomingList({ items, link }: { items: UpcomingAppointment[]; link: boolean }) {
  return (
    <ul className="mt-2 space-y-1">
      {items.map((a) => {
        const [y, m, d] = a.date.split('-').map(Number);
        const text = `${d}.${m}.${y}. u ${a.time}, ${a.clientName}`;
        return (
          <li key={a.id}>
            {link && a.locationActive ? (
              <Link href={`/panel/termini?lokacija=${a.locationId}&datum=${a.date}&termin=${a.id}`} className="font-medium underline">
                {text}
              </Link>
            ) : (
              <span className="font-medium">{text}</span>
            )}
            {` · ${a.serviceName} · ${a.locationName}`}
          </li>
        );
      })}
    </ul>
  );
}

type Action = (prev: ArchiveStaffState, formData: FormData) => Promise<ArchiveStaffState>;

export function ArchiveStaff({
  staffId,
  name,
  isActive,
  link,
  archiveAction,
  restoreAction,
}: {
  staffId: string;
  name: string;
  isActive: boolean;
  link: boolean;
  archiveAction: Action;
  restoreAction: Action;
}) {
  const [state, formAction, pending] = useActionState<ArchiveStaffState, FormData>(isActive ? archiveAction : restoreAction, null);
  const upcoming = isActive && state?.ok ? (state.data.upcoming ?? []) : [];

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const message = `Arhivirati zaposlenog „${name}“? Više se ne vidi na sajtu, ne prima termine i ne može da se prijavi. Stari termini ostaju.`;
        if (isActive && upcoming.length === 0 && !window.confirm(message)) return;
        const data = new FormData(e.currentTarget);
        startTransition(() => formAction(data));
      }}
    >
      <input type="hidden" name="staffId" value={staffId} />
      {upcoming.length > 0 && (
        <div role="alert" className="mb-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">
            {name} još nije u arhivi. Zakazani termini: {upcoming.length}
          </p>
          <p className="mt-1">
            Termini se ne otkazuju sami. Pozovite svakog klijenta i pitajte da li želi kod drugog radnika, pa premestite ili
            otkažite termin{link ? '' : ' u panelu salona'}.
          </p>
          <UpcomingList items={upcoming} link={link} />
          {upcoming.map((a) => (
            <input key={a.id} type="hidden" name="acknowledged" value={a.id} />
          ))}
        </div>
      )}
      <button type="submit" disabled={pending} className="min-h-10 rounded-md border border-neutral-300 bg-white px-3 text-sm font-medium disabled:opacity-50">
        {pending ? 'Čuvanje…' : !isActive ? 'Vrati iz arhive' : upcoming.length > 0 ? 'Arhiviraj ipak, klijenti će biti pozvani' : 'Arhiviraj'}
      </button>
      {state && !state.ok && <p className="mt-2 text-sm text-rose-700">{state.error}</p>}
      {state?.ok && state.data.message && <p className="mt-2 text-sm text-emerald-700">{state.data.message}</p>}
    </form>
  );
}
