import {NextResponse,type NextRequest} from 'next/server';
import {cookies} from 'next/headers';
import {createClient} from '@/lib/supabase/server';
import {allowedGoogleDestination,googleConfig,googleFlowCookie} from '@/features/auth/domain/google';
export const dynamic='force-dynamic';
export async function GET(request:NextRequest){
 const config=googleConfig();
 const result=(path:string)=>{const response=NextResponse.redirect(new URL(path,config?.origin??request.nextUrl.origin));response.headers.set('Cache-Control','no-store');response.headers.set('Referrer-Policy','no-referrer');return response;};
 if(!config)return result('/iniciar-sesion?error=google_config');
 const store=await cookies();const marker=store.get(googleFlowCookie)?.value;store.delete(googleFlowCookie);
 const code=request.nextUrl.searchParams.get('code');
 if(!marker||!/^[a-f0-9]{64}$/.test(marker)||!code||code.length>2048||request.nextUrl.searchParams.has('error'))return result('/iniciar-sesion?error=google');
 const client=await createClient();
 try{
  const exchanged=await client.auth.exchangeCodeForSession(code);
  if(exchanged.error||!exchanged.data.user){await client.auth.signOut({scope:'local'});return result('/iniciar-sesion?error=google');}
  const verified=await client.auth.getUser();
  if(verified.error||!verified.data.user?.email_confirmed_at){await client.auth.signOut({scope:'local'});return result('/iniciar-sesion?error=google_access');}
  const admission=await client.rpc('nexo_google_login_access');
  if(admission.error||!admission.data?.allowed||!allowedGoogleDestination(admission.data?.next)){
   await client.auth.signOut({scope:'local'});return result('/iniciar-sesion?error='+(admission.error?'google_check':'google_access'));
  }
  return result(admission.data.next);
 }catch{await client.auth.signOut({scope:'local'}).catch(()=>{});return result('/iniciar-sesion?error=google_check');}
}
