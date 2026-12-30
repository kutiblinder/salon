import Link from 'next/link';
import { redirect } from 'next/navigation';
import { availableActions } from '@/lib/appointments/status';
import { addDays, localDateOf } from '@/lib/availability/time';
import { loadStaffDays, scheduleWarning } from '@/lib/panel/calendar';
import { hoursLabel } from '@/lib/hours/special';
import { isMovable } from '@/lib/panel/move';
import { AGREED_VIA_LABELS } from '@/lib/panel/move-types';
import { isDate } from '@/lib/panel/schedule';
import { panelQuery, requirePanel } from '@/lib/panel/context';
import {
  loadDayAppointments,
  loadLocationServices,
  loadLocationStaff,
  type DayAppointment,
  type LocationStaff,
} from '@/lib/panel/appointments';
import { STATUS_LABELS, STATUS_STYLES, formatDayLabel, formatLocalDateTime, formatPrice, formatTime } from '@/lib/panel/format';
import { DayCalendar } from './day-calendar';
import { MoveForm } from './move-form';
import { NewAppointmentForm } from './new-appointment-form';
import { StatusActions } from './status-actions';

export const metadata = { title: 'Termini' };

export default async function AppointmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ lokacija?: string; datum?: string; radnik?: string; prikaz?: string; termin?: string }>;
}) {
  const ctx = await requirePanel();
  const params = await searchParams;

  const locations = ctx.locationsFor('appointments.manage');
  if (locations.length === 0) redirect('/panel');
  const location = locations.find((l) => l.id === params.lokacija) ?? locations[0];

  const nowMs = Date.now();
  const today = localDateOf(nowMs, location.timezone);
  const date = isDate(params.datum) ? params.datum : today;

  const { appointments, staff, services, days } = await panelQuery(ctx, async (client) => {
    const staff = await loadLocationStaff(client, ctx.organizationId, location.id);
    return {
      appointments: await loadDayAppointments(client, ctx, location, date),
      staff,
      services: await loadLocationServices(client, ctx.organizationId, location.id),
      days: await loadStaffDays(client, location, date, staff.map((s) => s.id)),
    };
  });

  const period = [...days.values()][0]?.period ?? null;
  const allowAnyStaff = ctx.canAll('appointments.manage', location.id);
  const bookableStaff = staff.filter((s) => ctx.can('appointments.manage', { locationId: location.id, staffId: s.id }));
  const staffFilter = bookableStaff.find((s) => s.id === params.radnik)?.id ?? '';
  const visibleStaff = staffFilter ? bookableStaff.filter((s) => s.id === staffFilter) : bookableStaff;
  const showStaffName = visibleStaff.length > 1 || Boolean(staffFilter);
  // Kolone po radniku: svi koje nalog vidi + radnici koji vise nisu na lokaciji a imaju termin
  const columns = visibleStaff.map((s) => ({ ...s, items: appointments.filter((a) => a.staffId === s.id) }));
  const orphan = appointments.filter(
    (a) => !staffFilter && !bookableStaff.some((s) => s.id === a.staffId),
  );
  const showStaff = showStaffName || orphan.length > 0;
  if (orphan.length > 0) columns.push({ id: 'other', name: 'Ostali', items: orphan });

  const listView = params.prikaz === 'lista';
  const href = (d: string, opts: { list?: boolean; appointmentId?: string } = {}) => {
    const q = new URLSearchParams({ lokacija: location.id, datum: d });
    if (staffFilter) q.set('radnik', staffFilter);
    if (opts.list ?? listView) q.set('prikaz', 'lista');
    if (opts.appointmentId) q.set('termin', opts.appointmentId);
    return `/panel/termini?${q}`;
  };
  const visibleAppointments = staffFilter ? appointments.filter((a) => a.staffId === staffFilter) : appointments;
  const warnings = new Map(
    visibleAppointments.flatMap((a) => {
      const text = scheduleWarning(a, days.get(a.staffId), location.timezone, nowMs);
      return text ? [[a.id, text] as const] : [];
    }),
  );
  const cancelled = visibleAppointments.filter((a) => a.status === 'cancelled_by_client' || a.status === 'cancelled_by_salon').length;
  const selected = visibleAppointments.find((a) => a.id === params.termin) ?? null;
  const card = (a: DayAppointment) => (
    <AppointmentCard
      key={a.id}
      appointment={a}
      timezone={location.timezone}
      nowMs={nowMs}
      date={date}
      today={today}
      staff={bookableStaff}
      warning={warnings.get(a.id) ?? null}
      showStaffName={showStaff || a.id === selected?.id}
      highlighted={a.id === selected?.id}
    />
  );
  const active = visibleAppointments.filter((a) => a.status === 'pending' || a.status === 'confirmed').length;

  return (
    <main>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Termini</h1>
          <p className="mt-1 text-neutral-600">
            {formatDayLabel(date)}
            {date === today && ' (danas)'}
          </p>
        </div>
        <form className="flex flex-wrap items-end gap-2" action="/panel/termini" method="get">
          {locations.length > 1 ? (
            <select name="lokacija" defaultValue={location.id} className="rounded-md border border-neutral-300 px-3 py-2">
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          ) : (
            <input type="hidden" name="lokacija" value={location.id} />
          )}
          <input type="date" name="datum" defaultValue={date} className="rounded-md border border-neutral-300 px-3 py-2" />
          {bookableStaff.length > 1 && (
            <select name="radnik" defaultValue={staffFilter} className="rounded-md border border-neutral-300 px-3 py-2">
              <option value="">Svi zaposleni</option>
              {bookableStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          {listView && <input type="hidden" name="prikaz" value="lista" />}
          <button type="submit" className="rounded-md border border-neutral-300 bg-white px-3 py-2 text-sm font-medium">
            Prikaži
          </button>
        </form>
      </div>

      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        <Link href={href(addDays(date, -1))} className="rounded-md border border-neutral-300 bg-white px-3 py-2">
          ← Prethodni
        </Link>
        <Link href={href(today)} className="rounded-md border border-neutral-300 bg-white px-3 py-2">
          Danas
        </Link>
        <Link href={href(addDays(date, 1))} className="rounded-md border border-neutral-300 bg-white px-3 py-2">
          Sledeći →
        </Link>
        <Link href={href(date, { list: !listView })} className="rounded-md border border-neutral-300 bg-white px-3 py-2 font-medium">
          {listView ? 'Prikaži kalendar' : 'Prikaži listu'}
        </Link>
      </div>

      {period && (
        <p className="mt-4 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <span className="font-semibold">Posebno radno vreme: {hoursLabel(period.hours)}</span>
          {period.note && ` · ${period.note}`}
          {' · '}
          <Link href="/panel/radno-vreme" className="underline">
            Radno vreme
          </Link>
        </p>
      )}

      <p className="mt-4 text-sm text-neutral-600">
        {locations.length > 1 && `${location.name} · `}Aktivnih termina: {active}
        {cancelled > 0 && ` · Otkazanih: ${cancelled}`}
      </p>

      {warnings.size > 0 && (
        <div role="alert" className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">Termini koji traže dogovor sa klijentom: {warnings.size}</p>
          <p className="mt-1">Pozovite klijenta i pitajte da li želi drugo vreme ili drugog radnika, pa premestite termin.</p>
          <ul className="mt-2 space-y-1">
            {visibleAppointments
              .filter((a) => warnings.has(a.id))
              .map((a) => (
                <li key={a.id}>
                  <Link href={`${href(date, { appointmentId: a.id })}#termin-${a.id}`} className="font-medium underline">
                    {formatTime(a.startsAt, location.timezone)} {a.clientName}, kod: {a.staffName}
                  </Link>
                  {' – '}
                  {warnings.get(a.id)}
                </li>
              ))}
          </ul>
        </div>
      )}

      {!listView && selected && <ul className="mt-4">{card(selected)}</ul>}
      {!listView && (
        <DayCalendar
          columns={columns}
          days={days}
          warnings={warnings}
          date={date}
          timezone={location.timezone}
          nowMs={nowMs}
          selectedId={selected?.id ?? null}
          hrefFor={(id) => `${href(date, { appointmentId: id })}#termin-${id}`}
        />
      )}

      {listView && <div className="mt-4 grid gap-6 md:grid-cols-2">
        {columns.map((col) => (
          <section key={col.id}>
            <h2 className="font-medium">{col.name}</h2>
            {col.items.length === 0 ? (
              <p className="mt-2 rounded-lg border border-dashed border-neutral-300 p-4 text-sm text-neutral-500">
                Nema termina.
              </p>
            ) : (
              <ul className="mt-2 space-y-3">
                {col.items.map(card)}
              </ul>
            )}
          </section>
        ))}
      </div>}

      <details className="mt-8 rounded-lg border border-neutral-200 bg-white p-4" open={appointments.length === 0 && listView}>
        <summary className="cursor-pointer font-medium">Novi termin (telefonom ili lično)</summary>
        <p className="mt-1 text-sm text-neutral-600">Termin koji unese salon je odmah potvrđen.</p>
        <div className="mt-4">
          <NewAppointmentForm
            key={`${location.id}-${date}`}
            locationId={location.id}
            initialDate={date < today ? today : date}
            services={services}
            staff={bookableStaff}
            allowAnyStaff={allowAnyStaff}
          />
        </div>
      </details>
    </main>
  );
}

function AppointmentCard({
  appointment: a,
  timezone,
  nowMs,
  showStaffName,
  date,
  today,
  staff,
  warning,
  highlighted,
}: {
  appointment: DayAppointment;
  timezone: string;
  nowMs: number;
  showStaffName: boolean;
  date: string;
  today: string;
  staff: LocationStaff[];
  warning: string | null;
  highlighted: boolean;
}) {
  const inactive = a.status !== 'pending' && a.status !== 'confirmed';
  return (
    <li
      id={`termin-${a.id}`}
      className={`scroll-mt-4 rounded-lg border bg-white p-4 ${highlighted ? 'border-neutral-900' : 'border-neutral-200'} ${inactive ? 'opacity-70' : ''}`}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-lg font-semibold tabular-nums">
          {formatTime(a.startsAt, timezone)}–{formatTime(a.endsAt, timezone)}
        </p>
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[a.status]}`}>
          {STATUS_LABELS[a.status]}
        </span>
      </div>
      <p className="mt-1">
        {showStaffName ? `kod ${a.staffName} · ` : ''}
        {a.serviceName} · {a.durationMin} min · {formatPrice(a.price)}
      </p>
      <p className="mt-2 font-medium">{a.clientName}</p>
      {a.clientPhone && (
        <a href={`tel:${a.clientPhone}`} className="text-sm text-neutral-700 underline">
          {a.clientPhone}
        </a>
      )}
      {a.clientPhone && (
        <Link href={`/panel/klijenti/${a.id}`} className="ml-3 text-sm text-neutral-700 underline">
          Karton klijenta
        </Link>
      )}
      {warning && (
        <p role="alert" className="mt-2 rounded-md border border-amber-400 bg-amber-50 p-2 text-sm text-amber-950">
          <strong>{warning}.</strong> Pozovite klijenta i dogovorite drugo vreme ili drugog radnika.
        </p>
      )}
      {a.lastMove && (
        <p className="mt-2 text-sm text-neutral-600">
          Premešteno. Ranije: {formatLocalDateTime(a.lastMove.oldStartsAt, timezone)}, kod: {a.lastMove.oldStaffName}. Klijent je pristao{' '}
          {AGREED_VIA_LABELS[a.lastMove.agreedVia]}
          {a.lastMove.movedBy ? ` (potvrdu uneo nalog: ${a.lastMove.movedBy}, ${formatLocalDateTime(a.lastMove.movedAt, timezone)})` : ''}.
        </p>
      )}
      {a.clientNote && <p className="mt-1 text-sm text-neutral-600">Napomena: {a.clientNote}</p>}
      {a.enteredBySalon && <p className="mt-1 text-xs text-neutral-500">Uneo salon</p>}
      {a.status === 'pending' && (
        <p className="mt-2 text-sm text-amber-900">
          Gost još nije potvrdio emailom. Ako ne potvrdi u roku od sat vremena, termin se oslobađa.
        </p>
      )}
      <StatusActions appointmentId={a.id} status={a.status} actions={availableActions(a.status, a.startsAt.getTime(), nowMs)} />
      {isMovable(a.status, a.endsAt.getTime(), nowMs) && (
        <details className="mt-3 border-t border-neutral-200 pt-3">
          <summary className="cursor-pointer text-sm font-medium">Premesti termin</summary>
          <MoveForm
            key={`${a.staffId}-${a.startsAt.getTime()}`}
            appointmentId={a.id}
            staffId={a.staffId}
            staffName={a.staffName}
            startsAt={a.startsAt.toISOString()}
            date={date}
            today={today}
            currentLabel={`${formatLocalDateTime(a.startsAt.toISOString(), timezone)}, kod: ${a.staffName}`}
            clientName={a.clientName}
            clientPhone={a.clientPhone}
            staff={staff}
          />
        </details>
      )}
    </li>
  );
}
