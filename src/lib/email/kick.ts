import { after } from 'next/server';
import { getPool } from '../db';
import { deliverDueEmails } from './outbox';

/**
 * Šalje poruke salona čim se odgovor vrati korisniku, da ne čekaju pozadinski posao.
 * Ako ovde ne uspe, poruka ostaje u redu i šalje je `npm run jobs:emails`.
 */
export function kickOutbox(organizationId: string): void {
  after(async () => {
    try {
      await deliverDueEmails(getPool(), organizationId);
    } catch (error) {
      console.error('Email delivery failed', error);
    }
  });
}
