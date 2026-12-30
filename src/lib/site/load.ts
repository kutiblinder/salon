import type { PoolClient } from 'pg';
import { CONTENT_FIELDS, CONTENT_LANGUAGE, fieldId, findContentField } from '../admin/content-types';
import { parseHexColor } from '../admin/theme';
import { addDays, localDateOf } from '../availability/time';
import { loadSpecialHours } from '../hours/load';
import { ANNOUNCE_DAYS } from './announcements';
import { bookableLocations } from './booking';
import { parseBusinessType } from './business';
import type { BookingCatalog, SiteGalleryItem, SiteLocation, SiteNotice, SiteOffer, SiteSalon, SiteStaff } from './types';

export type { BookingCatalog, SiteGalleryItem, SiteLocation, SiteNotice, SiteOffer, SiteSalon, SiteStaff } from './types';

function jsonbText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && 'text' in value && typeof (value as { text: unknown }).text === 'string') {
    return (value as { text: string }).text;
  }
  return '';
}

export async function loadSiteSalon(client: PoolClient, organizationId: string): Promise<SiteSalon | null> {
  const res = await client.query<{
    id: string;
    name: string;
    slug: string;
    status: 'draft' | 'published' | 'inactive';
    theme: unknown;
    guest_confirm_email: boolean;
    logo_media_id: string | null;
    logo_width: number | null;
    logo_height: number | null;
  }>(
    `SELECT o.id, o.name, o.slug, o.status, o.theme, o.guest_confirm_email,
            o.logo_media_id, m.width AS logo_width, m.height AS logo_height
       FROM organizations o LEFT JOIN media m ON m.id = o.logo_media_id
      WHERE o.id = $1`,
    [organizationId],
  );
  const row = res.rows[0];
  if (!row) return null;
  const theme =
    row.theme && typeof row.theme === 'object' && !Array.isArray(row.theme)
      ? (row.theme as { primaryColor?: unknown; schemaType?: unknown })
      : {};
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    status: row.status,
    primaryColor: parseHexColor(theme.primaryColor),
    guestConfirmEmail: row.guest_confirm_email,
    schemaType: parseBusinessType(theme.schemaType) ?? 'HairSalon',
    logo: row.logo_media_id ? { mediaId: row.logo_media_id, width: row.logo_width, height: row.logo_height } : null,
  };
}

export async function loadSiteContent(client: PoolClient, organizationId: string): Promise<Record<string, string>> {
  const res = await client.query<{ page: string; key: string; value: unknown }>(
    `SELECT page, key, value FROM site_content
      WHERE organization_id = $1 AND language = $2 AND status = 'published'`,
    [organizationId, CONTENT_LANGUAGE],
  );
  const values: Record<string, string> = {};
  for (const field of CONTENT_FIELDS) values[fieldId(field)] = '';
  for (const row of res.rows) {
    if (!findContentField(row.page, row.key)) continue;
    values[fieldId(row)] = jsonbText(row.value);
  }
  return values;
}

export async function loadSiteLocations(client: PoolClient, organizationId: string): Promise<SiteLocation[]> {
  const locs = await client.query<{
    id: string;
    name: string;
    address: string | null;
    city: string | null;
    phone: string | null;
    email: string | null;
    timezone: string;
  }>(
    `SELECT id, name, address, city, phone, email, timezone FROM locations
      WHERE organization_id = $1 AND is_active ORDER BY sort_order, name`,
    [organizationId],
  );
  const hours = await client.query<{ location_id: string; weekday: number; opens: string; closes: string }>(
    `SELECT h.location_id, h.weekday, to_char(h.opens_at, 'HH24:MI') AS opens, to_char(h.closes_at, 'HH24:MI') AS closes
       FROM location_hours h JOIN locations l ON l.id = h.location_id
      WHERE l.organization_id = $1 AND l.is_active
      ORDER BY h.weekday`,
    [organizationId],
  );
  const byLoc = new Map<string, SiteLocation['hours']>();
  for (const h of hours.rows) {
    const list = byLoc.get(h.location_id) ?? [];
    list.push({ weekday: h.weekday, opens: h.opens, closes: h.closes });
    byLoc.set(h.location_id, list);
  }
  // Dan vise na oba kraja: tacan datum racuna se u zoni objekta pri prikazu
  const today = localDateOf(Date.now(), 'UTC');
  const special = await loadSpecialHours(client, locs.rows.map((l) => l.id), addDays(today, -1), addDays(today, ANNOUNCE_DAYS + 1));
  return locs.rows.map((l) => ({
    ...l,
    hours: byLoc.get(l.id) ?? [],
    special: special.get(l.id) ?? { periods: [], openWeekdays: [] },
  }));
}

