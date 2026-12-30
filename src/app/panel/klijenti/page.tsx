import { redirect } from 'next/navigation';
import { CLIENTS_PAGE_SIZE, searchClients } from '@/lib/panel/clients';
import { panelQuery, requirePanel } from '@/lib/panel/context';
import { ClientSearch } from './client-search';

export const metadata = { title: 'Klijenti' };

export default async function ClientsPage() {
  const ctx = await requirePanel();
  if (ctx.locationsFor('clients.view').length === 0) redirect('/panel');
  const clients = await panelQuery(ctx, (client) => searchClients(client, ctx, ''));
  return (
    <main>
      <h1 className="text-2xl font-semibold">Klijenti</h1>
      <p className="mt-1 text-neutral-600">Svi koji su zakazali termin. Isti broj telefona je jedan karton.</p>
      <ClientSearch initial={clients} pageSize={CLIENTS_PAGE_SIZE} />
    </main>
  );
}
