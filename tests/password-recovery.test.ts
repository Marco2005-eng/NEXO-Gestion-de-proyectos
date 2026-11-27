import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {invitationUrl} from '../src/features/invitations/domain';
import {recoveryEmail} from '../src/features/auth/application/recovery-email';

function actions({exists=true,claimed=true,session=null,verified=true}:{exists?:boolean;claimed?:boolean;session?:any;verified?:boolean}={}){
 const calls:{links:string[];tickets:number;mail:any[];cookies:any[]}={links:[],tickets:0,mail:[],cookies:[]};
 const cookieStore={set:(...args:any[])=>calls.cookies.push(args),delete:()=>{}};
 const admin={rpc:async()=>({data:claimed,error:null}),auth:{admin:{generateLink:async(params:any)=>{calls.links.push(params.type);return exists?{data:{properties:{hashed_token:'a'.repeat(64)}},error:null}:{data:{properties:null},error:{code:'user_not_found'}};}}},from:()=>({insert:()=>{calls.tickets++;return {select:()=>({single:async()=>({data:{id:'11111111-1111-4111-8111-111111111111'},error:null})})};}})};
 const client={auth:{verifyOtp:async()=>verified?{data:{user:{id:'user'}},error:null}:{data:{user:null},error:{message:'expired'}}}};
 const dependencies:Record<string,unknown>={
  'node:crypto':{createHash:()=>({update:()=>({digest:()=> 'a'.repeat(64)})})},
  'next/headers':{headers:async()=>new Headers(),cookies:async()=>cookieStore},
  'next/navigation':{redirect:(url:string)=>{throw new Error('REDIRECT:'+url);}},
  '@/lib/supabase/server':{createClient:async()=>client},'@/lib/supabase/admin':{createAdminClient:()=>admin},
  '@/features/invitations/domain':{invitationUrl},'./recovery-email':{recoveryEmail},
  './recovery-session':{recoveryCookie:'nexo-password-recovery',recoverySession:async()=>session},
 };
 const module={exports:{} as any};const code=ts.transpileModule(readFileSync('src/features/auth/application/recovery-actions.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',code)((name:string)=>{assert.ok(name in dependencies,'Unexpected dependency '+name);return dependencies[name];},module,module.exports);
 return {api:module.exports,calls};
}
function credentials(t:any){const key=process.env.RESEND_API_KEY,secret=process.env.SUPABASE_SECRET_KEY;process.env.RESEND_API_KEY='fake';process.env.SUPABASE_SECRET_KEY='fake';t.after(()=>{if(key===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=key;if(secret===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=secret;});}
test('recuperación: correo existente y desconocido reciben la misma respuesta y solo se usa recovery',async(t)=>{
 credentials(t);let sends=0;t.mock.method(globalThis,'fetch',async()=>{sends++;return new Response('{}',{status:200});});
 const form=new FormData();form.set('email','user@example.test');
 const known=actions();const unknown=actions({exists:false});
 assert.deepEqual(await known.api.requestPasswordRecovery({},form),await unknown.api.requestPasswordRecovery({},form));
 assert.deepEqual(known.calls.links,['recovery']);assert.equal(sends,1);
});
test('recuperación: el límite de solicitudes evita generar tokens y enviar mensajes',async(t)=>{
 credentials(t);t.mock.method(globalThis,'fetch',async()=>{throw new Error('No debe enviarse');});
 const app=actions({claimed:false});const form=new FormData();form.set('email','user@example.test');
 const result=await app.api.requestPasswordRecovery({},form);assert.equal(result.ok,true);assert.equal(app.calls.links.length,0);
});
test('recuperación: token vencido no genera permiso; token válido crea cookie HttpOnly con duración limitada',async()=>{
 const form=new FormData();form.set('token_hash','a'.repeat(64));const expired=actions({verified:false});
 await expired.api.verifyPasswordRecovery({},form);assert.equal(expired.calls.tickets,0);assert.equal(expired.calls.cookies.length,0);
 const valid=actions();await assert.rejects(valid.api.verifyPasswordRecovery({},form),/REDIRECT:\/restablecer-contrasena/);
 assert.equal(valid.calls.tickets,1);assert.equal(valid.calls.cookies[0][2].httpOnly,true);assert.equal(valid.calls.cookies[0][2].maxAge,600);
});
test('recuperación: no se cambia una contraseña sin permiso verificado ni con confirmación distinta',async()=>{
 const form=new FormData();form.set('password','UnaClaveNueva123!');form.set('password_confirmation','otra');
 const app=actions();assert.match((await app.api.resetPassword({},form)).message,/coincidir/);
 form.set('password_confirmation','UnaClaveNueva123!');assert.match((await app.api.resetPassword({},form)).message,/venció/);
});
test('correo de recuperación conserva el diseño y escapa el enlace',()=>{
 const email=recoveryEmail('https://nexo.mundosubs.net.pe/restablecer-contrasena?token_hash=abc&x="bad"');
 assert.ok(email.html.includes('#3159d8'));assert.ok(email.html.includes('&amp;x=&quot;bad&quot;'));assert.ok(email.text.includes('Si no lo solicitaste'));assert.ok(!email.html.includes('rol en el proyecto'));
});
