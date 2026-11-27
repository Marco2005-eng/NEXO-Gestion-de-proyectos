'use server';
import { revalidatePath } from 'next/cache';
import { requireUser } from '@/features/auth/application/session';
import { createAdminClient } from '@/lib/supabase/admin';
import { invitationInput, invitationUrl, type InvitationRecord } from './domain';
import { invitationEmail } from './email-template';

type Result = { ok: boolean; message: string };
const siteUrl = () => process.env.NEXO_SITE_URL || 'https://nexo.mundosubs.net.pe';
const configured = () => Boolean(process.env.RESEND_API_KEY && process.env.SUPABASE_SECRET_KEY);

export async function listInvitations(organizationId: string) {
  const { client } = await requireUser();
  const response = await client.from('email_invitations').select('id,organization_id,project_id,role_id,email,display_name,message,invited_by,auth_user_id,requires_password,status,version,send_attempts,created_at,last_attempt_at,expires_at').eq('organization_id', organizationId).order('created_at', { ascending: false }).limit(100);
  return { ok: !response.error, ready: configured(), message: response.error ? 'Las invitaciones todavía no están disponibles. Contacta al administrador.' : '', invitations: (response.data ?? []) as InvitationRecord[] };
}

async function deliver(invitation: InvitationRecord, inviterName: string): Promise<Result> {
  const admin = createAdminClient();
  let type: 'invite' | 'magiclink' = 'invite';
  let generated = await admin.auth.admin.generateLink({ type, email: invitation.email, options: { redirectTo: new URL('/aceptar-invitacion', siteUrl()).toString(), data: { display_name: invitation.display_name || invitation.email.split('@')[0] } } });
  if (generated.error && ['email_exists', 'user_already_exists'].includes(generated.error.code ?? '')) {
    type = 'magiclink';
    generated = await admin.auth.admin.generateLink({ type, email: invitation.email, options: { redirectTo: new URL('/aceptar-invitacion', siteUrl()).toString() } });
  }
  if (generated.error || !generated.data.properties?.hashed_token || !generated.data.user) throw new Error('No se pudo generar la invitación. Revisa la configuración de autenticación.');
  const url = invitationUrl(siteUrl(), invitation.id, invitation.version, generated.data.properties.hashed_token, type);
  const [project, organization, role] = await Promise.all([
    admin.from('projects').select('name').eq('id', invitation.project_id).single(),
    admin.from('organizations').select('name').eq('id', invitation.organization_id).single(),
    admin.from('roles').select('name').eq('id', invitation.role_id).single(),
  ]);
  if (project.error || organization.error || role.error) throw new Error('No se pudieron consultar los datos del proyecto.');
  // Persist the bound account before sending. No membership or role is granted here.
  const bound = await admin.from('email_invitations').update({ auth_user_id: generated.data.user.id, requires_password: type === 'invite' || invitation.requires_password, status: 'sent' }).eq('id', invitation.id).eq('version', invitation.version).eq('status', 'sending').select('id');
  if (bound.error || !bound.data?.length) throw new Error('La invitación cambió o fue cancelada. Actualiza la lista.');
  const body = invitationEmail({ name: invitation.display_name, organization: organization.data.name, project: project.data.name, role: role.data.name, inviter: inviterName, message: invitation.message, url });
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(15000),
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'Idempotency-Key': `nexo-invite/${invitation.id}/${invitation.version}` },
    body: JSON.stringify({ from: process.env.RESEND_FROM_EMAIL || 'Nexo <invitaciones@correo.nexo.mundosubs.net.pe>', to: [invitation.email], ...body }),
  });
  if (!response.ok) throw new Error('El proveedor no aceptó el envío. Comprueba la clave y el dominio de correo de Nexo.');
  const sent = await response.json() as { id?: string };
  // Provider metadata is optional; a successfully sent invitation remains usable if this write fails.
  await admin.from('email_invitations').update({ provider_message_id: sent.id ?? null }).eq('id', invitation.id).eq('version', invitation.version).eq('status', 'sent');
  return { ok: true, message: 'Invitación enviada. El acceso se asignará cuando el destinatario la acepte.' };
}

async function prepareAndSend(params: Record<string, unknown>): Promise<Result> {
  const { client, user } = await requireUser();
  if (!configured()) return { ok: false, message: 'El envío de invitaciones aún no está configurado en este entorno.' };
  // Validate the configured origin before creating an account or invitation.
  try { invitationUrl(siteUrl(), 'check', 1, 'check', 'invite'); } catch { return { ok: false, message: 'La dirección pública de Nexo no está configurada correctamente.' }; }
  const prepared = await client.rpc('nexo_prepare_email_invitation', params);
  if (prepared.error || !prepared.data) return { ok: false, message: prepared.error?.code === 'PGRST202' ? 'Las invitaciones todavía no están disponibles. Contacta al administrador.' : prepared.error?.message ?? 'No se pudo preparar la invitación.' };
  const invitation = prepared.data as InvitationRecord;
  try {
    const profile = await client.from('profiles').select('display_name').eq('id', user.id).single();
    const result = await deliver(invitation, String(profile.data?.display_name || 'La administración del proyecto'));
    revalidatePath('/administracion');
    return result;
  } catch (error) {
    // Keep the record for retry; never delete an account, membership or existing access.
    await createAdminClient().from('email_invitations').update({ status: 'failed' }).eq('id', invitation.id).eq('version', invitation.version).in('status', ['sending','sent']);
    return { ok: false, message: error instanceof Error && error.name !== 'TimeoutError' ? error.message : 'No se pudo confirmar el envío. Actualiza la lista y solicita un reenvío si es necesario.' };
  }
}

export async function sendInvitation(form: FormData): Promise<Result> {
  try {
    const input = invitationInput(form);
    return await prepareAndSend({ p_project_id: input.projectId, p_email: input.email, p_role_code: input.roleCode, p_display_name: input.displayName, p_message: input.message });
  } catch { return { ok: false, message: 'No se pudo enviar la invitación. Revisa los datos y la conexión.' }; }
}
export async function resendInvitation(id: string): Promise<Result> {
  return prepareAndSend({ p_project_id: null, p_email: '', p_invitation_id: id });
}
export async function revokeInvitation(id: string): Promise<Result> {
  const { client } = await requireUser();
  const { error } = await client.rpc('nexo_revoke_email_invitation', { p_id: id });
  revalidatePath('/administracion');
  return { ok: !error, message: error ? 'No se pudo cancelar la invitación. Revisa tus permisos y actualiza la lista.' : 'Invitación cancelada. El enlace ya no otorga acceso al proyecto.' };
}
