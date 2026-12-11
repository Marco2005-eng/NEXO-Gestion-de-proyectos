"use server";
import {randomBytes} from 'node:crypto';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {googleConfig,googleFlowCookie} from '../domain/google';
export async function signInWithGoogle(){
 const config=googleConfig();if(!config)redirect('/iniciar-sesion?error=google_config');
 let destination='';
 try{const client=await createClient();const result=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo:config.redirectUrl,scopes:'openid email profile',queryParams:{prompt:'select_account'},skipBrowserRedirect:true}});
 if(result.error||!result.data.url)redirect('/iniciar-sesion?error=google');
 destination=result.data.url;
 const store=await cookies();store.set(googleFlowCookie,randomBytes(32).toString('hex'),{httpOnly:true,sameSite:'lax',secure:config.origin.startsWith('https:'),maxAge:600,path:'/'});
 }catch{redirect('/iniciar-sesion?error=google');}
 redirect(destination);
}
