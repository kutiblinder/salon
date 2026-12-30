'use server';

import { refresh } from 'next/cache';
import type { NoticeFormState, PeriodFormState } from '@/app/_ui/hours-editor';
import { runAdminAction, type ActionResult } from '@/lib/admin/context';
import {
  adminHoursScope,
  createNotice,
  createPeriod,
  deleteNotice,
  deletePeriod,
  parseNoticeForm,
  parsePeriodForm,
} from '@/lib/hours/manage';
import { isId } from '@/lib/ids';

function refreshed<T>(result: ActionResult<T>): ActionResult<T> {
  if (result.ok) refresh();
  return result;
}

export async function savePeriod(_prev: PeriodFormState, form: FormData): Promise<PeriodFormState> {
  return refreshed(
    await runAdminAction(async (client, ctx) => {
      const acknowledged = form.getAll('acknowledged').map(String).filter(isId);
      const saved = await createPeriod(client, await adminHoursScope(client, ctx), parsePeriodForm(form), acknowledged, Date.now());
      return saved.saved ? { message: 'Radno vreme je sačuvano i vidi se na sajtu.' } : { message: '', conflicts: saved.conflicts };
    }),
  );
}

export async function removePeriod(id: string): Promise<ActionResult> {
  if (!isId(id)) return { ok: false, error: 'Neispravan zahtev.' };
  return refreshed(
    await runAdminAction(async (client, ctx) => {
      await deletePeriod(client, await adminHoursScope(client, ctx), id);
      return undefined;
    }),
  );
}

export async function saveNotice(_prev: NoticeFormState, form: FormData): Promise<NoticeFormState> {
  return refreshed(
    await runAdminAction(async (client, ctx) => {
      await createNotice(client, await adminHoursScope(client, ctx), parseNoticeForm(form), Date.now());
      return { message: 'Napomena je objavljena.' };
    }),
  );
}

export async function removeNotice(id: string): Promise<ActionResult> {
  if (!isId(id)) return { ok: false, error: 'Neispravan zahtev.' };
  return refreshed(
    await runAdminAction(async (client, ctx) => {
      await deleteNotice(client, await adminHoursScope(client, ctx), id);
      return undefined;
    }),
  );
}
