import { createHash, createHmac } from 'node:crypto';

/**
 * Token iz linka za potvrdu/otkazivanje (256 bita, base64url), izveden iz ID-a termina i tajnog
 * ključa. Tako i podsetnik može da sadrži isti link, a token se nigde ne čuva u bazi.
 */
export function manageToken(appointmentId: string): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error('BETTER_AUTH_SECRET is not set (vidi .env.example)');
  return createHmac('sha256', secret).update(`manage-appointment:${appointmentId}`, 'utf8').digest('base64url');
}

/** U bazi se cuva samo hash; token zna samo klijent (iz emaila). */
export function hashManageToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

/** Odbacuje ocigledno neispravne tokene pre upita u bazu. */
export function isWellFormedToken(token: string): boolean {
  return /^[A-Za-z0-9_-]{43}$/.test(token);
}
