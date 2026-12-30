'use client';

import { ConflictList } from '@/app/_ui/conflict-list';
import type { ShiftConflict } from '@/lib/panel/schedule-types';

export const SAVE_ANYWAY = 'Sačuvaj ipak, pozvaću klijente';

/** Izmena smena jos nije sacuvana: ovi termini bi ostali van smene. */
export function ShiftWarning({ conflicts, children }: { conflicts: ShiftConflict[]; children?: React.ReactNode }) {
  return (
    <div role="alert" className="w-full rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
      <p className="font-semibold">Izmena još nije sačuvana. Zakazani termini koji ostaju van smene: {conflicts.length}</p>
      <p className="mt-1">
        Termini se ne otkazuju sami. Pozovite svakog klijenta i pitajte da li želi drugo vreme ili drugog radnika, pa
        premestite ili otkažite termin.
      </p>
      <ConflictList conflicts={conflicts} />
      {children}
    </div>
  );
}

export function AcknowledgedInputs({ conflicts }: { conflicts: ShiftConflict[] }) {
  return conflicts.map((c) => <input key={c.id} type="hidden" name="acknowledged" value={c.id} />);
}

/** Dugmad za izmene bez forme (dan u nedelji, vracanje na nedeljni raspored). */
export function WarningButtons({ pending, onSave, onCancel }: { pending: boolean; onSave: () => void; onCancel: () => void }) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={onSave}
        className="min-h-10 rounded-md bg-neutral-900 px-3 text-sm font-medium text-white disabled:opacity-50"
      >
        {SAVE_ANYWAY}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={onCancel}
        className="min-h-10 rounded-md border border-neutral-400 bg-white px-3 text-sm disabled:opacity-50"
      >
        Odustani
      </button>
    </div>
  );
}
