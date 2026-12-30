'use client';

import { useState, useTransition } from 'react';
import { removeNote, saveNote } from '../actions';

export interface NoteView {
  id: string;
  body: string;
  meta: string;
  canDelete: boolean;
}

export function ClientNotes({ appointmentId, notes, maxLength }: { appointmentId: string; notes: NoteView[]; maxLength: number }) {
  const [body, setBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  return (
    <>
      <ul className="mt-3 space-y-2">
        {notes.map((n) => (
          <li key={n.id} className="rounded-lg border border-neutral-200 bg-white p-3">
            <p className="whitespace-pre-line">{n.body}</p>
            <div className="mt-1 flex items-center justify-between gap-2 text-xs text-neutral-500">
              <span>{n.meta}</span>
              {n.canDelete && (
                <button
                  type="button"
                  disabled={pending}
                  className="min-h-10 px-2 underline disabled:opacity-50"
                  onClick={() => {
                    if (!window.confirm('Obrisati ovu belešku?')) return;
                    setError(null);
                    startTransition(async () => {
                      const result = await removeNote(n.id);
                      if (!result.ok) setError(result.error);
                    });
                  }}
                >
                  Obriši
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      <form
        className="mt-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          startTransition(async () => {
            const result = await saveNote(appointmentId, body);
            if (result.ok) setBody('');
            else setError(result.error);
          });
        }}
      >
        <label className="block text-sm font-medium">
          Nova beleška
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            maxLength={maxLength}
            rows={3}
            required
            className="mt-1 block w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-base"
          />
        </label>
        <p className="mt-1 text-xs text-neutral-500">
          Upisujte samo ono što je potrebno za uslugu (npr. boja, alergija). Klijent ima pravo da zatraži uvid i brisanje.
        </p>
        <button type="submit" disabled={pending} className="mt-2 min-h-11 rounded-md bg-neutral-900 px-4 font-medium text-white disabled:opacity-50">
          Sačuvaj belešku
        </button>
        {error && <p className="mt-2 text-sm text-rose-700">{error}</p>}
      </form>
    </>
  );
}
