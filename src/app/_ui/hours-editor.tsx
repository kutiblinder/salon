'use client';

import Link from 'next/link';
import { startTransition, useActionState, useState } from 'react';
import { capitalize, formatPeriod, hoursLabel } from '@/lib/hours/special';
import { NOTICE_MAX, PERIOD_NOTE_MAX, type HoursConflict, type HoursLocation, type NoticeRow, type PeriodRow } from '@/lib/hours/types';
import { ConflictList } from './conflict-list';

type Result<T> = { ok: true; data: T } | { ok: false; error: string };
/** conflicts: radno vreme NIJE sacuvano, ima termina van njega */
export type PeriodFormState = Result<{ message: string; conflicts?: HoursConflict[] }> | null;
export type NoticeFormState = Result<{ message: string }> | null;

export interface HoursActions {
  savePeriod: (prev: PeriodFormState, form: FormData) => Promise<PeriodFormState>;
  removePeriod: (id: string) => Promise<Result<undefined>>;
  saveNotice: (prev: NoticeFormState, form: FormData) => Promise<NoticeFormState>;
  removeNotice: (id: string) => Promise<Result<undefined>>;
}

const inputClass = 'mt-1 block w-full rounded-md border border-neutral-300 px-3 py-2 text-base';
const removeClass = 'min-h-10 rounded-md border border-neutral-300 px-3 text-sm';
const submitClass = 'min-h-11 rounded-md bg-neutral-900 px-4 font-medium text-white disabled:opacity-50';
const itemClass = 'flex flex-wrap items-center justify-between gap-2 rounded-lg border border-neutral-200 bg-white px-3 py-3';

