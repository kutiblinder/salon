'use server';

import { headers } from 'next/headers';
import { refresh } from 'next/cache';
import { withTenant } from '@/lib/db';
import { getCurrentSession } from '@/lib/auth/session';
import { kickOutbox } from '@/lib/email/kick';
import { cancelClientAppointment, updateClientProfile } from '@/lib/site/account';

export type AccountResult = { ok: true } | { ok: false; error: string };

const SIGNED_OUT: AccountResult = { ok: false, error: 'Niste prijavljeni. Prijavite se ponovo.' };

async function salonUser(): Promise<{ organizationId: string; userId: string } | null> {
  const session = await getCurrentSession(await headers());
  if (!session || session.realm.kind !== 'salon') return null;
  return { organizationId: session.realm.organizationId, userId: session.user.id };
}

export async function cancelMyAppointment(id: string): Promise<AccountResult> {
  const user = await salonUser();
  if (!user) return SIGNED_OUT;
  const result = await withTenant(user.organizationId, (client) =>
    cancelClientAppointment(client, user.organizationId, user.userId, String(id)),
  );
  if (result.ok) kickOutbox(user.organizationId);
  refresh();
  return result;
}

export async function updateMyProfile(_prev: AccountResult | null, formData: FormData): Promise<AccountResult> {
  const user = await salonUser();
  if (!user) return SIGNED_OUT;
  const result = await withTenant(user.organizationId, (client) =>
    updateClientProfile(client, user.organizationId, user.userId, {
      name: formData.get('name'),
      phone: formData.get('phone'),
    }),
  );
  if (result.ok) refresh();
  return result;
}
