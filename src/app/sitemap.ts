import type { MetadataRoute } from 'next';
import { getSite } from '@/lib/site/data';

/** Samo objavljen salon; nacrt i ugašen salon imaju praznu mapu. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = await getSite();
  if (site?.salon.status !== 'published') return [];
  const { origin, gallery } = site;
  const images = gallery.map((g) => `${origin}/api/media/${g.mediaId}`);
  return [
    { url: `${origin}/`, images: images.slice(0, 1) },
    { url: `${origin}/cenovnik` },
    { url: `${origin}/zakazivanje` },
    { url: `${origin}/kontakt` },
    { url: `${origin}/o-nama` },
    ...(gallery.length > 0 ? [{ url: `${origin}/galerija`, images }] : []),
    { url: `${origin}/privatnost` },
  ];
}
