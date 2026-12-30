import type { LocationSpecialHours } from '../hours/special';
import type { SiteSchemaType } from './business';

export type { SiteSchemaType } from './business';

export interface SiteSalon {
  id: string;
  name: string;
  slug: string;
  status: 'draft' | 'published' | 'inactive';
  primaryColor: string | null;
  guestConfirmEmail: boolean;
  schemaType: SiteSchemaType;
  logo: { mediaId: string; width: number | null; height: number | null } | null;
}

export interface SiteLocation {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  timezone: string;
  hours: { weekday: number; opens: string; closes: string }[];
  /** Tekuce i najavljeno posebno radno vreme */
  special: LocationSpecialHours;
}

/** Napomena koju je salon objavio na pocetnoj. */
export interface SiteNotice {
  id: string;
  /** null = ceo salon */
  locationId: string | null;
  body: string;
  from: string;
  to: string | null;
}

export interface SiteStaff {
  id: string;
  name: string;
  title: string | null;
  bio: string | null;
}

export interface SiteOffer {
  locationId: string;
  locationName: string;
  serviceId: string;
  name: string;
  description: string | null;
  price: string;
  currency: string;
  durationMin: number;
}

export interface SiteGalleryItem {
  mediaId: string;
  altText: string | null;
  caption: string | null;
  width: number | null;
  height: number | null;
}

export interface BookingCatalog {
  locations: { id: string; name: string; timezone: string }[];
  offers: SiteOffer[];
  staff: { id: string; name: string; locationId: string; serviceId: string }[];
}
