import { cache } from 'react';
import { headers } from 'next/headers';
import { withTenant } from '../db';
import { siteOrigin } from '../email/outbox';
import { isSalonUnavailable } from '../auth/access';
import { resolveTenantByHost } from '../tenant';
import { loadSiteContent, loadSiteGallery, loadSiteLocations, loadSiteNotices, loadSiteOffers, loadSiteSalon } from './load';

/** Podaci javnog sajta za Host ovog zahteva. Layout, metadata i stranica dele isto citanje iz baze. */
export const getSite = cache(async () => {
  const tenant = await resolveTenantByHost((await headers()).get('host'));
  if (!tenant || isSalonUnavailable(tenant.status)) return null;
  return withTenant(tenant.id, async (client) => {
    const salon = await loadSiteSalon(client, tenant.id);
    if (!salon) return null;
    return {
      salon,
      // Glavna adresa: provereni domen salona, inace poddomen. Ide u canonical, sitemap i schema.org
      origin: await siteOrigin(client, tenant.id),
      content: await loadSiteContent(client, tenant.id),
      locations: await loadSiteLocations(client, tenant.id),
      notices: await loadSiteNotices(client, tenant.id),
      offers: await loadSiteOffers(client, tenant.id),
      gallery: await loadSiteGallery(client, tenant.id),
    };
  });
});

export type Site = NonNullable<Awaited<ReturnType<typeof getSite>>>;
