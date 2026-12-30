export interface StaffListItem {
  id: string;
  name: string;
  title: string | null;
  isActive: boolean;
  locationNames: string[];
  email: string | null;
  /** Predstojeci zakazani termini; kod arhiviranog znaci da klijente treba pozvati */
  upcoming: number;
  /** false: svi objekti su mu u arhivi, pa ne prima termine */
  hasActiveLocation: boolean;
}

/** Predstojeci termin radnika koji se arhivira. */
export interface UpcomingAppointment {
  id: string;
  date: string;
  time: string;
  clientName: string;
  serviceName: string;
  locationId: string;
  locationName: string;
  locationActive: boolean;
}

/** upcoming: radnik NIJE arhiviran, ima zakazane termine koje korisnik jos nije potvrdio */
export type ArchiveStaffState =
  | { ok: true; data: { message: string; upcoming?: UpcomingAppointment[] } }
  | { ok: false; error: string }
  | null;

export interface StaffServiceAssignment {
  serviceId: string;
  durationOverrideMin: number | null;
}

export interface StaffDetail {
  id: string;
  name: string;
  title: string | null;
  bio: string | null;
  isActive: boolean;
  sortOrder: number;
  locationIds: string[];
  services: StaffServiceAssignment[];
  email: string | null;
}

export interface OrgService {
  id: string;
  name: string;
}

export type CreateLoginResult =
  | { kind: 'created' | 'reset'; email: string; password: string }
  | { kind: 'linked'; email: string };