export function HoursEditor({
  locations,
  showLocation,
  wholeSalon,
  periods,
  notices,
  today,
  inPanel,
  actions,
}: {
  /** Objekti kojima nalog sme da menja radno vreme */
  locations: HoursLocation[];
  showLocation: boolean;
  wholeSalon: boolean;
  periods: PeriodRow[];
  notices: NoticeRow[];
  today: string;
  /** Panel salona (linkovi ka terminima i smenama) ili admin platforme */
  inPanel: boolean;
  actions: HoursActions;
}) {
  const [error, setError] = useState<string | null>(null);
  const remove = (question: string, run: () => Promise<Result<undefined>>) => {
    if (!window.confirm(question)) return;
    setError(null);
    startTransition(async () => {
      const result = await run();
      if (!result.ok) setError(result.error);
    });
  };

  return (
    <div className="space-y-10">
      {error && (
        <p role="alert" className="text-sm text-rose-700">
          {error}
        </p>
      )}
      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Posebno radno vreme</h2>
          <p className="mt-1 text-sm text-neutral-600">
            Praznici, skraćeno i sezonsko radno vreme. Klijenti ne mogu da zakažu van njega, a na početnoj strani sajta se vidi
            30 dana unapred.
          </p>
        </div>
        {periods.length === 0 ? (
          <p className="text-sm text-neutral-600">Nema najavljenih izmena. Važi redovno radno vreme.</p>
        ) : (
          <ul className="space-y-2">
            {periods.map((p) => (
              <li key={p.id} className={itemClass}>
                <p className="text-sm">
                  <span className="font-medium">{capitalize(formatPeriod(p.from, p.to, true))}</span>
                  {` · ${hoursLabel(p.hours)}`}
                  {p.includeClosedDays && ', i danima kad je inače zatvoreno'}
                  {p.note && ` · ${p.note}`}
                  {showLocation && ` · ${p.locationName}`}
                </p>
                {p.canManage && (
                  <button
                    type="button"
                    className={removeClass}
                    onClick={() =>
                      remove('Obrisati ovaj unos? Tih dana će opet važiti redovno radno vreme.', () => actions.removePeriod(p.id))
                    }
                  >
                    Obriši
                  </button>
                )}
                {p.conflicts.length > 0 && (
                  <div role="alert" className="w-full rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
                    <p className="font-semibold">Zakazani termini van ovog radnog vremena: {p.conflicts.length}</p>
                    <p>Pozovite klijente i dogovorite drugo vreme.</p>
                    <ConflictList conflicts={p.conflicts} linkToPanel={inPanel} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {locations.length > 0 && <PeriodForm locations={locations} today={today} inPanel={inPanel} action={actions.savePeriod} />}
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Napomene na početnoj</h2>
          <p className="mt-1 text-sm text-neutral-600">
            Obaveštenje na vrhu početne strane i strane za zakazivanje, vidljivo čim ga objavite. Za neradne dane koristite
            posebno radno vreme: napomena ne zatvara termine.
          </p>
        </div>
        {notices.length === 0 ? (
          <p className="text-sm text-neutral-600">Nema napomena na sajtu.</p>
        ) : (
          <ul className="space-y-2">
            {notices.map((n) => (
              <li key={n.id} className={itemClass}>
                <div className="min-w-0 flex-1 text-sm">
                  <p className="whitespace-pre-line break-words">{n.body}</p>
                  <p className="mt-1 text-neutral-600">
                    {n.from > today ? `Pojavljuje se: ${formatPeriod(n.from, n.from, true)}` : 'Na sajtu je'}
                    {n.to ? `, poslednji dan: ${formatPeriod(n.to, n.to, true)}` : ', dok je ne sklonite'}
                    {n.locationName && ` · ${n.locationName}`}
                  </p>
                </div>
                {n.canManage && (
                  <button
                    type="button"
                    className={removeClass}
                    onClick={() => remove('Skloniti ovu napomenu sa sajta?', () => actions.removeNotice(n.id))}
                  >
                    Skloni
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {locations.length > 0 && <NoticeForm locations={locations} wholeSalon={wholeSalon} today={today} action={actions.saveNotice} />}
      </section>
    </div>
  );
}

/** Uspesno cuvanje prazni formu (nov key), da se isti unos ne posalje dvaput. */
function useFormAction<S extends { ok: boolean; data?: { message: string } } | null>(
  action: (prev: S, form: FormData) => Promise<S>,
) {
  const [formKey, setFormKey] = useState(0);
  const [state, formAction, pending] = useActionState<S | null, FormData>(async (prev, form) => {
    const next = await action(prev as S, form);
    if (next?.ok && next.data?.message) setFormKey((k) => k + 1);
    return next;
  }, null);
  const submit = (form: HTMLFormElement) => {
    const data = new FormData(form);
    startTransition(() => formAction(data));
  };
  return { state, submit, pending, formKey };
}

function PeriodForm({
  locations,
  today,
  inPanel,
  action,
}: {
  locations: HoursLocation[];
  today: string;
  inPanel: boolean;
  action: HoursActions['savePeriod'];
}) {
  const { state, submit, pending, formKey } = useFormAction<PeriodFormState>(action);
  const [kind, setKind] = useState<'closed' | 'hours'>('closed');
  const [dismissed, setDismissed] = useState<PeriodFormState>(null);
  // Upozorenje vazi samo za podatke za koje je dobijeno; svaka izmena forme ga sklanja
  const warning = state?.ok && state !== dismissed ? (state.data.conflicts ?? []) : [];

  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <h3 className="font-medium">Nova izmena radnog vremena</h3>
      <form
        key={formKey}
        className="mt-4 grid gap-4 sm:grid-cols-2"
        onChange={() => setDismissed(state)}
        onSubmit={(e) => {
          e.preventDefault();
          submit(e.currentTarget);
        }}
      >
        {locations.length === 1 ? (
          <input type="hidden" name="locationId" value={locations[0].id} />
        ) : (
          <fieldset className="sm:col-span-2">
            <legend className="text-sm font-medium">Objekti</legend>
            <div className="mt-1 flex flex-wrap gap-x-5">
              {locations.map((l) => (
                <label key={l.id} className="flex min-h-11 items-center gap-2">
                  <input type="checkbox" name="locationId" value={l.id} defaultChecked className="size-5" />
                  {l.name}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        <fieldset className="sm:col-span-2">
          <legend className="text-sm font-medium">Tih dana</legend>
          <div className="mt-1 flex flex-wrap gap-x-5">
            {(['closed', 'hours'] as const).map((k) => (
              <label key={k} className="flex min-h-11 items-center gap-2">
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="size-5" />
                {k === 'closed' ? 'Ne radimo' : 'Radimo u drugo vreme'}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="block text-sm font-medium">
          Od datuma
          <input name="fromDate" type="date" min={today} className={inputClass} required />
        </label>
        <label className="block text-sm font-medium">
          Do datuma (prazno = samo taj dan)
          <input name="toDate" type="date" min={today} className={inputClass} />
        </label>
        {kind === 'hours' && (
          <>
            <label className="block text-sm font-medium">
              Radimo od
              <input name="opensAt" type="time" className={inputClass} required />
            </label>
            <label className="block text-sm font-medium">
              Radimo do
              <input name="closesAt" type="time" className={inputClass} required />
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name="includeClosedDays" className="size-5 shrink-0" />
              Radimo i danima kad je inače zatvoreno (npr. radna nedelja)
            </label>
            <p className="rounded-md border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 sm:col-span-2">
              Ako radite duže ili danima kad je inače zatvoreno, unesite radnicima i smene za te dane
              {inPanel ? (
                <>
                  {' na stranici '}
                  <Link href="/panel/smene" className="font-medium underline">
                    Smene
                  </Link>
                </>
              ) : (
                ' u panelu salona, na stranici Smene'
              )}
              . Bez njih klijenti neće videti dodatne termine.
            </p>
          </>
        )}
        <label className="block text-sm font-medium sm:col-span-2">
          Razlog, vidi se na sajtu (opciono)
          <input name="note" className={inputClass} maxLength={PERIOD_NOTE_MAX} placeholder="npr. Božić" autoComplete="off" />
        </label>
        {warning.length > 0 && (
          <div role="alert" className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950 sm:col-span-2">
            <p className="font-semibold">Radno vreme još nije sačuvano. Zakazani termini van njega: {warning.length}</p>
            <p className="mt-1">
              Termini se ne otkazuju sami. Pozovite svakog klijenta, dogovorite drugo vreme, pa premestite ili otkažite termin.
            </p>
            <ConflictList conflicts={warning} linkToPanel={inPanel} />
            {warning.map((c) => (
              <input key={c.id} type="hidden" name="acknowledged" value={c.id} />
            ))}
          </div>
        )}
        <div className="sm:col-span-2">
          <button type="submit" disabled={pending} className={submitClass}>
            {pending ? 'Čuvanje…' : warning.length > 0 ? 'Sačuvaj ipak, pozvaću klijente' : 'Sačuvaj radno vreme'}
          </button>
        </div>
      </form>
      <FormMessage state={state} />
    </div>
  );
}

function NoticeForm({
  locations,
  wholeSalon,
  today,
  action,
}: {
  locations: HoursLocation[];
  wholeSalon: boolean;
  today: string;
  action: HoursActions['saveNotice'];
}) {
  const { state, submit, pending, formKey } = useFormAction<NoticeFormState>(action);
  return (
    <div className="rounded-lg border border-neutral-200 bg-white p-4">
      <h3 className="font-medium">Nova napomena</h3>
      <form
        key={formKey}
        className="mt-4 grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          submit(e.currentTarget);
        }}
      >
        <label className="block text-sm font-medium sm:col-span-2">
          Tekst
          <textarea
            name="body"
            rows={3}
            maxLength={NOTICE_MAX}
            required
            className={inputClass}
            placeholder="npr. Kartično plaćanje danas ne radi, ponesite gotovinu."
          />
        </label>
        <label className="block text-sm font-medium">
          Od datuma (prazno = odmah)
          <input name="fromDate" type="date" min={today} className={inputClass} />
        </label>
        <label className="block text-sm font-medium">
          Poslednji dan (prazno = dok je ne sklonite)
          <input name="toDate" type="date" min={today} className={inputClass} />
        </label>
        {wholeSalon && locations.length === 1 ? null : (
          <label className="block text-sm font-medium sm:col-span-2">
            Važi za
            <select name="locationId" className={inputClass}>
              {wholeSalon && <option value="">Ceo salon</option>}
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="sm:col-span-2">
          <button type="submit" disabled={pending} className={submitClass}>
            {pending ? 'Objavljivanje…' : 'Objavi napomenu'}
          </button>
        </div>
      </form>
      <FormMessage state={state} />
    </div>
  );
}

function FormMessage({ state }: { state: PeriodFormState | NoticeFormState }) {
  if (!state) return null;
  if (!state.ok) {
    return (
      <p role="alert" className="mt-2 text-sm text-rose-700">
        {state.error}
      </p>
    );
  }
  return state.data.message ? (
    <p role="status" className="mt-2 text-sm text-emerald-700">
      {state.data.message}
    </p>
  ) : null;
}
