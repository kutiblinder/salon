'use client';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { BookingCatalog } from '@/lib/site/types';
import { formatDayLabel, formatPrice, formatTime } from '@/lib/panel/format';
import { DateCalendar } from './date-calendar';

const legendClass = 'site-heading text-[1.35rem]!';

/** Popodne pocinje u 12h; dan bez termina u nekom delu dana taj deo ne prikazuje. */
function groupSlots(slots: Slot[], timezone: string) {
  const items = slots.map((s) => ({ ...s, time: formatTime(new Date(s.start), timezone) }));
  return [
    { label: 'Pre podne', items: items.filter((s) => s.time < '12:00') },
    { label: 'Popodne', items: items.filter((s) => s.time >= '12:00') },
  ].filter((g) => g.items.length > 0);
}

type Slot = { start: string; staffIds: string[] };

function scrollTo(element: HTMLElement | null) {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  element?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'nearest' });
}

export function BookingForm({
  catalog,
  initialLocationId,
  initialServiceId,
  client,
}: {
  catalog: BookingCatalog;
  initialLocationId?: string;
  initialServiceId?: string;
  client: { name: string; email: string; phone: string | null } | null;
}) {
  const defaultLoc =
    catalog.locations.find((l) => l.id === initialLocationId)?.id ??
    (catalog.locations.length === 1 ? catalog.locations[0].id : '');
  const [locationId, setLocationId] = useState(defaultLoc);
  const offered = (locId: string, id: string | undefined) =>
    id && catalog.offers.some((o) => o.locationId === locId && o.serviceId === id) ? id : '';
  const [serviceId, setServiceId] = useState(offered(defaultLoc, initialServiceId));
  const [staffId, setStaffId] = useState('');
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState<Slot[] | null>(null);
  const [slotStart, setSlotStart] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ title: string; message: string; summary: string[]; manageUrl?: string } | null>(null);
  const slotsRef = useRef<HTMLDivElement>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const doneRef = useRef<HTMLDivElement>(null);
  const slotRequest = useRef(0);

  // Na telefonu je sledeci korak ispod ivice ekrana: posle izbora ga dovodimo u vidno polje
  const showSlots = slots !== null && !slotStart;
  useEffect(() => {
    if (showSlots) scrollTo(slotsRef.current);
  }, [showSlots]);
  useEffect(() => {
    if (slotStart) scrollTo(detailsRef.current);
  }, [slotStart]);
  useEffect(() => {
    if (done) {
      doneRef.current?.focus();
      scrollTo(doneRef.current);
    }
  }, [done]);

  const offers = useMemo(
    () => catalog.offers.filter((o) => o.locationId === locationId),
    [catalog.offers, locationId],
  );
  const staff = useMemo(
    () =>
      catalog.staff.filter((s) => s.locationId === locationId && s.serviceId === serviceId).filter(
        (s, i, all) => all.findIndex((x) => x.id === s.id) === i,
      ),
    [catalog.staff, locationId, serviceId],
  );
  const timezone = catalog.locations.find((l) => l.id === locationId)?.timezone ?? 'Europe/Belgrade';
  const offer = offers.find((o) => o.serviceId === serviceId);

  async function loadSlots(nextDate: string, nextStaffId = staffId) {
    if (!locationId || !serviceId || !nextDate) return;
    // Brza promena dana: vazi samo odgovor na poslednji zahtev
    const request = ++slotRequest.current;
    setLoading(true);
    setError(null);
    setSlots(null);
    setSlotStart('');
    try {
      const params = new URLSearchParams({ locationId, serviceId, date: nextDate });
      if (nextStaffId) params.set('staffId', nextStaffId);
      const res = await fetch(`/api/availability?${params}`);
      const data = (await res.json()) as { slots?: Slot[]; error?: string };
      if (request !== slotRequest.current) return;
      if (!res.ok) {
        setError('Nije moguće učitati termine. Pokušajte ponovo.');
        return;
      }
      setSlots(data.slots ?? []);
    } catch {
      if (request === slotRequest.current) setError('Nema veze sa serverom.');
    } finally {
      if (request === slotRequest.current) setLoading(false);
    }
  }

  const location = catalog.locations.find((l) => l.id === locationId);
  const summaryLines = [
    offer ? `${offer.name}, ${formatPrice(offer.price, offer.currency)}` : '',
    slotStart ? `${formatDayLabel(date)} u ${formatTime(new Date(slotStart), timezone)}` : '',
    [catalog.locations.length > 1 ? location?.name : '', staff.find((s) => s.id === staffId)?.name].filter(Boolean).join(', '),
  ].filter(Boolean);

  function resetFromService() {
    setStaffId('');
    setDate('');
    setSlots(null);
    setSlotStart('');
    setError(null);
  }

  async function submit(form: FormData) {
    if (!locationId || !serviceId || !slotStart) {
      setError('Izaberite lokaciju, uslugu i termin.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        locationId,
        serviceId,
        staffId: staffId || null,
        start: slotStart,
        note: String(form.get('note') ?? '') || undefined,
        guest: {
          name: form.get('name'),
          phone: form.get('phone'),
          email: client ? client.email : form.get('email'),
        },
      };
      if (!client) {
        body.privacyConsent = form.get('privacyConsent') === 'on';
      }
      const res = await fetch('/api/appointments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as {
        error?: string;
        message?: string;
        appointment?: { status: string };
        devManageUrl?: string;
      };
      if (!res.ok) {
        // Zauzet u medjuvremenu: osvezi slobodne termine, pa tek onda prikazi poruku
        if (res.status === 409) await loadSlots(date);
        setError(data.message ?? 'Zakazivanje nije uspelo. Osvežite stranicu i pokušajte ponovo.');
        return;
      }
      setDone({
        ...(data.appointment?.status === 'pending'
          ? {
              title: 'Potvrdite termin iz emaila',
              message: 'Termin je rezervisan sat vremena. Otvorite link koji smo vam poslali, inače se termin oslobađa.',
            }
          : {
              title: 'Termin je zakazan',
              message: client
                ? 'Vidimo se! Potvrdu šaljemo na email, a termin možete da otkažete u svom nalogu.'
                : 'Vidimo se! Potvrdu i link za otkazivanje šaljemo na email.',
            }),
        summary: summaryLines,
        manageUrl: data.devManageUrl,
      });
    } catch {
      setError('Nema veze sa serverom.');
    } finally {
      setLoading(false);
    }
  }

  if (done) {
    return (
      <div ref={doneRef} tabIndex={-1} role="status" className="scroll-mt-4 rounded-md border border-(--site-line) bg-white p-5">
        <h2 className="site-heading">{done.title}</h2>
        <ul className="mt-3 space-y-1 text-lg">
          {done.summary.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="site-muted mt-3">{done.message}</p>
        <p className="mt-5 flex flex-wrap gap-2">
          {client && (
            <a href="/nalog" className="site-btn">
              Moji termini
            </a>
          )}
          {done.manageUrl && (
            <a href={done.manageUrl} className="site-btn-outline">
              Otvori stranicu termina
            </a>
          )}
        </p>
      </div>
    );
  }

  return (
    <form
      className="space-y-9"
      onSubmit={(e) => {
        e.preventDefault();
        submit(new FormData(e.currentTarget));
      }}
    >
      {catalog.locations.length > 1 && (
        <fieldset>
          <legend className={legendClass}>Objekat</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {catalog.locations.map((l) => (
              <button
                key={l.id}
                type="button"
                aria-pressed={l.id === locationId}
                className="site-choice"
                onClick={() => {
                  // Usluga sa cenovnika ili vec izabrana ostaje ako je ima i u novom objektu
                  setServiceId(offered(l.id, serviceId || initialServiceId));
                  setLocationId(l.id);
                  resetFromService();
                }}
              >
                {l.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {locationId && (
        <fieldset>
          <legend className={legendClass}>Usluga</legend>
          {offer ? (
            <div className="mt-3 flex items-center justify-between gap-4 rounded-md border border-(--site-line) bg-white px-4 py-3">
              <ServiceLabel offer={offer} />
              <button
                type="button"
                className="site-link min-h-11 shrink-0"
                onClick={() => {
                  setServiceId('');
                  resetFromService();
                }}
              >
                Promeni
              </button>
            </div>
          ) : (
            <ul className="mt-3 space-y-2">
              {offers.map((o) => (
                <li key={o.serviceId}>
                  <button
                    type="button"
                    className="site-choice w-full py-3!"
                    onClick={() => {
                      setServiceId(o.serviceId);
                      resetFromService();
                    }}
                  >
                    <ServiceLabel offer={o} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      )}

      {offer && staff.length === 0 && (
        <p className="site-muted">Ovu uslugu trenutno niko ne radi u ovom objektu. Izaberite drugu.</p>
      )}

      {offer && staff.length > 0 && (
        <fieldset>
          <legend className={legendClass}>Kod koga</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {[{ id: '', name: 'Bilo ko slobodan' }, ...staff].map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={staffId === s.id}
                className="site-choice"
                onClick={() => {
                  setStaffId(s.id);
                  if (date) loadSlots(date, s.id);
                }}
              >
                {s.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {offer && staff.length > 0 && (
        <DateCalendar
          key={`${locationId}-${serviceId}-${staffId}`}
          locationId={locationId}
          serviceId={serviceId}
          staffId={staffId}
          timezone={timezone}
          value={date}
          onChange={(next) => {
            setDate(next);
            if (next) loadSlots(next);
            else {
              setSlots(null);
              setSlotStart('');
            }
          }}
        />
      )}

      <div ref={slotsRef} className="scroll-my-4" aria-live="polite">
        {loading && !slotStart && <p className="site-muted">Učitavanje termina…</p>}
        {slots && slots.length === 0 && <p className="site-muted">Nema slobodnih termina tog dana. Izaberite drugi dan.</p>}
        {slots && slots.length > 0 && (
          <fieldset>
            <legend className={legendClass}>Vreme</legend>
            <p className="site-muted mt-1">{formatDayLabel(date)}</p>
            {groupSlots(slots, timezone).map((g) => (
              <div key={g.label} className="mt-3">
                <p className="text-[0.95rem] font-semibold">{g.label}</p>
                <div className="mt-1.5 grid grid-cols-4 gap-2 sm:grid-cols-6">
                  {g.items.map((s) => (
                    <button
                      key={s.start}
                      type="button"
                      aria-pressed={slotStart === s.start}
                      className="site-choice px-1! text-center! tabular-nums"
                      onClick={() => setSlotStart(s.start)}
                    >
                      {s.time}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </fieldset>
        )}
      </div>

      {slotStart && (
        <section ref={detailsRef} className="scroll-mt-4 space-y-4 rounded-md border border-(--site-line) bg-white p-4 sm:p-5">
          <h2 className={legendClass}>Vaši podaci</h2>
          <ul className="rounded-md bg-(--site-tint) px-4 py-3">
            {summaryLines.map((line, i) => (
              <li key={line} className={i === 0 ? 'font-semibold' : ''}>
                {line}
              </li>
            ))}
          </ul>
          {client && <p className="site-muted">Zakazujete kao {client.email}. Termin je odmah potvrđen.</p>}
          <Field label="Ime i prezime">
            <input name="name" className="site-input" required maxLength={100} autoComplete="name" defaultValue={client?.name ?? ''} />
          </Field>
          <Field label="Telefon">
            <input
              name="phone"
              type="tel"
              className="site-input"
              required
              autoComplete="tel"
              defaultValue={client?.phone ?? ''}
            />
          </Field>
          {!client && (
            <Field label="Email (za potvrdu i otkazivanje)">
              <input name="email" type="email" className="site-input" required autoComplete="email" />
            </Field>
          )}
          <Field label="Napomena (opciono)">
            <input name="note" className="site-input" maxLength={500} />
          </Field>
          {!client && (
            <label className="flex items-start gap-3">
              <input type="checkbox" name="privacyConsent" className="mt-0.5 size-5 shrink-0" required />
              <span>
                Slažem se sa{' '}
                <a href="/privatnost" target="_blank" className="site-link">
                  politikom privatnosti
                </a>{' '}
                (obrada podataka radi zakazivanja).
              </span>
            </label>
          )}
          <button type="submit" disabled={loading} className="site-btn w-full">
            {loading ? 'Slanje…' : 'Zakaži termin'}
          </button>
        </section>
      )}
      {error && (
        <p role="alert" className="font-medium text-rose-800">
          {error}
        </p>
      )}
    </form>
  );
}

function ServiceLabel({ offer }: { offer: BookingCatalog['offers'][number] }) {
  return (
    <span className="block">
      <span className="font-semibold">{offer.name}</span>
      <span className="site-muted block text-[0.95rem]">
        {offer.durationMin} min · {formatPrice(offer.price, offer.currency)}
      </span>
    </span>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block font-medium">
      {label}
      {children}
    </label>
  );
}
