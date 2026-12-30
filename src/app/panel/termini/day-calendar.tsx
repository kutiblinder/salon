import Link from 'next/link';
import type { DayAppointment } from '@/lib/panel/appointments';
import { assignLanes, calendarRange, minuteOfDay, type StaffDay } from '@/lib/panel/calendar';
import { hmToMinutes } from '@/lib/availability/time';
import { formatTime } from '@/lib/panel/format';
import { TIME_OFF_LABELS } from '@/lib/panel/time-off-types';

const PX_PER_MIN = 1.5;

const BLOCK_STYLES: Record<string, string> = {
  pending: 'border-amber-400 bg-amber-100 text-amber-950',
  confirmed: 'border-emerald-500 bg-emerald-100 text-emerald-950',
  completed: 'border-sky-400 bg-sky-100 text-sky-950',
  no_show: 'border-rose-400 bg-rose-100 text-rose-950',
};

export interface CalendarColumn {
  id: string;
  name: string;
  items: DayAppointment[];
}

/** Dan po satima, kolona po radniku. Otkazani termini su samo u listi (vreme im je slobodno). */
export function DayCalendar({
  columns,
  days,
  warnings,
  date,
  timezone,
  nowMs,
  selectedId,
  hrefFor,
}: {
  columns: CalendarColumn[];
  days: Map<string, StaffDay>;
  warnings: Map<string, string>;
  date: string;
  timezone: string;
  nowMs: number;
  selectedId: string | null;
  hrefFor: (appointmentId: string) => string;
}) {
  const minute = (at: Date) => minuteOfDay(at, date, timezone);
  const cols = columns.map((c) => ({
    ...c,
    shift: days.get(c.id)?.shift ?? null,
    timeOff: days.get(c.id)?.timeOff ?? [],
    blocks: assignLanes(
      c.items
        .filter((a) => a.status in BLOCK_STYLES)
        .map((a) => ({ a, from: minute(a.startsAt), to: Math.max(minute(a.endsAt), minute(a.startsAt) + 15) })),
    ),
  }));
  const range = calendarRange(
    cols.flatMap((c) => [
      ...(c.shift ? [{ from: hmToMinutes(c.shift.start), to: hmToMinutes(c.shift.end) }] : []),
      ...c.blocks,
    ]),
  );
  const top = (m: number) => (Math.min(Math.max(m, range.from), range.to) - range.from) * PX_PER_MIN;
  const height = (range.to - range.from) * PX_PER_MIN;
  const hours = Array.from({ length: (range.to - range.from) / 60 + 1 }, (_, i) => range.from + i * 60);
  const now = minute(new Date(nowMs));
  const showNow = now > range.from && now < range.to;

  return (
    <div className="mt-4 overflow-x-auto rounded-lg border border-neutral-200 bg-white">
      <div className="flex min-w-max">
        <div className="sticky left-0 z-20 w-12 shrink-0 border-r border-neutral-200 bg-white">
          <div className="h-10 border-b border-neutral-200" />
          <div className="relative my-2" style={{ height }}>
            {hours.map((h) => (
              <span key={h} className="absolute right-1 -translate-y-1/2 text-xs tabular-nums text-neutral-500" style={{ top: top(h) }}>
                {String(h / 60).padStart(2, '0')}:00
              </span>
            ))}
          </div>
        </div>
        {cols.map((c) => (
          <section key={c.id} aria-label={c.name} className="w-40 flex-1 border-r border-neutral-200 last:border-r-0">
            <h2 className="flex h-10 items-center justify-center truncate border-b border-neutral-200 px-2 text-sm font-medium">{c.name}</h2>
            <div className="relative my-2 bg-neutral-100" style={{ height }}>
              {c.shift && (
                <div
                  className="absolute inset-x-0 bg-white"
                  style={{ top: top(hmToMinutes(c.shift.start)), height: top(hmToMinutes(c.shift.end)) - top(hmToMinutes(c.shift.start)) }}
                />
              )}
              {hours.map((h) => (
                <div key={h} className="absolute inset-x-0 border-t border-neutral-200" style={{ top: top(h) }} />
              ))}
              {!c.shift && c.id !== 'other' && <p className="absolute inset-x-0 top-2 text-center text-xs text-neutral-500">Ne radi</p>}
              {c.timeOff.map((t) => {
                const from = top(minute(t.startsAt));
                const h = top(minute(t.endsAt)) - from;
                return h > 0 ? (
                  <div key={t.startsAt.toISOString() + t.kind} className="absolute inset-x-0 bg-neutral-300/70 px-1 text-xs text-neutral-700" style={{ top: from, height: h }}>
                    {TIME_OFF_LABELS[t.kind]}
                  </div>
                ) : null;
              })}
              {showNow && <div className="absolute inset-x-0 z-10 border-t-2 border-rose-500" style={{ top: top(now) }} />}
              {c.blocks.map(({ a, from, to, lane, lanes }) => {
                const warning = warnings.get(a.id);
                return (
                  <Link
                    key={a.id}
                    href={hrefFor(a.id)}
                    title={warning}
                    aria-current={a.id === selectedId ? 'true' : undefined}
                    className={`absolute overflow-hidden rounded border-l-4 px-1.5 text-xs leading-tight ${BLOCK_STYLES[a.status]} ${
                      a.id === selectedId ? 'ring-2 ring-neutral-900' : ''
                    } ${warning ? 'outline-2 -outline-offset-2 outline-dashed outline-amber-600' : ''}`}
                    style={{
                      top: top(from) + 1,
                      height: top(to) - top(from) - 2,
                      left: `calc(${(lane / lanes) * 100}% + 2px)`,
                      width: `calc(${100 / lanes}% - 4px)`,
                    }}
                  >
                    <span className="font-semibold tabular-nums">
                      {warning && <span aria-label="Upozorenje">⚠ </span>}
                      {formatTime(a.startsAt, timezone)}
                    </span>{' '}
                    <span className="font-medium">{a.clientName}</span>
                    <span className="block truncate">{a.serviceName}</span>
                  </Link>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
