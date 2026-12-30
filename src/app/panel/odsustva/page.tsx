import { redirect } from 'next/navigation';
import { localDateOf, zonedTimeToUtcMs } from '@/lib/availability/time';
import { panelQuery, requirePanel } from '@/lib/panel/context';
import { loadManageableStaff, loadTimeOff, loadTimeOffConflicts } from '@/lib/panel/time-off';
import { TimeOffForm } from './time-off-form';

export const metadata = { title: 'Odsustva' };

export default async function TimeOffPage() {
  const ctx = await requirePanel();
  if (ctx.locationsFor('schedule.manage').length === 0) redirect('/panel');
  const timezone = ctx.locations[0]?.timezone ?? 'Europe/Belgrade';
  const today = localDateOf(Date.now(), timezone);
  const fromMs = zonedTimeToUtcMs(today, '00:00', timezone);

  const { staff, entries, conflicts } = await panelQuery(ctx, async (client) => {
    const staff = await loadManageableStaff(client, ctx);
    const entries = await loadTimeOff(client, ctx, staff, fromMs);
    const endMs = Math.max(fromMs, ...entries.map((e) => Date.parse(e.endsAt)));
    const all = await loadTimeOffConflicts(client, ctx, entries.map((e) => e.staffId), { startMs: fromMs, endMs });
    // Termini koji su i dalje zakazani u vreme odsustva, po odsustvu
    const conflicts = Object.fromEntries(
      entries.map((e) => [
        e.id,
        all.filter((c) => c.staffId === e.staffId && c.startsAt < e.endsAt && c.endsAt > e.startsAt),
      ]),
    );
    return { staff, entries, conflicts };
  });

  return (
    <main>
      <h1 className="text-2xl font-semibold">Odsustva</h1>
      <p className="mt-1 text-neutral-600">Pauze, godišnji i bolovanje. Oduzimaju se od smene pri zakazivanju.</p>
      <div className="mt-6">
        {staff.length === 0 ? (
          <p className="text-sm text-neutral-600">Nema zaposlenih koje možete menjati.</p>
        ) : (
          <TimeOffForm staff={staff} entries={entries} conflicts={conflicts} timezone={timezone} />
        )}
      </div>
    </main>
  );
}
