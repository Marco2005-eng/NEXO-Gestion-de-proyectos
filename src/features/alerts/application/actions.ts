'use server';

import { revalidatePath } from 'next/cache';
import { requireUser } from '@/features/auth/application/session';
import type { MutationResult } from '@/features/workspace/application/actions';

export async function snoozeAlertAction(alertKey: string, hours = 24): Promise<MutationResult> {
  const { client } = await requireUser();
  if (!alertKey) {
    return { ok: false, message: 'Identificador de alerta inválido.' };
  }

  const { error } = await client.rpc('nexo_snooze_alert', {
    p_alert_key: alertKey,
    p_hours: hours,
  });

  if (error) {
    return { ok: false, message: error.message };
  }

  revalidatePath('/', 'layout');
  revalidatePath('/alertas');
  return { ok: true, message: `Alerta silenciada por ${hours} horas.` };
}
