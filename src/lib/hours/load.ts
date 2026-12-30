import type { PoolClient } from 'pg';
import type { LocationSpecialHours } from './special';

/**
 * Posebno radno vreme objekata koje dodiruje [from, to]. Lokacije moraju vec biti proverene
 * da pripadaju salonu. Pozivati unutar withTenant().
 */
export async function loadSpecialHours(
  client: PoolClient,
  locationIds: string[],
  from: string,
  to: string,
): Promise<Map<string, LocationSpecialHours>> {
  const periods = await client.query<{
    id: string;
    location_id: string;
    from: string;
    to: string;
    opens: string | null;
    closes: string | null;
    include_closed_days: boolean;
    note: string | null;
  }>(
    `SELECT id, location_id, to_char(starts_on, 'YYYY-MM-DD') AS "from", to_char(ends_on, 'YYYY-MM-DD') AS "to",
            to_char(opens_at, 'HH24:MI') AS opens, to_char(closes_at, 'HH24:MI') AS closes, include_closed_days, note
       FROM location_hour_periods
      WHERE location_id = ANY($1::bigint[]) AND ends_on >= $2::date AND starts_on <= $3::date
      ORDER BY starts_on`,
    [locationIds, from, to],
  );
  const open = await client.query<{ location_id: string; weekday: number }>(
    `SELECT location_id, weekday FROM location_hours WHERE location_id = ANY($1::bigint[])`,
    [locationIds],
  );
  return new Map(
    locationIds.map((id) => [
      id,
      {
        periods: periods.rows
          .filter((p) => p.location_id === id)
          .map((p) => ({
            id: p.id,
            from: p.from,
            to: p.to,
            hours: p.opens && p.closes ? { start: p.opens, end: p.closes } : null,
            includeClosedDays: p.include_closed_days,
            note: p.note,
          })),
        openWeekdays: open.rows.filter((h) => h.location_id === id).map((h) => h.weekday),
      },
    ]),
  );
}
