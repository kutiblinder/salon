'use server';

import { refresh } from 'next/cache';
import { runAdminAction, type ActionResult } from '@/lib/admin/context';
import { deleteMediaFiles, LOGO_MAX_UPLOAD_BYTES, removeLogo, setLogo } from '@/lib/admin/logo';
import { CONTENT_FIELDS, fieldId, parseContentForm, saveContent } from '@/lib/admin/content';

export type FormState = ActionResult<{ message: string }> | null;

export async function saveContentAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const values: Record<string, unknown> = {};
  for (const field of CONTENT_FIELDS) {
    values[fieldId(field)] = formData.get(fieldId(field));
  }
  const parsed = parseContentForm({
    name: formData.get('name'),
    slug: formData.get('slug'),
    status: formData.get('status'),
    primaryColor: formData.get('primaryColor'),
    schemaType: formData.get('schemaType'),
    guestConfirmEmail: formData.get('guestConfirmEmail'),
    values,
  });
  if ('error' in parsed) return { ok: false, error: parsed.error };

  const result = await runAdminAction(async (client, ctx) => {
    await saveContent(client, ctx, parsed);
    return { message: 'Sadržaj je sačuvan.' };
  });
  if (result.ok) refresh();
  return result;
}

export async function saveLogoAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: 'Izaberite sliku.' };
  if (file.size > LOGO_MAX_UPLOAD_BYTES) return { ok: false, error: 'Logo mora biti do 2 MB.' };
  const bytes = Buffer.from(await file.arrayBuffer());
  const result = await runAdminAction((client, ctx) => setLogo(client, ctx, bytes));
  if (!result.ok) return result;
  if (result.data) await deleteMediaFiles(result.data);
  refresh();
  return { ok: true, data: { message: 'Logo je sačuvan.' } };
}

export async function removeLogoAction(_prev: FormState): Promise<FormState> {
  const result = await runAdminAction((client, ctx) => removeLogo(client, ctx));
  if (!result.ok) return result;
  if (result.data) await deleteMediaFiles(result.data);
  refresh();
  return { ok: true, data: { message: 'Logo je uklonjen. Sajt prikazuje naziv salona.' } };
}
