import sharp from 'sharp';
import { deleteObject, getObject, putObject } from './storage';

/** Manje verzije slike: sajt na telefonu ne treba da skida original od 1600 px. */
const VARIANTS = {
  s: { suffix: 's.webp', mime: 'image/webp', make: (b: Buffer) => sharp(b).resize({ width: 480, withoutEnlargement: true }).webp({ quality: 76 }) },
  m: { suffix: 'm.webp', mime: 'image/webp', make: (b: Buffer) => sharp(b).resize({ width: 960, withoutEnlargement: true }).webp({ quality: 78 }) },
  // Pregled linka na mrezama i u porukama: JPEG 1200x630, jer WebP ne prikazuju svi
  og: { suffix: 'og.jpg', mime: 'image/jpeg', make: (b: Buffer) => sharp(b).resize({ width: 1200, height: 630, fit: 'cover' }).flatten({ background: '#ffffff' }).jpeg({ quality: 80 }) },
  // Ikonica u kartici browsera i u rezultatima pretrage
  icon: { suffix: 'icon.png', mime: 'image/png', make: (b: Buffer) => sharp(b).resize({ width: 192, height: 192, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png() },
} as const;

export type MediaSize = keyof typeof VARIANTS;

export function parseMediaSize(raw: string | null): MediaSize | null {
  return raw !== null && Object.hasOwn(VARIANTS, raw) ? (raw as MediaSize) : null;
}

function variantKey(key: string, size: MediaSize): string {
  return `${key.replace(/\.webp$/, '')}.${VARIANTS[size].suffix}`;
}

/** Verzija se pravi pri prvom zahtevu i ostaje na disku pored originala. */
export async function getMediaVariant(key: string, size: MediaSize): Promise<{ body: Buffer; mime: string } | null> {
  const variant = VARIANTS[size];
  const target = variantKey(key, size);
  const ready = await getObject(target);
  if (ready) return { body: ready, mime: variant.mime };
  const original = await getObject(key);
  if (!original) return null;
  const body = await variant.make(original).toBuffer();
  try {
    await putObject(target, body);
  } catch (error) {
    // Dva istovremena zahteva ili pun disk: slika se ipak prikaze, sledeci zahtev pokusava ponovo
    console.warn('media variant not stored', target, (error as Error).message);
  }
  return { body, mime: variant.mime };
}

/** Original i sve njegove verzije. */
export async function deleteMediaFiles(key: string): Promise<void> {
  await deleteObject(key);
  for (const size of Object.keys(VARIANTS) as MediaSize[]) await deleteObject(variantKey(key, size));
}
