import {pathToFileURL} from 'node:url';
class GoogleConfigError extends Error {}
export function redirectUrl(value){const url=new URL(value);if(url.username||url.password||url.search||url.hash||url.pathname!=='/auth/callback'||(url.protocol!=='https:'&&!(url.protocol==='http:'&&['localhost','127.0.0.1'].includes(url.hostname))))throw new GoogleConfigError('Cada retorno debe usar HTTPS (o localhost HTTP) y la ruta /auth/callback, sin parámetros.');return url.toString();}
export function googleSetup(env,current={}){
 const id=env.GOOGLE_CLIENT_ID?.trim(),secret=env.GOOGLE_CLIENT_SECRET?.trim();
 if(!id||!secret||!env.GOOGLE_AUTH_REDIRECT_URL)throw new GoogleConfigError('Completa GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET y GOOGLE_AUTH_REDIRECT_URL en .env.local.');
 if(!/^[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(id))throw new GoogleConfigError('GOOGLE_CLIENT_ID debe ser el identificador del cliente OAuth web de Google.');
 const host=new URL(env.NEXT_PUBLIC_SUPABASE_URL||'').hostname;
 const ref=env.SUPABASE_PROJECT_REF?.trim()||(host.endsWith('.supabase.co')?host.split('.')[0]:'');
 if(!/^[a-z0-9]{20}$/.test(ref))throw new GoogleConfigError('Indica SUPABASE_PROJECT_REF para identificar el proyecto correcto.');
 const urls=[env.GOOGLE_AUTH_REDIRECT_URL,...(env.GOOGLE_AUTH_ADDITIONAL_REDIRECT_URLS||'').split(',').filter(Boolean)].map(v=>redirectUrl(v.trim()));
 const existing=typeof current.uri_allow_list==='string'?current.uri_allow_list.split(',').map(v=>v.trim()).filter(Boolean):[];
 return {ref,patch:{external_google_enabled:true,external_google_client_id:id,external_google_secret:secret,external_google_skip_nonce_check:false,external_google_email_optional:false,disable_signup:true,uri_allow_list:[...new Set([...existing,...urls])].join(',')}};
}
export async function configureGoogleAuth(env=process.env,fetcher=fetch){
 const token=env.SUPABASE_ACCESS_TOKEN?.trim();if(!token)throw new GoogleConfigError('Para configurar desde .env necesitas SUPABASE_ACCESS_TOKEN (token personal de administración, no la Secret key). También puedes configurar el proveedor manualmente en Supabase.');
 const initial=googleSetup(env);const endpoint='https://api.supabase.com/v1/projects/'+initial.ref+'/config/auth';
 const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
 const current=await fetcher(endpoint,{headers,signal:AbortSignal.timeout(15000)});
 if(!current.ok)throw new GoogleConfigError('No se pudo leer la configuración de Supabase (HTTP '+current.status+'). Revisa el token y el proyecto.');
 const plan=googleSetup(env,await current.json());
 const response=await fetcher(endpoint,{method:'PATCH',headers,body:JSON.stringify(plan.patch),signal:AbortSignal.timeout(15000)});
 if(!response.ok)throw new GoogleConfigError('Supabase rechazó la configuración (HTTP '+response.status+'). No se muestran credenciales ni respuestas privadas.');
 return {projectRef:plan.ref};
}
async function main(){
 try{const result=await configureGoogleAuth();console.log('Google configurado en el proyecto '+result.projectRef+'. Registro público deshabilitado. No se modificó Site URL ni se eliminaron los retornos existentes.');}
 catch(error){console.error(error instanceof GoogleConfigError?error.message:'No se pudo completar la configuración. Revisa la conexión y las URLs; no se muestran respuestas privadas.');process.exitCode=1;}
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)void main();
