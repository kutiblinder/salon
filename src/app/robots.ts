import type { MetadataRoute } from 'next';
import { getSite } from '@/lib/site/data';

/**
 * Po salonu (Host). Nacrt i stranice naloga se ne zabranjuju ovde nego oznakom noindex:
 * zabranjenu stranicu Google ne cita, pa ne bi ni video noindex.
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const site = await getSite();
  return {
    rules: { userAgent: '*', allow: ['/', '/api/media/'], disallow: ['/api/'] },
    sitemap: site?.salon.status === 'published' ? `${site.origin}/sitemap.xml` : undefined,
  };
}
