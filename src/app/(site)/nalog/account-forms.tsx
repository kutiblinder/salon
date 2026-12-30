'use client';

import { startTransition, useActionState, useState, useTransition } from 'react';
import { cancelMyAppointment, updateMyProfile, type AccountResult } from './actions';

export function CancelButton({ id, label }: { id: string; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <button
        type="button"
        disabled={pending}
        className="min-h-10 rounded-md border border-rose-300 px-3 text-sm text-rose-800 disabled:opacity-50"
        onClick={() => {
          if (!window.confirm(`Otkazati termin?\n${label}`)) return;
          setError(null);
          start(async () => {
            const result = await cancelMyAppointment(id);
            if (!result.ok) setError(result.error);
          });
        }}
      >
        {pending ? 'Otkazivanje…' : 'Otkaži'}
      </button>
      {error && (
        <p role="alert" className="w-full text-sm text-rose-700">
          {error}
        </p>
      )}
    </>
  );
}

export function ProfileForm({ name, phone, nameLocked }: { name: string; phone: string | null; nameLocked: boolean }) {
  const [state, action, pending] = useActionState<AccountResult | null, FormData>(updateMyProfile, null);
  return (
    <details className="mt-4 rounded-lg border border-(--site-line) bg-white p-4">
      <summary className="cursor-pointer font-medium">Izmeni ime i telefon</summary>
      <form
        className="mt-4 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => action(data));
        }}
      >
        <label className="block text-sm font-medium">
          Ime i prezime
          <input
            name="name"
            defaultValue={name}
            className="site-input disabled:bg-neutral-100"
            required
            maxLength={100}
            autoComplete="name"
            disabled={nameLocked}
          />
        </label>
        {nameLocked && <p className="text-sm text-neutral-600">Ime zaposlenog se menja u panelu, na strani Zaposleni.</p>}
        <label className="block text-sm font-medium">
          Telefon
          <input name="phone" type="tel" defaultValue={phone ?? ''} className="site-input" required autoComplete="tel" />
        </label>
        <p className="text-sm text-neutral-600">Novi podaci važe i za zakazane termine, osim onih koje ste zakazali na drugo ime ili broj.</p>
        <button type="submit" disabled={pending} className="site-btn">
          {pending ? 'Čuvanje…' : 'Sačuvaj'}
        </button>
        {state && (
          <p role="status" className={`text-sm ${state.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
            {state.ok ? 'Podaci su sačuvani.' : state.error}
          </p>
        )}
      </form>
    </details>
  );
}
