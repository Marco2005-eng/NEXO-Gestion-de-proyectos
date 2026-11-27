'use server';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';

export type AcceptState = { message: string };
const validId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

export async function verifyInvitation(_previous: AcceptState, form: FormData): Promise<AcceptState> {
  const id = String(form.get('id') ?? '');
  const version = Number(form.get('version'));
  const token = String(form.get('token_hash') ?? '');
  const type = String(form.get('type'));
  if (!validId(id) || !Number.isInteger(version) || version < 1 || !/^[a-zA-Z0-9_-]{20,256}$/.test(token) || !['invite','magiclink'].includes(type)) return { message: 'El enlace no es válido. Solicita un nuevo envío.' };
  let verified = false;
  try {
    const admin = createAdminClient();
    const { data: invitation } = await admin.from('email_invitations').select('status,version,expires_at,auth_user_id').eq('id', id).single();
    if (!invitation || invitation.status !== 'sent' || invitation.version !== version || new Date(invitation.expires_at).getTime() <= Date.now()) return { message: 'La invitación venció, fue cancelada o reemplazada. Solicita un reenvío.' };
    const client = await createClient();
    const result = await client.auth.verifyOtp({ token_hash: token, type: type as 'invite'|'magiclink' });
    verified = !result.error && Boolean(result.data.user && result.data.user.id === invitation.auth_user_id);
  } catch { return { message: 'No se pudo verificar el enlace. Intenta nuevamente.' }; }
  if (!verified) return { message: 'El enlace venció o ya fue utilizado. Si ya lo abriste, vuelve a la página de aceptación; de lo contrario solicita un reenvío.' };
  redirect(`/aceptar-invitacion?id=${id}&version=${version}`);
}

export async function acceptInvitation(_previous: AcceptState, form: FormData): Promise<AcceptState> {
  const id = String(form.get('id') ?? '');
  const version = Number(form.get('version'));
  if (!validId(id) || !Number.isInteger(version) || version < 1) return { message: 'Invitación no válida.' };
  const client = await createClient();
  const { data: identity } = await client.auth.getUser();
  if (!identity.user) return { message: 'Tu sesión venció. Abre nuevamente el enlace de invitación.' };
  const admin = createAdminClient();
  const { data: invitation } = await admin.from('email_invitations').select('email,auth_user_id,status,version,expires_at,requires_password').eq('id', id).single();
  if (!invitation || invitation.auth_user_id !== identity.user.id || invitation.email !== identity.user.email?.toLowerCase()) return { message: 'Esta invitación no corresponde a tu cuenta.' };
  if (invitation.status === 'accepted') redirect('/');
  if (invitation.status !== 'sent' || invitation.version !== version || new Date(invitation.expires_at).getTime() <= Date.now()) return { message: 'Esta invitación ya no está vigente. Solicita un nuevo envío.' };
  if (invitation.requires_password) {
    const password = String(form.get('password') ?? '');
    if (password.length < 10 || password.length > 128 || password !== form.get('password_confirmation')) return { message: 'Las contraseñas deben coincidir y tener entre 10 y 128 caracteres.' };
    const updated = await client.auth.updateUser({ password });
    if (updated.error) return { message: 'No se pudo guardar la contraseña. Usa una contraseña nueva que cumpla las reglas de tu organización.' };
    const saved = await admin.from('email_invitations').update({ requires_password: false }).eq('id', id).eq('version', version).eq('auth_user_id', identity.user.id);
    if (saved.error) return { message: 'La contraseña fue guardada. Actualiza la página antes de continuar.' };
  }
  const accepted = await client.rpc('nexo_accept_email_invitation', { p_id: id, p_version: version });
  if (accepted.error) return { message: accepted.error.message || 'No se pudo aceptar la invitación. Consulta al administrador.' };
  revalidatePath('/', 'layout');
  redirect('/');
}
