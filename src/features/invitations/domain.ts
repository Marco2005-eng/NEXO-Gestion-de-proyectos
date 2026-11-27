export type InvitationRecord = {
  id: string; organization_id: string; project_id: string; role_id: string;
  email: string; display_name: string; message: string; invited_by: string;
  auth_user_id: string | null; requires_password: boolean;
  status: 'sending' | 'sent' | 'failed' | 'accepted' | 'revoked';
  version: number; send_attempts: number; expires_at: string; created_at: string; last_attempt_at: string;
};
export const invitationStatus = (invitation: InvitationRecord) => invitation.status === 'accepted' ? 'Aceptada'
  : invitation.status === 'revoked' ? 'Cancelada' : invitation.status === 'failed' ? 'No enviada'
  : new Date(invitation.expires_at).getTime() <= Date.now() ? 'Vencida'
  : invitation.status === 'sending' ? 'Preparando envío' : 'Enviada';
export function invitationInput(form: FormData) {
  const input = { projectId: String(form.get('project_id') ?? ''), email: String(form.get('email') ?? '').trim().toLowerCase(), roleCode: String(form.get('role_code') ?? 'member'), displayName: String(form.get('display_name') ?? '').trim(), message: String(form.get('message') ?? '').trim() };
  if (!/^[0-9a-f-]{36}$/i.test(input.projectId) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email) || input.email.length > 254 || input.displayName.length > 150 || input.message.length > 1000 || !input.roleCode || input.roleCode.length > 80) throw new Error('Revisa el correo, proyecto, rol y mensaje.');
  return input;
}
export function invitationUrl(origin: string, id: string, version: number, token: string, type: 'invite' | 'magiclink') {
  const base = new URL(origin);
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && ['localhost','127.0.0.1'].includes(base.hostname))) throw new Error('Configura una URL pública segura para Nexo.');
  if (base.username || base.password || base.pathname !== '/' || base.search || base.hash) throw new Error('Configura solo el origen público de Nexo.');
  const url = new URL('/aceptar-invitacion', base.origin);
  url.search = new URLSearchParams({ id, version: String(version), token_hash: token, type }).toString();
  return url.toString();
}
