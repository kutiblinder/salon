/**
 * Pozadinski posao: pravi podsetnike za termine u naredna 24 h, salje poruke iz reda i brise stare.
 * Pokretanje: npm run jobs:emails (u produkciji cron, npr. svaki minut).
 * Mora da radi ulogom koja zaobilazi RLS (vlasnik tabela), jer obradjuje sve salone.
 */
import { getPool } from '../src/lib/db';
import { queueReminders } from '../src/lib/email/appointments';
import { deliverDueEmails, purgeOldEmails } from '../src/lib/email/outbox';

async function main(): Promise<void> {
  const pool = getPool();
  const client = await pool.connect();
  let reminders: number;
  try {
    reminders = await queueReminders(client);
  } finally {
    client.release();
  }
  const r = await deliverDueEmails(pool, null);
  const purged = await purgeOldEmails(pool);
  console.log(
    `Podsetnika: ${reminders}. Poslato: ${r.sent}, bez slanja (nema kljuca): ${r.skipped}, neuspelo: ${r.failed}. Obrisano starih: ${purged}.`,
  );
  await pool.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
