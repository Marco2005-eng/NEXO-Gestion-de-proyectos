import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { recoverySession } from '@/features/auth/application/recovery-session';
import { ResetPasswordForm, VerifyRecoveryForm } from '@/features/auth/recovery-forms';
export const metadata:Metadata={title:'Nueva contraseña | Nexo',robots:{index:false,follow:false},referrer:'no-referrer'};
export const dynamic='force-dynamic';
export default async function ResetPage({searchParams}:{searchParams:Promise<{token_hash?:string}>}){
 const params=await searchParams;let session=null;
 try{session=await recoverySession();}catch{ /* A fresh email link can still be verified explicitly. */ }
 if(params.token_hash){if(session)redirect('/restablecer-contrasena');return <main className="login card"><span className="eyebrow">Nexo</span><h2>Cambia tu contraseña</h2><VerifyRecoveryForm token={params.token_hash}/></main>;}
 return <main className="login card"><span className="eyebrow">Nexo</span><h2>Nueva contraseña</h2>{session?<><p className="muted">Cuenta verificada: {session.user.email}</p><ResetPasswordForm/></>:<><p>Abre el enlace de tu correo. Si ya venció, solicita uno nuevo.</p><Link className="button primary" href="/recuperar-contrasena">Solicitar enlace</Link></>}</main>;
}
