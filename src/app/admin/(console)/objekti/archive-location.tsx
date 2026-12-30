'use client';

import { startTransition, useActionState } from 'react';
import { archiveLocationAction, restoreLocationAction, type FormState } from './actions';

export function ArchiveLocation({
  locationId,
  name,
  isActive,
  upcoming,
  staffWithoutOther,
}: {
  locationId: string;
  name: string;
  isActive: boolean;
  upcoming: number;
  /** Radnici kojima je ovo jedini aktivan objekat */
  staffWithoutOther: string[];
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(isActive ? archiveLocationAction : restoreLocationAction, null);
  return (
    <section className="rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="font-medium">Arhiva</h2>
      <p className="mt-1 text-sm text-neutral-600">
        Arhiviran objekat se ne vidi na sajtu ni u panelu i ne prima termine. Stari termini, cene i smene ostaju, pa može da se vrati.
      </p>
      {isActive && upcoming > 0 && (
        <p role="alert" className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <strong>Zakazani termini na ovom objektu: {upcoming}.</strong> Ne može u arhivu dok salon ne pozove klijente i otkaže te termine u panelu.
        </p>
      )}
      {staffWithoutOther.length > 0 && (
        <p role="alert" className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <strong>
            {isActive ? 'Bez drugog aktivnog objekta' : 'Bez aktivnog objekta'}: {staffWithoutOther.join(', ')}.
          </strong>{' '}
          Dok je objekat u arhivi ne primaju termine. Dodelite im drugi objekat ili ih arhivirajte.
        </p>
      )}
      <form
        className="mt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (isActive && !window.confirm(`Arhivirati objekat „${name}“? Stari termini ostaju sačuvani.`)) return;
          const data = new FormData(e.currentTarget);
          startTransition(() => formAction(data));
        }}
      >
        <input type="hidden" name="locationId" value={locationId} />
        <button
          type="submit"
          disabled={pending || (isActive && upcoming > 0)}
          className="min-h-11 rounded-md border border-neutral-300 px-4 font-medium disabled:opacity-50"
        >
          {pending ? 'Čuvanje…' : isActive ? 'Arhiviraj objekat' : 'Vrati iz arhive'}
        </button>
        {state && !state.ok && <p className="mt-2 text-sm text-rose-700">{state.error}</p>}
        {state?.ok && <p className="mt-2 text-sm text-emerald-700">{state.data.message}</p>}
      </form>
    </section>
  );
}
