const hits = new Map<string, { times: number[]; expiresAt: number }>();
/** Iznad ovoliko adresa brisu se one kojima je prozor istekao, da memorija ne raste bez kraja. */
const PURGE_ABOVE = 5000;

/** Jednostavan limit u memoriji procesa. Vraca false kad je prekoracen. */
export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  if (hits.size > PURGE_ABOVE) {
    for (const [k, entry] of hits) if (entry.expiresAt <= now) hits.delete(k);
  }
  const recent = (hits.get(key)?.times ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, { times: recent, expiresAt: now + windowMs });
  return true;
}

export function clientKey(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  const ip = forwarded?.split(',')[0]?.trim() || request.headers.get('x-real-ip') || 'local';
  return ip;
}
