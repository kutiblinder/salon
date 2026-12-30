import { textOnPrimary } from '@/lib/admin/theme';
import { getSite } from '@/lib/site/data';

export const dynamic = 'force-dynamic';

/** Ikonica sajta dok salon nema logo: prvo slovo naziva na boji salona. */
export async function GET() {
  const site = await getSite();
  if (!site) return new Response(null, { status: 404 });
  const color = site.salon.primaryColor ?? '#171717';
  const letter = (/\p{L}|\p{N}/u.exec(site.salon.name)?.[0] ?? 'S').toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><rect width="96" height="96" rx="20" fill="${color}"/><text x="48" y="67" text-anchor="middle" font-family="Georgia,serif" font-size="56" fill="${textOnPrimary(color) === 'white' ? '#fff' : '#171717'}">${letter}</text></svg>`;
  return new Response(svg, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'public, max-age=86400' } });
}
