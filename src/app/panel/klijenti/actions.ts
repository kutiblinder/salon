'use server';

import { refresh } from 'next/cache';
import { isId } from '@/lib/ids';
import { addClientNote, deleteClientNote, searchClients, type ClientListItem } from '@/lib/panel/clients';
import { runPanelAction, type ActionResult } from '@/lib/panel/context';

/** Pretraga ide kroz akciju (POST), da ime i telefon klijenta ne ostanu u adresi i logovima. */
export async function findClients(query: string): Promise<ActionResult<ClientListItem[]>> {
  if (typeof query !== 'string' || query.length > 100) return { ok: false, error: 'Neispravan zahtev.' };
  return runPanelAction((client, ctx) => searchClients(client, ctx, query));
}

export async function saveNote(appointmentId: string, body: string): Promise<ActionResult> {
  if (!isId(appointmentId)) return { ok: false, error: 'Neispravan zahtev.' };
  const result = await runPanelAction(async (client, ctx) => {
    await addClientNote(client, ctx, appointmentId, body);
    return undefined;
  });
  if (result.ok) refresh();
  return result;
}

export async function removeNote(noteId: string): Promise<ActionResult> {
  if (!isId(noteId)) return { ok: false, error: 'Neispravan zahtev.' };
  const result = await runPanelAction(async (client, ctx) => {
    await deleteClientNote(client, ctx, noteId);
    return undefined;
  });
  if (result.ok) refresh();
  return result;
}
