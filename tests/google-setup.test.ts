import {test} from 'node:test';
import assert from 'node:assert/strict';
// @ts-expect-error script ESM ejecutable sin declaración TypeScript
import {googleSetup,configureGoogleAuth} from '../scripts/configure-google-auth.mjs';
const env={NEXT_PUBLIC_SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',GOOGLE_CLIENT_ID:'123-client.apps.googleusercontent.com',GOOGLE_CLIENT_SECRET:'not-a-real-secret',GOOGLE_AUTH_REDIRECT_URL:'http://localhost:3000/auth/callback',SUPABASE_ACCESS_TOKEN:'not-a-real-token'};
test('configuración Google: conserva retornos, cierra registro y nunca deshabilita nonce',()=>{
 const setup=googleSetup(env,{uri_allow_list:'https://nexo.test/aceptar-invitacion'});assert.equal(setup.patch.disable_signup,true);assert.equal(setup.patch.external_google_skip_nonce_check,false);assert.match(setup.patch.uri_allow_list,/aceptar-invitacion/);assert.match(setup.patch.uri_allow_list,/localhost:3000/);assert.equal('site_url' in setup.patch,false);
 assert.throws(()=>googleSetup({...env,GOOGLE_AUTH_REDIRECT_URL:'https://nexo.test/auth/callback?next=evil'}));
});
test('configuración Google: consulta y parchea únicamente la Management API; no devuelve secretos',async()=>{
 const calls:any[]=[];const result=await configureGoogleAuth(env,async(url:string,options:any)=>{calls.push({url,...options});return new Response(JSON.stringify({uri_allow_list:'https://nexo.test/auth/callback'}),{status:200});});
 assert.equal(calls.length,2);assert.equal(calls[1].method,'PATCH');assert.equal(calls[1].url,'https://api.supabase.com/v1/projects/abcdefghijklmnopqrst/config/auth');assert.equal(JSON.stringify(result).includes(env.GOOGLE_CLIENT_SECRET),false);
 await assert.rejects(configureGoogleAuth({...env,SUPABASE_ACCESS_TOKEN:''},async()=>{throw new Error('No debe contactar con el servidor');}));
});
