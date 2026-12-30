import type { HourPeriod } from './special';

export const PERIOD_NOTE_MAX = 120;
export const NOTICE_MAX = 300;

export interface HoursLocation {
  id: string;
  name: string;
  timezone: string;
}

/** Aktivan termin van posebnog radnog vremena: klijenta treba pozvati. */
export interface HoursConflict {
  id: string;
  /** Lokalni datum i vreme za prikaz i link */
  date: string;
  time: string;
  locationId: string;
  serviceName: string;
  staffName: string;
  clientName: string;
  clientPhone: string | null;
}

export interface PeriodRow extends HourPeriod {
  locationId: string;
  locationName: string;
  canManage: boolean;
  conflicts: HoursConflict[];
}

export interface NoticeRow {
  id: string;
  locationId: string | null;
  locationName: string | null;
  body: string;
  from: string;
  to: string | null;
  canManage: boolean;
}
