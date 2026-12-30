'use client';

import { startTransition, useActionState } from 'react';
import { removeLogoAction, saveLogoAction, type FormState } from './actions';

export function LogoForm({ mediaId }: { mediaId: string | null }) {
  const [state, save, saving] = useActionState<FormState, FormData>(saveLogoAction, null);
  const [removeState, remove, removing] = useActionState<FormState>(removeLogoAction, null);
  const message = state ?? removeState;
  return (
    <section className="space-y-4 rounded-lg border border-neutral-200 bg-white p-4">
      <h2 className="font-medium">Logo</h2>
      {mediaId ? (
        <div className="flex flex-wrap items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/media/${mediaId}`} alt="Trenutni logo" className="h-16 max-w-60 rounded border border-neutral-200 object-contain p-2" />
          <button
            type="button"
            disabled={removing}
            onClick={() => {
              if (window.confirm('Ukloniti logo? Sajt će prikazivati naziv salona.')) startTransition(() => remove());
            }}
            className="min-h-10 rounded-md border border-neutral-300 px-3 text-sm disabled:opacity-50"
          >
            Ukloni logo
          </button>
        </div>
      ) : (
        <p className="text-sm text-neutral-600">Nema logoa. U zaglavlju sajta stoji naziv salona.</p>
      )}
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          startTransition(() => save(data));
        }}
      >
        <label className="block text-sm font-medium">
          {mediaId ? 'Zameni logo' : 'Dodaj logo'} (PNG, JPEG ili WebP, do 2 MB)
          <input
            name="file"
            type="file"
            accept="image/png,image/jpeg,image/webp"
            required
            className="mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-base file:mr-3"
          />
          <span className="mt-1 block font-normal text-neutral-600">
            Najbolje PNG sa providnom pozadinom. Zaglavlje sajta je svetlo, pa beli logo neće da se vidi.
          </span>
        </label>
        <button type="submit" disabled={saving} className="min-h-11 rounded-md bg-neutral-900 px-4 font-medium text-white disabled:opacity-50">
          {saving ? 'Otpremanje…' : 'Sačuvaj logo'}
        </button>
      </form>
      {message && !message.ok && <p className="text-sm text-rose-700">{message.error}</p>}
      {message?.ok && <p className="text-sm text-emerald-700">{message.data.message}</p>}
    </section>
  );
}
