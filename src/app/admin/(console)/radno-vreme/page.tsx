import { redirect } from 'next/navigation';
import { HoursEditor } from '@/app/_ui/hours-editor';
import { adminQuery, requireAdminSalon } from '@/lib/admin/context';
import { localDateOf } from '@/lib/availability/time';
import { adminHoursScope, loadNotices, loadPeriods } from '@/lib/hours/manage';
import { removeNotice, removePeriod, saveNotice, savePeriod } from './actions';

export const metadata = { title: 'Radno vreme' };

export default async function AdminHoursPage() {
  const ctx = await requireAdminSalon();
  if (!ctx.can('schedule.manage')) redirect('/admin');
  const now = Date.now();
  const { scope, periods, notices } = await adminQuery(ctx, async (client) => {
    const scope = await adminHoursScope(client, ctx);
    return { scope, periods: await loadPeriods(client, scope, now), notices: await loadNotices(client, scope, now) };
  });

  return (
    <main>
      <h1 className="text-2xl font-semibold">Radno vreme i napomene</h1>
      <p className="mt-1 text-neutral-600">Redovno nedeljno radno vreme menja se na stranici objekta.</p>
      <div className="mt-6">
        <HoursEditor
          locations={scope.manageable.map(({ id, name, timezone }) => ({ id, name, timezone }))}
          showLocation={scope.visible.length > 1}
          wholeSalon
          periods={periods}
          notices={notices}
          today={localDateOf(now, scope.visible[0]?.timezone ?? 'Europe/Belgrade')}
          inPanel={false}
          actions={{ savePeriod, removePeriod, saveNotice, removeNotice }}
        />
      </div>
    </main>
  );
}
