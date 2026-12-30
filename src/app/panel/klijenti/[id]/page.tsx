import Link from 'next/link';
import { notFound } from 'next/navigation';
import { localDateOf } from '@/lib/availability/time';
import { isId } from '@/lib/ids';
import { loadClientCard, NOTE_MAX } from '@/lib/panel/clients';
import { PanelError, panelQuery, requirePanel } from '@/lib/panel/context';
import { formatLocalDateTime, formatPrice, STATUS_LABELS, STATUS_STYLES } from '@/lib/panel/format';
import { ClientNotes } from './notes';

export const metadata = { title: 'Karton klijenta' };

export default async function ClientCardPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) notFound();
  const ctx = await requirePanel();
  const card = await panelQuery(ctx, (client) => loadClientCard(client, ctx, id)).catch((error) => {
    if (error instanceof PanelError) notFound();
    throw error;
  });
  // Panel ne prikazuje arhiviran objekat, pa termin na njemu nema link
  const activeLocations = new Set(ctx.locations.map((l) => l.id));
  const timezone = ctx.locations[0]?.timezone ?? 'Europe/Belgrade';
  // Vise osoba na istom broju (npr. majka i dete): ime stoji uz svaki termin
  const manyNames = new Set(card.appointments.map((a) => a.clientName)).size > 1;

  return (
    <main>
      <Link href="/panel/klijenti" className="text-sm underline">
        ← Klijenti
      </Link>
      <h1 className="mt-2 text-2xl font-semibold">{card.name}</h1>
      <p className="mt-1 text-neutral-700">
        <a href={`tel:${card.phone}`} className="underline">
          {card.phone}
        </a>
        {card.email && ` · ${card.email}`}
        {card.hasAccount && ' · ima nalog'}
      </p>
      {card.otherPhones.length > 0 && (
        <p className="mt-3 rounded-lg border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          Ovaj nalog je zakazivao i sa drugog broja. Termini i beleške su u posebnom kartonu:{' '}
          {card.otherPhones.map((o, i) => (
            <span key={o.phone}>
              {i > 0 && ', '}
              <Link href={`/panel/klijenti/${o.appointmentId}`} className="font-medium underline">
                {o.phone}
              </Link>
            </span>
          ))}
        </p>
      )}
      <dl className="mt-4 grid grid-cols-3 gap-2 text-center">
        {[
          ['Dolazaka', card.completed],
          ['Nije došao', card.noShow],
          ['Otkazao', card.cancelledByClient],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg border border-neutral-200 bg-white p-3">
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
            <dt className="text-xs text-neutral-600">{label}</dt>
          </div>
        ))}
      </dl>

      <section className="mt-6">
        <h2 className="font-medium">Beleške (vidi samo salon)</h2>
        <ClientNotes
          appointmentId={id}
          maxLength={NOTE_MAX}
          notes={card.notes.map((n) => ({
            id: n.id,
            body: n.body,
            meta: `${n.authorName ?? 'Obrisan nalog'} · ${formatLocalDateTime(n.createdAt.toISOString(), timezone)}`,
            canDelete: n.canDelete,
          }))}
        />
      </section>

      <section className="mt-8">
        <h2 className="font-medium">Termini</h2>
        <ul className="mt-3 space-y-2">
          {card.appointments.map((a) => (
            <li key={a.id} className="rounded-lg border border-neutral-200 bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                {activeLocations.has(a.locationId) ? <Link
                  href={`/panel/termini?lokacija=${a.locationId}&datum=${localDateOf(a.startsAt.getTime(), a.timezone)}&termin=${a.id}`}
                  className="font-medium underline"
                >
                  {formatLocalDateTime(a.startsAt.toISOString(), a.timezone)}
                </Link> : <span className="font-medium">{formatLocalDateTime(a.startsAt.toISOString(), a.timezone)}</span>}
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[a.status]}`}>{STATUS_LABELS[a.status]}</span>
              </div>
              <p className="mt-1 text-sm text-neutral-700">
                {a.serviceName} · kod: {a.staffName} · {a.locationName} · {formatPrice(a.price)}
              </p>
              {manyNames && <p className="text-sm text-neutral-600">Ime: {a.clientName}</p>}
              {a.clientNote && <p className="text-sm text-neutral-600">Napomena: {a.clientNote}</p>}
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
