import type { ShiftWindow } from '../availability/schedule';
import { addDays, eachDateInclusive, hmToMinutes, weekdayMonday0 } from '../availability/time';

/** Posebno radno vreme objekta za period; oba datuma ukljucena. */
export interface HourPeriod {
  id: string;
  from: string;
  to: string;
  /** null = zatvoreno */
  hours: ShiftWindow | null;
  /** Vazi i danima kad objekat inace ne radi */
  includeClosedDays: boolean;
  note: string | null;
}

/** Posebni periodi objekta i dani u nedelji kad redovno radi (prazno = radno vreme nije uneto). */
export interface LocationSpecialHours {
  periods: HourPeriod[];
  openWeekdays: number[];
}

/**
 * Posebno radno vreme za datum, ili null ako tog dana vazi redovno.
 * Izmenjeni sati ne otvaraju dan kad objekat inace ne radi, osim ako je to izricito oznaceno.
 */
export function specialDay(special: LocationSpecialHours | undefined, date: string): HourPeriod | null {
  const period = special?.periods.find((p) => p.from <= date && date <= p.to);
  if (!special || !period) return null;
  if (!period.hours || period.includeClosedDays || special.openWeekdays.length === 0) return period;
  return special.openWeekdays.includes(weekdayMonday0(date)) ? period : null;
}

/** Da li period menja bar jedan dan (npr. sati samo za nedelju kad je zatvoreno ne menjaju nista). */
export function hasEffect(special: LocationSpecialHours, from: string, to: string): boolean {
  // Sedam dana pokriva sve dane u nedelji
  const last = addDays(from, 6);
  return eachDateInclusive(from, to < last ? to : last).some((d) => specialDay(special, d) !== null);
}

/** Smena radnika ogranicena posebnim radnim vremenom objekta; ne produzava je. */
export function limitShift(shift: ShiftWindow | null, period: HourPeriod | null): ShiftWindow | null {
  if (!shift || !period) return shift;
  if (!period.hours) return null;
  const start = shift.start > period.hours.start ? shift.start : period.hours.start;
  const end = shift.end < period.hours.end ? shift.end : period.hours.end;
  return start < end ? { start, end } : null;
}

/** Da li usluga (bez pauze posle nje) staje u posebno radno vreme. time = lokalno 'HH:MM'. */
export function fitsPeriod(period: HourPeriod, time: string, durationMin: number): boolean {
  if (!period.hours) return false;
  const from = hmToMinutes(time);
  return from >= hmToMinutes(period.hours.start) && from + durationMin <= hmToMinutes(period.hours.end);
}

const LOCALE = 'sr-Latn-RS';

function format(date: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat(LOCALE, { timeZone: 'UTC', ...options }).format(new Date(`${date}T12:00:00Z`));
}

/** "četvrtak, 7. januar", "1–31. avgust", "28. decembar – 3. januar"; sa godinom kad je trazena. */
export function formatPeriod(from: string, to: string, withYear = false): string {
  const year = withYear ? ` ${to.slice(0, 4)}.` : '';
  const dayMonth = (d: string) => format(d, { day: 'numeric', month: 'long' });
  if (from === to) return `${format(from, { weekday: 'long' })}, ${dayMonth(from)}${year}`;
  if (from.slice(0, 7) === to.slice(0, 7)) return `${Number(from.slice(8))}–${dayMonth(to)}${year}`;
  const fromYear = withYear && from.slice(0, 4) !== to.slice(0, 4) ? ` ${from.slice(0, 4)}.` : '';
  return `${dayMonth(from)}${fromYear} – ${dayMonth(to)}${year}`;
}

/** Za pocetak reda: "Četvrtak, 7. januar". */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function hoursLabel(hours: ShiftWindow | null): string {
  return hours ? `${hours.start}–${hours.end}` : 'zatvoreno';
}
