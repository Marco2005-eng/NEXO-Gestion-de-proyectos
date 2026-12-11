export const googleFlowCookie='nexo-google-login';
export function googleConfig(env:Record<string,string|undefined>=process.env){
 const id=env.GOOGLE_CLIENT_ID?.trim(),secret=env.GOOGLE_CLIENT_SECRET?.trim(),redirect=env.GOOGLE_AUTH_REDIRECT_URL?.trim();
 if(!id||!secret||!redirect)return null;
 try{const url=new URL(redirect);if(url.username||url.password||url.search||url.hash||url.pathname!=='/auth/callback')return null;
 if(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname)))return null;
 return {clientId:id,clientSecret:secret,redirectUrl:url.toString(),origin:url.origin};
 }catch{return null;}
}
export function allowedGoogleDestination(value:unknown):value is string{
 return value==='/'||(typeof value==='string'&&/^\/aceptar-invitacion\?id=[0-9a-f-]{36}&version=[1-9][0-9]*$/i.test(value));
}
export const googleErrors:Record<string,string>={
 google_config:'El acceso con Google todavía no está habilitado. Puedes usar tu correo y contraseña.',
 google:'No se pudo completar el acceso con Google. Intenta otra vez o usa tu contraseña.',
 google_access:'Este correo no tiene un acceso autorizado a Nexo. Revisa tu invitación o contacta al administrador.',
 google_check:'No pudimos verificar tu autorización. Intenta nuevamente o contacta al administrador.',
};
