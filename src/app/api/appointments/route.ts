import { withTenant } from '@/lib/db';
import { resolveTenantByHost } from '@/lib/tenant';
import { getCurrentSession } from '@/lib/auth/session';
import { createClientAppointment, createGuestAppointment } from '@/lib/appointments/create';
import { bookingErrorMessage } from '@/lib/appointments/messages';
import { parseClientBooking, parseGuestBooking } from '@/lib/appointments/validate';
import { kickOutbox } from '@/lib/email/kick';
import { clientKey, rateLimit } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

const MESSAGES = {
  slot_taken: 'Termin je upravo zauzet. Izaberite drugi termin.',
  slot_unavailable: 'Ovaj termin više nije dostupan. Izaberite drugi termin.',
};

const HOUR_MS = 60 * 60 * 1000;

function tooMany() {
  return Response.json({ error: 'rate_limited', message: 'Previše zahteva. Sačekajte pa pokušajte ponovo.' }, { status: 429 });
}

function invalid(error: string) {
  return Response.json({ error, message: bookingErrorMessage(error) }, { status: 400 });
}

/**
 * POST /api/appointments: gost ili ulogovani klijent. Salon iz Host headera.
 */
export async function POST(request: Request) {
  // Grub limit za sve zahteve; 10 zakazivanja na sat broji samo ispravno popunjene (greska u broju ih ne trosi)
  const ip = clientKey(request);
  if (!rateLimit(`book-try:${ip}`, 100, HOUR_MS)) return tooMany();

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return invalid('invalid_body');
  }

  const host = request.headers.get('host');
  const tenant = await resolveTenantByHost(host);
  if (!tenant || tenant.status === 'inactive') {
    return Response.json({ error: 'tenant_not_found' }, { status: 404 });
  }
  if (tenant.status !== 'published') {
    return Response.json({ error: 'not_published', message: 'Zakazivanje nije dostupno.' }, { status: 403 });
  }

  const session = await getCurrentSession(request.headers);
  const asClient = session?.realm.kind === 'salon';

  const proto = request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '');

  if (asClient && session) {
    const parsed = parseClientBooking(body, {
      name: session.user.name,
      phone: session.user.phone,
      email: session.user.email,
    });
    if (!parsed.ok) return invalid(parsed.error);
    if (!rateLimit(`book:${ip}`, 10, HOUR_MS)) return tooMany();
    const result = await withTenant(tenant.id, (client) =>
      createClientAppointment(client, tenant.id, parsed.value, Date.now(), session.user.id),
    );
    if (!result.ok) {
      if (result.error === 'not_found') return Response.json({ error: 'not_found' }, { status: 404 });
      return Response.json({ error: result.error, message: MESSAGES[result.error] }, { status: 409 });
    }
    kickOutbox(tenant.id);
    return Response.json({ appointment: result.appointment }, { status: 201 });
  }

  const parsed = parseGuestBooking(body);
  if (!parsed.ok) return invalid(parsed.error);
  if (!rateLimit(`book:${ip}`, 10, HOUR_MS)) return tooMany();

  const result = await withTenant(tenant.id, (client) =>
    createGuestAppointment(client, tenant.id, parsed.value, Date.now()),
  );

  if (!result.ok) {
    if (result.error === 'not_found') return Response.json({ error: 'not_found' }, { status: 404 });
    return Response.json({ error: result.error, message: MESSAGES[result.error] }, { status: 409 });
  }

  const manageUrl = `${proto}://${host}/termin/${result.token}`;
  kickOutbox(tenant.id);

  return Response.json(
    {
      appointment: result.appointment,
      ...(process.env.NODE_ENV !== 'production' ? { devManageUrl: manageUrl } : {}),
    },
    { status: 201 },
  );
}
