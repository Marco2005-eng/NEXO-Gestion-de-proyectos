'use client';
import { useActionState } from 'react';
import { PasswordField } from '@/components/shared/password-field';
import { acceptInvitation, verifyInvitation } from './accept-actions';
export function InvitationVerifyForm({ id, version, token, type }: { id: string; version: string; token: string; type: string }) {
  const [state, action, pending] = useActionState(verifyInvitation, { message: '' });
  return <form action={action}><input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={version}/><input type="hidden" name="token_hash" value={token}/><input type="hidden" name="type" value={type}/><p>Continúa para verificar tu correo y consultar el proyecto al que te invitaron.</p>{state.message&&<p className="notice" role="alert">{state.message}</p>}<button disabled={pending}>{pending?'Verificando…':'Continuar con la invitación'}</button><small className="form-help">Tu acceso al proyecto se asignará cuando confirmes la aceptación.</small></form>;
}
export function InvitationAcceptForm({ id, version, requiresPassword }: { id: string; version: number; requiresPassword: boolean }) {
  const [state, action, pending] = useActionState(acceptInvitation, { message: '' });
  return <form action={action}><input type="hidden" name="id" value={id}/><input type="hidden" name="version" value={version}/>{requiresPassword?<><PasswordField label="Crea tu contraseña" name="password" required minLength={10} maxLength={128} autoComplete="new-password"/><PasswordField label="Repite la contraseña" name="password_confirmation" required minLength={10} maxLength={128} autoComplete="new-password"/><small className="form-help">Usa al menos 10 caracteres.</small></>:<p>Ya tienes una cuenta. Conservaremos tu contraseña y los accesos que tenías.</p>}{state.message&&<p className="notice" role="alert">{state.message}</p>}<button disabled={pending}>{pending?'Guardando…':'Aceptar y entrar al proyecto'}</button></form>;
}
