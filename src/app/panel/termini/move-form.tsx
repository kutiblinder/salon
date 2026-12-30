'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import type { LocationStaff } from '@/lib/panel/appointments';
import { AGREED_VIA, AGREED_VIA_LABELS, type AgreedVia } from '@/lib/panel/move-types';
import { loadMoveOptions, moveAppointmentTo, type SlotOption } from './actions';

const inputClass = 'mt-1 block w-full rounded-md border border-neutral-300 bg-white px-3 py-2 text-base';

interface Props {
  appointmentId: string;
  staffId: string;
  staffName: string;
  startsAt: string;
  /** Lokalni datum termina i najraniji datum za izbor */
  date: string;
  today: string;
  currentLabel: string;
  clientName: string;
  clientPhone: string | null;
  staff: LocationStaff[];
}

export function MoveForm(props: Props) {
  const router = useRouter();
  const [staffId, setStaffId] = useState(props.staff.some((s) => s.id === props.staffId) ? props.staffId : '');
  const [date, setDate] = useState(props.date < props.today ? props.today : props.date);
  const [start, setStart] = useState('');
  const [slots, setSlots] = useState<SlotOption[] | null>(null);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [via, setVia] = useState<AgreedVia>('phone');
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Svaka promena izbora ponistava saglasnost: klijent je pristao samo na ono sto mu je receno
  useEffect(() => {
    setSlots(null);
    setSlotsError(null);
    setStart('');
    setAgreed(false);
    if (!staffId || !date) return;
    let cancelled = false;
    loadMoveOptions(props.appointmentId, staffId, date).then((result) => {
      if (cancelled) return;
      if (result.ok) setSlots(result.data);
      else setSlotsError(result.error);
    });
    return () => {
      cancelled = true;
    };
  }, [props.appointmentId, staffId, date]);

  const newStaff = props.staff.find((s) => s.id === staffId);
  const staffChanged = Boolean(newStaff) && staffId !== props.staffId;
  const slotLabel = slots?.find((s) => s.start === start)?.label;
  const [y, m, d] = date.split('-').map(Number);
  const target = `${newStaff?.name ?? ''}, ${d}.${m}.${y}. u ${slotLabel ?? ''}`;

  function submit() {
    setError(null);
    startTransition(async () => {
      const result = await moveAppointmentTo({
        appointmentId: props.appointmentId,
        staffId,
        start,
        fromStaffId: props.staffId,
        fromStart: props.startsAt,
        clientAgreed: agreed,
        agreedVia: via,
      });
      if (!result.ok) return setError(result.error);
      const q = new URLSearchParams(window.location.search);
      q.set('lokacija', result.data.locationId);
      q.set('datum', result.data.date);
      q.set('termin', props.appointmentId);
      q.delete('radnik');
      router.push(`/panel/termini?${q}`);
    });
  }

  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <p className="text-sm text-neutral-600">Sada: {props.currentLabel}</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block text-sm font-medium">
          Radnik
          <select value={staffId} onChange={(e) => setStaffId(e.target.value)} className={inputClass} required>
            <option value="" disabled>
              Izaberite
            </option>
            {props.staff.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm font-medium">
          Datum
          <input type="date" value={date} min={props.today} onChange={(e) => setDate(e.target.value)} className={inputClass} required />
        </label>
        <label className="block text-sm font-medium">
          Novo vreme
          <select
            value={start}
            onChange={(e) => {
              setStart(e.target.value);
              setAgreed(false);
            }}
            className={inputClass}
            required
            disabled={!slots || slots.length === 0}
          >
            <option value="">
              {slotsError || !staffId ? '–' : slots === null ? 'Učitavanje…' : slots.length === 0 ? 'Nema slobodnih' : 'Izaberite'}
            </option>
            {slots?.map((s) => (
              <option key={s.start} value={s.start}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {slotsError && <p className="text-sm text-rose-700">{slotsError}</p>}

      <div role="alert" className="rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
        <p className="font-semibold">
          {staffChanged ? `Pažnja: menjate radnika (${props.staffName} → ${newStaff?.name})` : 'Prvo se dogovorite sa klijentom'}
        </p>
        <p className="mt-1">
          {staffChanged
            ? `${props.clientName} ima termin kod: ${props.staffName}. Pozovite i pitajte da li želi kod drugog radnika (${newStaff?.name}).`
            : `Pozovite klijenta (${props.clientName}) i pitajte da li mu novo vreme odgovara.`}{' '}
          Bez pristanka ne premeštajte termin.
        </p>
        {props.clientPhone ? (
          <a href={`tel:${props.clientPhone}`} className="mt-2 inline-block min-h-10 rounded-md border border-amber-500 bg-white px-3 py-2 font-medium">
            Pozovi {props.clientPhone}
          </a>
        ) : (
          <p className="mt-2">Nemate pristup broju telefona. Zamolite vlasnika ili menadžera da pozove.</p>
        )}
        {start && (
          <div className="mt-3 space-y-3 border-t border-amber-300 pt-3">
            <label className="block font-medium">
              Kako je klijent pristao
              <select value={via} onChange={(e) => setVia(e.target.value as AgreedVia)} className={inputClass}>
                {AGREED_VIA.map((v) => (
                  <option key={v} value={v}>
                    {AGREED_VIA_LABELS[v]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-start gap-3 font-medium">
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-0.5 size-5 shrink-0" />
              <span>Klijent je pristao na novi termin: {target}</span>
            </label>
          </div>
        )}
      </div>

      <button
        type="submit"
        disabled={pending || !start || !agreed}
        className="min-h-11 w-full rounded-md bg-neutral-900 px-4 font-medium text-white disabled:opacity-50 sm:w-auto"
      >
        {pending ? 'Premeštanje…' : 'Premesti termin'}
      </button>
      {error && <p className="text-sm text-rose-700">{error}</p>}
    </form>
  );
}
