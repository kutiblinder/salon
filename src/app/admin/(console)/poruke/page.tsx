import { adminQuery, requireAdminSalon } from '@/lib/admin/context';
import { formatAuditAt } from '@/lib/admin/audit';
import { EMAIL_STATUS_LABELS, EMAILS_PAGE_SIZE, listSalonEmails } from '@/lib/admin/emails';

export const metadata = { title: 'Poruke' };

export default async function AdminEmailsPage() {
  const ctx = await requireAdminSalon();
  const items = await adminQuery(ctx, (client) => listSalonEmails(client, ctx));

  return (
    <main>
      <h1 className="text-2xl font-semibold">Poruke</h1>
      <p className="mt-1 text-neutral-600">Emailovi koje ovaj salon šalje klijentima i zaposlenima.</p>
      {!process.env.RESEND_API_KEY && (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm">
          Slanje nije podešeno (RESEND_API_KEY), pa se poruke ne šalju. Ovde vidite kako bi izgledale.
        </p>
      )}

      {items.length === 0 ? (
        <p className="mt-6 text-sm text-neutral-600">Još nema poruka za ovaj salon.</p>
      ) : (
        <ul className="mt-6 space-y-3">
          {items.map((item) => (
            <li key={item.id} className="rounded-lg border border-neutral-200 bg-white p-4">
              <div className="flex flex-wrap justify-between gap-2 text-xs text-neutral-500">
                <span>
                  {formatAuditAt(item.createdAt)} · {item.to}
                </span>
                <span>{EMAIL_STATUS_LABELS[item.status] ?? item.status}</span>
              </div>
              <p className="mt-1 font-medium">{item.subject}</p>
              <p className="mt-2 text-sm whitespace-pre-line text-neutral-700">{item.text}</p>
              {item.link && (
                <a href={item.link} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm underline">
                  Otvori link iz poruke
                </a>
              )}
              {item.lastError && <p className="mt-2 text-sm text-rose-700">{item.lastError}</p>}
            </li>
          ))}
        </ul>
      )}
      {items.length >= EMAILS_PAGE_SIZE && (
        <p className="mt-4 text-sm text-neutral-500">Prikazano je poslednjih {EMAILS_PAGE_SIZE} poruka.</p>
      )}
    </main>
  );
}
