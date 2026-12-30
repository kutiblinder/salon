import Link from 'next/link';
import { redirect } from 'next/navigation';
import { adminQuery, requireAdminSalon } from '@/lib/admin/context';
import { loadStaffLocations, staffAccess } from '@/lib/admin/staff';
import { listStaff } from '@/lib/panel/staff';
import type { StaffListItem } from '@/lib/panel/staff-types';
import { ArchiveSection } from '@/app/_ui/archive-section';
import { ArchiveStaff } from '@/app/_ui/archive-staff';
import { archiveStaffAction, restoreStaffAction } from './actions';

export const metadata = { title: 'Zaposleni' };

export default async function AdminStaffPage() {
  const ctx = await requireAdminSalon();
  if (!ctx.can('staff.manage')) redirect('/admin');
  const all = await adminQuery(ctx, async (client) => {
    const locations = await loadStaffLocations(client, ctx);
    return locations.length === 0 ? [] : listStaff(client, staffAccess(ctx, locations));
  });
  const staff = all.filter((s) => s.isActive);
  const archived = all.filter((s) => !s.isActive);

  return (
    <main>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Zaposleni</h1>
          <p className="mt-1 text-neutral-600">
            Uredi: ime, objekti, usluge i nalog. Arhiviranje: ne vidi se i ne može da se prijavi, a stari termini ostaju.
          </p>
        </div>
        <Link
          href="/admin/zaposleni/novi"
          className="inline-flex min-h-11 items-center rounded-md bg-neutral-900 px-4 font-medium text-white"
        >
          Novi zaposleni
        </Link>
      </div>

      {staff.length === 0 ? (
        <p className="mt-6 text-sm text-neutral-600">Nema zaposlenih u ovom salonu.</p>
      ) : (
        <div className="mt-6">
          <StaffList items={staff} />
        </div>
      )}
      <ArchiveSection count={archived.length}>
        <StaffList items={archived} />
      </ArchiveSection>
    </main>
  );
}

function StaffList({ items }: { items: StaffListItem[] }) {
  return (
    <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 bg-white">
      {items.map((s) => (
        <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {s.name}
            </p>
            <p className="text-sm text-neutral-600">
              {s.title ? `${s.title} · ` : ''}
              {s.locationNames.length > 0 ? s.locationNames.join(', ') : 'bez objekta'}
              {s.email ? ` · ${s.email}` : ' · nema nalog'}
            </p>
            {s.isActive && !s.hasActiveLocation && (
              <p className="mt-1 text-sm font-medium text-amber-800">⚠ Nema aktivan objekat, pa ne prima termine. Dodelite objekat i smene.</p>
            )}
            {!s.isActive && s.upcoming > 0 && (
              <p className="mt-1 text-sm font-medium text-amber-800">⚠ Još zakazanih termina: {s.upcoming}. Salon treba da pozove klijente.</p>
            )}
          </div>
          <span className="flex flex-wrap items-center gap-2">
            <Link
              href={`/admin/zaposleni/${s.id}`}
              className="inline-flex min-h-10 items-center rounded-md bg-neutral-900 px-3 text-sm font-medium text-white"
            >
              Uredi
            </Link>
            <ArchiveStaff
              staffId={s.id}
              name={s.name}
              isActive={s.isActive}
              link={false}
              archiveAction={archiveStaffAction}
              restoreAction={restoreStaffAction}
            />
          </span>
        </li>
      ))}
    </ul>
  );
}
