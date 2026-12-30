'use server';

import { refresh } from 'next/cache';
import { runPanelAction, type ActionResult } from '@/lib/panel/context';
import { isUuid } from '@/lib/panel/schedule';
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

  const result = await runPanelAction(async (client, ctx) =>
    createStaff(client, ctx, {
      name: parsed.name,
      title: parsed.title,
      bio: parsed.bio,
      sortOrder: parsed.sortOrder,
      locationIds: parsed.locationIds,
      services: parsed.services,
    }),
  );
  if (!result.ok) return result;
  return { ok: true, data: { message: 'Zaposleni je dodat.', id: result.data.id } };
}

export async function updateStaffAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const staffId = String(formData.get('staffId') ?? '');
  if (!isUuid(staffId)) return { ok: false, error: 'Neispravan zahtev.' };
  const parsed = parseStaffProfileForm(formData);
  if ('error' in parsed) return { ok: false, error: parsed.error };

  const result = await runPanelAction(async (client, ctx) => {
    await updateStaff(client, ctx, {
      staffId,
      name: parsed.name,
      title: parsed.title,
      bio: parsed.bio,
      sortOrder: parsed.sortOrder,
      locationIds: parsed.locationIds,
      services: parsed.services,
    });
    return { message: 'Profil je sačuvan.' };
  });
  if (result.ok) refresh();
  return result;
}

export async function createLoginAction(_prev: LoginFormState, formData: FormData): Promise<LoginFormState> {
  const staffId = String(formData.get('staffId') ?? '');
  const email = parseEmail(formData.get('email'));
  if (!isUuid(staffId) || !email) return { ok: false, error: 'Unesite ispravan email.' };
  const rawPassword = formData.get('password');
  let password: string | null = null;
  if (typeof rawPassword === 'string' && rawPassword.length > 0) {
    if (rawPassword.length < 8 || rawPassword.length > 72) {
      return { ok: false, error: 'Lozinka mora imati između 8 i 72 znaka, ili ostavite prazno.' };
    }
    password = rawPassword;
  }

  return runPanelAction(async (client, ctx) => createStaffLogin(client, ctx, { staffId, email, password }));
}

export async function archiveStaffAction(_prev: ArchiveStaffState, formData: FormData): Promise<ArchiveStaffState> {
  const staffId = String(formData.get('staffId') ?? '');
  if (!isUuid(staffId)) return { ok: false, error: 'Neispravan zahtev.' };
  const acknowledged = formData.getAll('acknowledged').map(String).filter(isUuid);
  const result = await runPanelAction(async (client, ctx) => {
    const r = await archiveStaff(client, ctx, staffId, acknowledged);
    return r.archived ? { message: 'Zaposleni je u arhivi.' } : { message: '', upcoming: r.upcoming };
  });
  if (result.ok && !result.data.upcoming) refresh();
  return result;
}

export async function restoreStaffAction(_prev: ArchiveStaffState, formData: FormData): Promise<ArchiveStaffState> {
  const staffId = String(formData.get('staffId') ?? '');
  if (!isUuid(staffId)) return { ok: false, error: 'Neispravan zahtev.' };
  const result = await runPanelAction(async (client, ctx) => {
    await restoreStaff(client, ctx, staffId);
    return { message: 'Zaposleni je vraćen iz arhive. Proverite smene.' };
  });
  if (result.ok) refresh();
  return result;
}
