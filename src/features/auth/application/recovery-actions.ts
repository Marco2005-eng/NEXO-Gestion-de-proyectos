'use server';
import { createHash } from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { invitationUrl } from '@/features/invitations/domain';
import { recoveryEmail } from './recovery-email';
import { recoveryCookie, recoverySession } from './recovery-session';
export type RecoveryState={message:string;ok?:boolean};
const genericMessage='Si el correo corresponde a una cuenta, recibirás un enlace para restablecer tu contraseña. Revisa también la carpeta de spam.';
export async function requestPasswordRecovery(_previous:RecoveryState,form:FormData):Promise<RecoveryState>{
 const email=String(form.get('email')??'').trim().toLowerCase();
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254)return {message:'Ingresa un correo válido.'};
 try{
  if(!process.env.RESEND_API_KEY||!process.env.SUPABASE_SECRET_KEY)return {ok:false,message:'La recuperación de contraseña aún no está habilitada en este entorno. Consulta al administrador.'};
  const origin=new URL(invitationUrl(process.env.NEXO_SITE_URL||'https://nexo.mundosubs.net.pe','check',1,'check','invite')).origin;
  const admin=createAdminClient();const requestHeaders=await headers();
  const ip=(requestHeaders.get('x-vercel-forwarded-for')||requestHeaders.get('x-forwarded-for')||'unknown').split(',')[0].trim();
  const hash=(value:string)=>createHash('sha256').update(value).digest('hex');
  const claim=await admin.rpc('nexo_claim_password_recovery',{p_email_hash:hash(email),p_ip_hash:hash(ip)});
  if(claim.error)return {ok:false,message:'La recuperación no está disponible temporalmente. Intenta nuevamente más tarde.'};
  if(claim.data!==true)return {ok:true,message:genericMessage};
  const callback=new URL('/restablecer-contrasena',origin);
  const generated=await admin.auth.admin.generateLink({type:'recovery',email,options:{redirectTo:callback.toString()}});
  if(generated.error||!generated.data.properties?.hashed_token)return {ok:true,message:genericMessage};
  callback.searchParams.set('token_hash',generated.data.properties.hashed_token);
  const body=recoveryEmail(callback.toString());
  const delivery=await fetch('https://api.resend.com/emails',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{Authorization:`Bearer ${process.env.RESEND_API_KEY}`,'Content-Type':'application/json'},body:JSON.stringify({from:process.env.RESEND_FROM_EMAIL||'Nexo <invitaciones@correo.nexo.mundosubs.net.pe>',to:[email],...body})});
  if(!delivery.ok)console.error('Nexo: proveedor de recuperación no disponible',delivery.status);
 }catch{ /* Same public response for unknown accounts, rate limits and upstream failures. */ }
 return {ok:true,message:genericMessage};
}
export async function verifyPasswordRecovery(_previous:RecoveryState,form:FormData):Promise<RecoveryState>{
 const token=String(form.get('token_hash')??'');
 if(!/^[a-zA-Z0-9_-]{20,256}$/.test(token))return {message:'El enlace no es válido. Solicita uno nuevo.'};
 try{
  const client=await createClient();const result=await client.auth.verifyOtp({token_hash:token,type:'recovery'});
  if(result.error||!result.data.user)return {message:'El enlace venció o ya se utilizó. Solicita uno nuevo.'};
  const admin=createAdminClient();
  const ticket=await admin.from('password_recovery_tickets').insert({user_id:result.data.user.id}).select('id').single();
  if(ticket.error||!ticket.data)return {message:'No se pudo iniciar el cambio de contraseña. Solicita otro enlace.'};
  (await cookies()).set(recoveryCookie,ticket.data.id,{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'lax',path:'/restablecer-contrasena',maxAge:600});
 }catch{return {message:'No se pudo verificar el enlace. Intenta nuevamente.'};}
 redirect('/restablecer-contrasena');
}
export async function resetPassword(_previous:RecoveryState,form:FormData):Promise<RecoveryState>{
 const password=String(form.get('password')??'');
 if(password.length<10||password.length>128||password!==form.get('password_confirmation'))return {message:'Las contraseñas deben coincidir y tener entre 10 y 128 caracteres.'};
 const session=await recoverySession();if(!session)return {message:'El permiso de recuperación venció. Solicita otro enlace.'};
 const claim=await session.admin.from('password_recovery_tickets').update({consumed_at:new Date().toISOString()}).eq('id',session.ticket).eq('user_id',session.user.id).is('consumed_at',null).gt('expires_at',new Date().toISOString()).select('id');
 if(claim.error||!claim.data?.length)return {message:'Este enlace ya se utilizó o venció. Solicita otro.'};
 let updated=false;
 try{const result=await session.client.auth.updateUser({password});updated=!result.error;}catch{ /* Restore the single-use grant so a network failure can be retried. */ }
 if(!updated){
  await session.admin.from('password_recovery_tickets').update({consumed_at:null}).eq('id',session.ticket).eq('user_id',session.user.id);
  return {message:'No se pudo guardar. Usa una contraseña nueva que cumpla las reglas de tu cuenta.'};
 }
 (await cookies()).delete({name:recoveryCookie,path:'/restablecer-contrasena'});
 await session.client.auth.signOut({scope:'global'});
 redirect('/iniciar-sesion?updated=password');
}
