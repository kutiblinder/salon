'use client';

import Link from 'next/link';
import { useState, useTransition } from 'react';
import type { ClientListItem } from '@/lib/panel/clients';
import { findClients } from './actions';

export function ClientSearch({ initial, pageSize }: { initial: ClientListItem[]; pageSize: number }) {
  const [items, setItems] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <form
        className="mt-4 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const query = String(new FormData(e.currentTarget).get('q') ?? '');
          setError(null);
          startTransition(async () => {
            const result = await findClients(query);
            if (result.ok) setItems(result.data);
            else setError(result.error);
          });
        }}
      >
        <input
          name="q"
          type="search"
          maxLength={100}
          autoComplete="off"
          aria-label="Ime ili telefon"
          placeholder="Ime ili telefon"
          className="min-h-11 w-full rounded-md border border-neutral-300 bg-white px-3 text-base"
        />
        <button type="submit" disabled={pending} className="min-h-11 rounded-md bg-neutral-900 px-4 font-medium text-white disabled:opacity-50">
          Traži
        </button>
      </form>
      {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
      {items.length === 0 ? (
        <p className="mt-6 text-sm text-neutral-600">Nema klijenata.</p>
      ) : (
        <ul className="mt-4 divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
          {items.map((c) => (
            <li key={c.phone}>
              <Link href={`/panel/klijenti/${c.appointmentId}`} className="flex flex-wrap justify-between gap-2 px-4 py-3 hover:bg-neutral-50">
                <span>
                  <span className="font-medium">{c.name}</span>
                  <span className="block text-sm text-neutral-600">{c.phone}</span>
                </span>
                <span className="text-sm text-neutral-600">Dolazaka: {c.visits}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {items.length >= pageSize && <p className="mt-3 text-sm text-neutral-500">Prikazano je {pageSize} klijenata. Suzite pretragu.</p>}
    </>
  );
}