/** Napomene koje nisu istekle; koje se prikazuju danas odlucuje buildAnnouncements. */
export async function loadSiteNotices(client: PoolClient, organizationId: string): Promise<SiteNotice[]> {
  const res = await client.query<SiteNotice>(
    `SELECT id, location_id AS "locationId", body,
            to_char(starts_on, 'YYYY-MM-DD') AS "from", to_char(ends_on, 'YYYY-MM-DD') AS "to"
       FROM site_notices
      WHERE organization_id = $1 AND (ends_on IS NULL OR ends_on >= $2::date)
      ORDER BY starts_on DESC, id DESC`,
    [organizationId, addDays(localDateOf(Date.now(), 'UTC'), -1)],
  );
  return res.rows;
}

export async function loadSiteStaff(client: PoolClient, organizationId: string): Promise<SiteStaff[]> {
  const res = await client.query<{ id: string; display_name: string; title: string | null; bio: string | null }>(
    // Bez aktivnog objekta (npr. objekat je u arhivi) radnik ne radi nigde, pa nije ni u timu
    `SELECT id, display_name, title, bio FROM staff s
      WHERE organization_id = $1 AND is_active
        AND EXISTS (SELECT 1 FROM staff_locations sl JOIN locations l ON l.id = sl.location_id
                     WHERE sl.staff_id = s.id AND l.is_active)
      ORDER BY sort_order, display_name`,
    [organizationId],
  );
  return res.rows.map((r) => ({ id: r.id, name: r.display_name, title: r.title, bio: r.bio }));
}

export async function loadSiteOffers(client: PoolClient, organizationId: string): Promise<SiteOffer[]> {
  const res = await client.query<{
    location_id: string;
    location_name: string;
    service_id: string;
    name: string;
    description: string | null;
    price: string;
    currency: string;
    duration_min: number;
  }>(
    `SELECT l.id AS location_id, l.name AS location_name, s.id AS service_id, s.name, s.description,
            ls.price::text AS price, ls.currency, ls.duration_min
       FROM location_services ls
       JOIN locations l ON l.id = ls.location_id AND l.organization_id = $1 AND l.is_active
       JOIN services s ON s.id = ls.service_id AND s.organization_id = $1 AND s.is_active
      WHERE ls.is_active
      ORDER BY l.sort_order, l.name, s.sort_order, s.name`,
    [organizationId],
  );
  return res.rows.map((r) => ({
    locationId: r.location_id,
    locationName: r.location_name,
    serviceId: r.service_id,
    name: r.name,
    description: r.description,
    price: r.price,
    currency: r.currency,
    durationMin: r.duration_min,
  }));
}

export async function loadSiteGallery(client: PoolClient, organizationId: string): Promise<SiteGalleryItem[]> {
  const res = await client.query<{
    media_id: string;
    alt_text: string | null;
    caption: string | null;
    width: number | null;
    height: number | null;
  }>(
    `SELECT g.media_id, g.alt_text, g.caption, m.width, m.height
       FROM gallery_items g JOIN media m ON m.id = g.media_id
      WHERE g.organization_id = $1
      ORDER BY g.sort_order, g.id`,
    [organizationId],
  );
  return res.rows.map((r) => ({
    mediaId: r.media_id,
    altText: r.alt_text,
    caption: r.caption,
    width: r.width,
    height: r.height,
  }));
}

export async function loadBookingCatalog(client: PoolClient, organizationId: string): Promise<BookingCatalog> {
  const locations = await client.query<{ id: string; name: string; timezone: string }>(
    `SELECT id, name, timezone FROM locations WHERE organization_id = $1 AND is_active ORDER BY sort_order, name`,
    [organizationId],
  );
  const offers = await loadSiteOffers(client, organizationId);
  const staff = await client.query<{ id: string; name: string; location_id: string; service_id: string }>(
    `SELECT st.id, st.display_name AS name, sl.location_id, ss.service_id
       FROM staff st
       JOIN staff_locations sl ON sl.staff_id = st.id
       JOIN staff_services ss ON ss.staff_id = st.id
       JOIN locations l ON l.id = sl.location_id AND l.organization_id = $1 AND l.is_active
       JOIN services s ON s.id = ss.service_id AND s.organization_id = $1 AND s.is_active
      WHERE st.organization_id = $1 AND st.is_active`,
    [organizationId],
  );
  return {
    locations: bookableLocations(locations.rows, offers),
    offers,
    staff: staff.rows.map((r) => ({
      id: r.id,
      name: r.name,
      locationId: r.location_id,
      serviceId: r.service_id,
    })),
  };
}
