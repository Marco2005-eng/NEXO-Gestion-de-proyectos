'use client';
import { useActionState } from 'react';
import Link from 'next/link';
import { PasswordField } from '@/components/shared/password-field';
import { requestPasswordRecovery, resetPassword, verifyPasswordRecovery } from './application/recovery-actions';
export function RequestRecoveryForm(){
 const [state,action,pending]=useActionState(requestPasswordRecovery,{message:''});
 return <form action={action}><label>Correo de tu cuenta<input name="email" type="email" required maxLength={254} autoComplete="email" placeholder="tu@correo.com"/></label>{state.message&&<p className="notice" role="status">{state.message}</p>}<button disabled={pending}>{pending?'Enviando…':'Enviar enlace de recuperación'}</button><Link href="/iniciar-sesion">Volver a iniciar sesión</Link></form>;
}
export function VerifyRecoveryForm({token}:{token:string}){
 const [state,action,pending]=useActionState(verifyPasswordRecovery,{message:''});
 return <form action={action}><input type="hidden" name="token_hash" value={token}/><p>Continúa para comprobar el enlace y elegir una nueva contraseña.</p>{state.message&&<p className="notice" role="alert">{state.message}</p>}<button disabled={pending}>{pending?'Verificando…':'Continuar con el cambio'}</button><Link href="/recuperar-contrasena">Solicitar otro enlace</Link></form>;
}
export function ResetPasswordForm(){
 const [state,action,pending]=useActionState(resetPassword,{message:''});
 return <form action={action}><PasswordField label="Nueva contraseña" name="password" required minLength={10} maxLength={128} autoComplete="new-password"/><PasswordField label="Repite la nueva contraseña" name="password_confirmation" required minLength={10} maxLength={128} autoComplete="new-password"/><small className="form-help">Usa al menos 10 caracteres. Después ingresarás con tu nueva contraseña.</small>{state.message&&<p className="notice" role="alert">{state.message}</p>}<button disabled={pending}>{pending?'Guardando…':'Guardar nueva contraseña'}</button></form>;
}
