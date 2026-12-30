import Link from 'next/link';
import { redirect } from 'next/navigation';
import { HoursEditor } from '@/app/_ui/hours-editor';
import { localDateOf } from '@/lib/availability/time';
import { loadNotices, loadPeriods, panelHoursScope } from '@/lib/hours/manage';
import { panelQuery, requirePanel } from '@/lib/panel/context';
import { removeNotice, removePeriod, saveNotice, savePeriod } from './actions';

export const metadata = { title: 'Radno vreme' };

export default async function HoursPage() {
  const ctx = await requirePanel();
  const scope = panelHoursScope(ctx);
  if (scope.visible.length === 0) redirect('/panel');
  const now = Date.now();
  const { periods, notices } = await panelQuery(ctx, async (client) => ({
    periods: await loadPeriods(client, scope, now),
    notices: await loadNotices(client, scope, now),
  }));

  return (
    <main>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h1 className="text-2xl font-semibold">Radno vreme i napomene</h1>
        <Link href="/" className="text-sm underline">
          Pogledaj sajt
        </Link>
      </div>
      {scope.manageable.length === 0 && (
        <p className="mt-1 text-neutral-600">Radno vreme i napomene unosi vlasnik ili menadžer salona.</p>
      )}
      <div className="mt-6">
        <HoursEditor
          locations={scope.manageable}
          showLocation={ctx.locations.length > 1}
          wholeSalon={scope.wholeSalon}
          periods={periods}
          notices={notices}
          today={localDateOf(now, scope.visible[0].timezone)}
          inPanel
          actions={{ savePeriod, removePeriod, saveNotice, removeNotice }}
        />
      </div>
    </main>
  );
}
