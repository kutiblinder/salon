import type { Metadata } from 'next';
import Link from 'next/link';
import { headers } from 'next/headers';
import { withTenant } from '@/lib/db';
import { resolveTenantByHost } from '@/lib/tenant';
import { getAppointmentByToken } from '@/lib/appointments/manage';
import { isWellFormedToken } from '@/lib/appointments/token';
import { formatLocalDateTime, formatPrice } from '@/lib/panel/format';
import { ManageActions } from './manage-actions';

export const dynamic = 'force-dynamic';

// Token je u adresi: ne indeksirati i ne slati ga drugim sajtovima kroz Referer
export const metadata: Metadata = {
  title: 'Vaš termin',
  robots: { index: false, follow: false },
  referrer: 'no-referrer',
};

const STATUS_LABELS: Record<string, string> = {
  pending: 'Čeka potvrdu',
  confirmed: 'Potvrđen',
  cancelled_by_client: 'Otkazan',
  cancelled_by_salon: 'Otkazao salon',
  completed: 'Završen',
  no_show: 'Niste došli',
};

export default async function AppointmentPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const tenant = await resolveTenantByHost((await headers()).get('host'));
  const appointment =
    tenant && isWellFormedToken(token)
      ? await withTenant(tenant.id, (client) => getAppointmentByToken(client, tenant.id, token))
      : null;

  if (!tenant || !appointment) {
    return (
      <main className="mx-auto max-w-md px-4 py-10">
        <h1 className="site-heading">Termin nije pronađen</h1>
        <p className="mt-3 text-(--site-muted)">Link je neispravan ili je istekao.</p>
      </main>
    );
  }

  const expired = appointment.status === 'pending' && !appointment.canConfirm;

  return (
    <main className="mx-auto max-w-md px-4 py-10">
      <p className="text-sm text-(--site-muted)">{tenant.name}</p>
      <h1 className="site-heading mt-1">Vaš termin</h1>

      <dl className="mt-6 space-y-3 rounded-lg border border-(--site-line) bg-white p-4">
        <Row label="Usluga" value={appointment.serviceName} />
        <Row label="Vreme" value={formatLocalDateTime(appointment.startsAt, appointment.timezone)} />
        <Row label="Radnik" value={appointment.staffName} />
        <Row
          label="Lokacija"
          value={[appointment.locationName, appointment.locationAddress].filter(Boolean).join(', ')}
        />
        <Row label="Cena" value={formatPrice(appointment.price, appointment.currency)} />
        <Row label="Status" value={expired ? 'Istekao (nije potvrđen na vreme)' : STATUS_LABELS[appointment.status] ?? appointment.status} />
      </dl>

      {expired && (
        <p className="mt-4 text-sm">
          Termin je oslobođen i ne važi.{' '}
          <Link href="/zakazivanje" className="site-link">
            Zakažite ponovo
          </Link>
        </p>
      )}
      <ManageActions token={token} canConfirm={appointment.canConfirm} canCancel={appointment.canCancel} />
    </main>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="text-(--site-muted)">{label}</dt>
      <dd className="text-right font-medium">{value}</dd>
    </div>
  );
}
