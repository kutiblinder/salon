import Link from 'next/link';
import { redirect } from 'next/navigation';
import { ArchiveSection } from '@/app/_ui/archive-section';
import { panelQuery, requirePanel } from '@/lib/panel/context';
import { listStaff } from '@/lib/panel/staff';
import type { StaffListItem } from '@/lib/panel/staff-types';

export const metadata = { title: 'Zaposleni' };

export default async function StaffListPage() {
  const ctx = await requirePanel();
  if (ctx.locationsFor('staff.manage').length === 0) redirect('/panel');

  const all = await panelQuery(ctx, (client) => listStaff(client, ctx));
  const staff = all.filter((s) => s.isActive);
  const archived = all.filter((s) => !s.isActive);

  return (
    <main>
      <div className="flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="text-2xl font-semibold">Zaposleni</h1>
      <p className="mt-1 text-neutral-600">Profil, objekti, usluge i nalog za prijavu.</p>
    </div>
    <Link
      href="/panel/zaposleni/novi"
      className="inline-flex min-h-11 items-center rounded-md bg-neutral-900 px-4 font-medium text-white"
    >
      Novi zaposleni
    </Link>
      </div>

      {staff.length === 0 ? (
    <p className="mt-6 text-sm text-neutral-600">Još nema zaposlenih.</p>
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
    <ul className="space-y-2">
      {items.map((s) => (
        <li key={s.id}>
          <Link
            href={`/panel/zaposleni/${s.id}`}
            className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-neutral-200 bg-white px-3 py-3 hover:border-neutral-400"
          >
            <div>
              <p className="font-medium">
                {s.name}
                {s.title ? <span className="font-normal text-neutral-600"> · {s.title}</span> : null}
              </p>
              <p className="mt-0.5 text-sm text-neutral-600">
                {s.locationNames.join(', ') || 'bez objekta'}
                {s.email ? ` · ${s.email}` : ' · nema nalog'}
              </p>
              {s.isActive && !s.hasActiveLocation && (
                <p className="mt-1 text-sm font-medium text-amber-800">⚠ Nema aktivan objekat, pa ne prima termine. Dodelite objekat i smene.</p>
              )}
              {!s.isActive && s.upcoming > 0 && (
                <p className="mt-1 text-sm font-medium text-amber-800">⚠ Još zakazanih termina: {s.upcoming}. Pozovite klijente.</p>
              )}
            </div>
            <span className="text-sm font-medium text-neutral-700 underline">Uredi</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
