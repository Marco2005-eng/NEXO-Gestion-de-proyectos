import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {googleConfig,allowedGoogleDestination,googleFlowCookie} from '../src/features/auth/domain/google';
const config={clientId:'client.apps.googleusercontent.com',clientSecret:'test-only',redirectUrl:'http://localhost:3000/auth/callback',origin:'http://localhost:3000'};
test('Google: configuración privada completa, retorno exacto y sin redirección abierta',()=>{
 assert.equal(googleConfig({}),null);
 assert.equal(googleConfig({GOOGLE_CLIENT_ID:'id',GOOGLE_CLIENT_SECRET:'secret',GOOGLE_AUTH_REDIRECT_URL:'https://user:pass@test.invalid/auth/callback'}),null);
 assert.equal(googleConfig({GOOGLE_CLIENT_ID:'id',GOOGLE_CLIENT_SECRET:'secret',GOOGLE_AUTH_REDIRECT_URL:'http://test.invalid/auth/callback'}),null);
 assert.equal(googleConfig({GOOGLE_CLIENT_ID:'id',GOOGLE_CLIENT_SECRET:'secret',GOOGLE_AUTH_REDIRECT_URL:config.redirectUrl})?.origin,config.origin);
 assert.equal(allowedGoogleDestination('//evil.invalid'),false);assert.equal(allowedGoogleDestination('https://evil.invalid'),false);
 assert.equal(allowedGoogleDestination('/'),true);assert.equal(allowedGoogleDestination('/aceptar-invitacion?id=11111111-1111-4111-8111-111111111111&version=2'),true);
});
function harness({marker='a'.repeat(64),admission={data:{allowed:true,next:'/'},error:null},verified=true,exchangeError=false}:any={}){
 const calls:any={exchange:0,checked:0,signouts:0,deleted:0,oauth:null};
 const store={get:()=>marker?{value:marker}:undefined,delete:()=>{calls.deleted++;},set:()=>{}};
 const client={auth:{exchangeCodeForSession:async()=>{calls.exchange++;return {data:{user:{id:'user'}},error:exchangeError?{}:null};},getUser:async()=>({data:{user:{id:'user',email_confirmed_at:verified?'2026-12-10':null}},error:null}),signOut:async(options:any)=>{assert.equal(options.scope,'local');calls.signouts++;return {error:null};},signInWithOAuth:async(options:any)=>{calls.oauth=options;return {data:{url:'https://supabase.test/auth/v1/authorize'},error:null};}},rpc:async(name:string)=>{assert.equal(name,'nexo_google_login_access');calls.checked++;return admission;}};
 const deps:Record<string,any>={'next/server':{NextResponse:{redirect:(url:URL)=>new Response(null,{status:307,headers:{Location:url.toString()}})}},'next/headers':{cookies:async()=>store},'@/lib/supabase/server':{createClient:async()=>client},'@/features/auth/domain/google':{googleConfig:()=>config,allowedGoogleDestination,googleFlowCookie},'../domain/google':{googleConfig:()=>config,googleFlowCookie},'node:crypto':{randomBytes:()=>({toString:()=> 'a'.repeat(64)})},'next/navigation':{redirect:(url:string)=>{throw new Error('REDIRECT:'+url);}}};
 function load(path:string){const module={exports:{} as any};const code=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports',code)((name:string)=>{assert.ok(deps[name],name);return deps[name];},module,module.exports);return module.exports;}
 return {calls,route:load('src/app/auth/callback/route.ts'),actions:load('src/features/auth/application/google-actions.ts')};
}
const request=()=>({nextUrl:new URL('http://localhost:3000/auth/callback?code=one-use-code')});
test('Google: PKCE mediante Supabase y elección de cuenta; secreto no enviado al navegador',async()=>{
 const app=harness();await assert.rejects(app.actions.signInWithGoogle(),/REDIRECT:https:\/\/supabase/);
 assert.equal(app.calls.oauth.provider,'google');assert.equal(app.calls.oauth.options.redirectTo,config.redirectUrl);assert.equal(app.calls.oauth.options.queryParams.prompt,'select_account');assert.equal(JSON.stringify(app.calls.oauth).includes('test-only'),false);
});
test('Google: callback ajeno o intercambio fallido no da acceso',async()=>{
 const forged=harness({marker:''});assert.match((await forged.route.GET(request())).headers.get('Location'),/error=google$/);assert.equal(forged.calls.exchange,0);
 const failed=harness({exchangeError:true});await failed.route.GET(request());assert.equal(failed.calls.checked,0);assert.equal(failed.calls.signouts,1);
});
test('Google: correo sin confirmar, desconocido, consulta fallida o destino externo cierran solo la sesión local',async()=>{
 for(const options of [{verified:false},{admission:{data:{allowed:false},error:null}},{admission:{data:null,error:{code:'PGRST202'}}},{admission:{data:{allowed:true,next:'https://evil.invalid'},error:null}}]){
  const app=harness(options);const response=await app.route.GET(request());assert.equal(app.calls.signouts,1);assert.match(response.headers.get('Location'),/iniciar-sesion\?error=google_/);assert.equal(response.headers.get('Cache-Control'),'no-store');
 }
});
test('Google: cuenta autorizada entra e invitación pendiente exige aceptación explícita',async()=>{
 const active=harness();assert.equal((await active.route.GET(request())).headers.get('Location'),'http://localhost:3000/');assert.equal(active.calls.signouts,0);
 const next='/aceptar-invitacion?id=11111111-1111-4111-8111-111111111111&version=2';const invited=harness({admission:{data:{allowed:true,next},error:null}});assert.equal((await invited.route.GET(request())).headers.get('Location'),'http://localhost:3000'+next);
});
