import { localDateOf, weekdayMonday0 } from '../availability/time';
import { hoursLabel, specialDay, type LocationSpecialHours } from '../hours/special';
import { WEEKDAYS } from '../panel/schedule-types';

export interface OpeningHour {
  weekday: number;
  opens: string;
  closes: string;
}

/** Uzastopni dani sa istim radnim vremenom u jednom redu: "Pon–Pet" 09:00–19:00. */
export function groupHours(hours: OpeningHour[]): { days: string; time: string }[] {
  const groups: { from: string; to: string; time: string }[] = [];
  for (const day of WEEKDAYS) {
    const h = hours.find((x) => x.weekday === day.value);
    const time = h ? `${h.opens}–${h.closes}` : 'zatvoreno';
    const last = groups.at(-1);
    if (last?.time === time) last.to = day.short;
    else groups.push({ from: day.short, to: day.short, time });
  }
  return groups.map((g) => ({ days: g.from === g.to ? g.from : `${g.from}–${g.to}`, time: g.time }));
}

/** Radno vreme za danas u zoni objekta (posebno ima prednost); null ako nista nije uneto. */
export function todayHours(
  hours: OpeningHour[],
  nowMs: number,
  timeZone: string,
  special?: LocationSpecialHours,
): string | null {
  const date = localDateOf(nowMs, timeZone);
  const period = specialDay(special, date);
  if (period) return `Danas ${hoursLabel(period.hours)}${period.note ? ` (${period.note})` : ''}`;
  if (hours.length === 0) return null;
  const weekday = weekdayMonday0(date);
  const h = hours.find((x) => x.weekday === weekday);
  return h ? `Danas ${h.opens}–${h.closes}` : 'Danas zatvoreno';
}
