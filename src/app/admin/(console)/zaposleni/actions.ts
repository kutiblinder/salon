'use server';

import { refresh } from 'next/cache';
import { runAdminAction, type ActionResult } from '@/lib/admin/context';
import { loadStaffLocations, staffAccess } from '@/lib/admin/staff';
import { isId } from '@/lib/ids';
import {
  createStaff,
  createStaffLogin,
  parseEmail,
  parseStaffProfileForm,
  updateStaff,
  archiveStaff,
  restoreStaff,
} from '@/lib/panel/staff';
import type { ArchiveStaffState, CreateLoginResult } from '@/lib/panel/staff-types';

export type FormState = ActionResult<{ message: string; id?: string }> | null;
export type LoginFormState = ActionResult<CreateLoginResult> | null;

export async function createStaffAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = parseStaffProfileForm(formData);
  if ('error' in parsed) return { ok: false, error: parsed.error };
  const result = await runAdminAction(async (client, ctx) => {
    const locations = await loadStaffLocations(client, ctx);
    return createStaff(client, staffAccess(ctx, locations), parsed);
  });
  if (!result.ok) return result;
  return { ok: true, data: { message: 'Zaposleni je dodat.', id: result.data.id } };
}

export async function updateStaffAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const staffId = String(formData.get('staffId') ?? '');
  if (!isId(staffId)) return { ok: false, error: 'Zaposleni ne postoji.' };
  const parsed = parseStaffProfileForm(formData);
  if ('error' in parsed) return { ok: false, error: parsed.error };
  const result = await runAdminAction(async (client, ctx) => {
    const locations = await loadStaffLocations(client, ctx);
    await updateStaff(client, staffAccess(ctx, locations), {
      staffId,
      ...parsed,
    });
    return { message: 'Profil je sačuvan.' };
  });
  if (result.ok) refresh();
  return result;
}

export async function createLoginAction(_prev: LoginFormState, formData: FormData): Promise<LoginFormState> {
  const staffId = String(formData.get('staffId') ?? '');
  const email = parseEmail(formData.get('email'));
  if (!isId(staffId) || !email) return { ok: false, error: 'Unesite ispravan email.' };
  const rawPassword = formData.get('password');
  let password: string | null = null;
  if (typeof rawPassword === 'string' && rawPassword.length > 0) {
    if (rawPassword.length < 8 || rawPassword.length > 72) {
      return { ok: false, error: 'Lozinka mora imati između 8 i 72 znaka, ili ostavite prazno.' };
    }
    password = rawPassword;
  }
  return runAdminAction(async (client, ctx) => {
    const locations = await loadStaffLocations(client, ctx);
    return createStaffLogin(client, staffAccess(ctx, locations), { staffId, email, password });
  });
}

export async function archiveStaffAction(_prev: ArchiveStaffState, formData: FormData): Promise<ArchiveStaffState> {
  const staffId = String(formData.get('staffId') ?? '');
  if (!isId(staffId)) return { ok: false, error: 'Neispravan zahtev.' };
  const acknowledged = formData.getAll('acknowledged').map(String).filter(isId);
  const result = await runAdminAction(async (client, ctx) => {
    const locations = await loadStaffLocations(client, ctx);
    const r = await archiveStaff(client, staffAccess(ctx, locations), staffId, acknowledged);
    return r.archived ? { message: 'Zaposleni je u arhivi.' } : { message: '', upcoming: r.upcoming };
  });
  if (result.ok && !result.data.upcoming) refresh();
  return result;
}

export async function restoreStaffAction(_prev: ArchiveStaffState, formData: FormData): Promise<ArchiveStaffState> {
  const staffId = String(formData.get('staffId') ?? '');
  if (!isId(staffId)) return { ok: false, error: 'Neispravan zahtev.' };
  const result = await runAdminAction(async (client, ctx) => {
    const locations = await loadStaffLocations(client, ctx);
    await restoreStaff(client, staffAccess(ctx, locations), staffId);
    return { message: 'Zaposleni je vraćen iz arhive. Proverite smene.' };
  });
  if (result.ok) refresh();
  return result;
}
