import Link from 'next/link';
import { withTenant } from '@/lib/db';
import { requireSalonSession } from '@/lib/auth/guards';
import { ResendVerificationButton, SignOutButton } from '../../_auth/auth-forms';
import { hasStaffProfile, listClientAppointments } from '@/lib/site/account';
import { formatLocalDateTime, formatPrice, STATUS_LABELS } from '@/lib/panel/format';
import { CancelButton, ProfileForm } from './account-forms';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Moj nalog', robots: { index: false, follow: false } };

export default async function AccountPage() {
  const session = await requireSalonSession();
  const orgId = session.realm.organizationId;
  const { memberships, emailVerified, nameLocked, appointments } = await withTenant(orgId, async (client) => {
    const m = await client.query('SELECT 1 FROM memberships WHERE user_id = $1 LIMIT 1', [session.user.id]);
    const u = await client.query<{ email_verified: boolean }>(
      'SELECT email_verified FROM users WHERE id = $1 AND organization_id = $2',
      [session.user.id, orgId],
    );
    return {
      emailVerified: u.rows[0]?.email_verified === true,
      memberships: m.rowCount ?? 0,
      nameLocked: await hasStaffProfile(client, orgId, session.user.id),
      appointments: await listClientAppointments(client, orgId, session.user.id),
    };
  });

  return (
    <main className="site-page site-narrow">
      <h1 className="site-title">Moj nalog</h1>
      <dl className="mt-6 space-y-3 rounded-lg border border-(--site-line) bg-white p-4">
        <div className="flex justify-between gap-4">
          <dt className="text-neutral-500">Ime</dt>
          <dd className="text-right font-medium">{session.user.name}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt className="text-neutral-500">Email</dt>
          <dd className="text-right font-medium">{session.user.email}</dd>
        </div>
        {session.user.phone && (
          <div className="flex justify-between gap-4">
            <dt className="text-neutral-500">Telefon</dt>
            <dd className="text-right font-medium">{session.user.phone}</dd>
          </div>
        )}
      </dl>
      <ProfileForm name={session.user.name} phone={session.user.phone} nameLocked={nameLocked} />
      {!emailVerified && (
        <section className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm">
          <p>Email još nije potvrđen. Otvorite link koji smo vam poslali.</p>
          <ResendVerificationButton email={session.user.email} />
        </section>
      )}

      <h2 className="site-heading mt-10">Termini</h2>
      {appointments.length === 0 ? (
        <p className="mt-3 text-sm text-neutral-600">Još nemate zakazanih termina.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {appointments.map((a) => (
            <li key={a.id} className="rounded-lg border border-(--site-line) bg-white p-4">
              <p className="font-medium">{a.serviceName}</p>
              <p className="mt-1 text-sm text-neutral-600">
                {formatLocalDateTime(a.startsAt, a.timezone)} · {a.staffName} · {a.locationName}
              </p>
              <p className="mt-1 text-sm">
                {STATUS_LABELS[a.status as keyof typeof STATUS_LABELS] ?? a.status}
                {' · '}
                {formatPrice(a.price)}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  href={`/zakazivanje?locationId=${a.locationId}&serviceId=${a.serviceId}`}
                  className="inline-flex min-h-10 items-center rounded-md border border-neutral-300 px-3 text-sm"
                >
                  Zakaži isto
                </Link>
                {a.canCancel && (
                  <CancelButton id={a.id} label={`${a.serviceName}, ${formatLocalDateTime(a.startsAt, a.timezone)}`} />
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="mt-8 flex flex-wrap items-center gap-3">
        {memberships > 0 && (
          <Link href="/panel" className="site-btn">
            Panel salona
          </Link>
        )}
        <SignOutButton redirectTo="/prijava" />
      </div>
    </main>
  );
}
