import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { panelQuery, requirePanel } from '@/lib/panel/context';
import { isUuid } from '@/lib/panel/schedule';
import { getStaff, loadOrgServices, loadUpcomingForStaff } from '@/lib/panel/staff';
import { ArchiveStaff, UpcomingList } from '@/app/_ui/archive-staff';
import { LoginForm } from '../login-form';
import { StaffForm } from '../staff-form';
import { createLoginAction, createStaffAction, archiveStaffAction, restoreStaffAction, updateStaffAction } from '../actions';

export const metadata = { title: 'Zaposleni' };

export default async function StaffEditPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isUuid(id)) notFound();

  const ctx = await requirePanel();
  const locations = ctx.locationsFor('staff.manage');
  if (locations.length === 0) redirect('/panel');

  const { staff, services, upcoming } = await panelQuery(ctx, async (client) => ({
    staff: await getStaff(client, ctx, id),
    services: await loadOrgServices(client, ctx.organizationId),
    upcoming: await loadUpcomingForStaff(client, ctx.organizationId, id),
  }));
  if (!staff) notFound();

  return (
    <main>
      <p className="text-sm">
        <Link href="/panel/zaposleni" className="text-neutral-600 underline">
          Zaposleni
        </Link>
      </p>
      <h1 className="mt-2 text-2xl font-semibold">{staff.name}</h1>
      {!staff.isActive && <p className="mt-1 text-sm text-neutral-600">Zaposleni je u arhivi.</p>}
      {staff.isActive && !locations.some((l) => staff.locationIds.includes(l.id)) && (
        <p role="alert" className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <strong>Nema aktivan objekat, pa ne prima termine.</strong> Dodelite objekat i smene.
        </p>
      )}
      {!staff.isActive && upcoming.length > 0 && (
        <div role="alert" className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">I dalje zakazani termini: {upcoming.length}</p>
          <p className="mt-1">Pozovite klijente i pitajte da li žele kod drugog radnika, pa premestite ili otkažite termin.</p>
          <UpcomingList items={upcoming} link={true} />
        </div>
      )}
      <div className="mt-6 space-y-6">
        <StaffForm
          locations={locations}
          services={services}
          staff={staff}
          createAction={createStaffAction}
          updateAction={updateStaffAction}
          afterCreatePath="/panel/zaposleni"
        />
        {staff.email ? (
          <section className="rounded-lg border border-neutral-200 bg-white p-4">
            <h2 className="font-medium">Nalog za prijavu</h2>
            <p className="mt-1 text-sm text-neutral-700">{staff.email}</p>
          </section>
        ) : !staff.isActive ? null : (
          <LoginForm staffId={staff.id} action={createLoginAction} />
        )}
        <section className="rounded-lg border border-neutral-200 bg-white p-4">
          <h2 className="font-medium">Arhiva</h2>
          <p className="mt-1 mb-3 text-sm text-neutral-600">
            Arhiviran zaposleni se ne vidi na sajtu, ne prima termine i ne može da se prijavi. Stari termini, objekti i smene
            ostaju, pa može da se vrati.
          </p>
          <ArchiveStaff
            staffId={staff.id}
            name={staff.name}
            isActive={staff.isActive}
            link={true}
            archiveAction={archiveStaffAction}
            restoreAction={restoreStaffAction}
          />
        </section>
      </div>
    </main>
  );
}
