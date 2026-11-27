import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { invitationInput, invitationUrl } from '../src/features/invitations/domain';
import { invitationEmail } from '../src/features/invitations/email-template';

function subject(authorized: boolean, existing = false) {
 const writes: Array<Record<string, unknown>> = [];
 const linkTypes: string[] = [];
 const invitation = {id:'11111111-1111-4111-8111-111111111111',version:1,email:'recipient@example.test',project_id:'project',organization_id:'org',role_id:'role',display_name:'Destinatario',message:'Bienvenido',requires_password:false};
 function from(table: string) {
   let values: Record<string, unknown>|undefined;
   const query: any = {};
   for (const method of ['select','eq','in']) query[method]=()=>query;
   query.update=(value: Record<string,unknown>)=>{values=value;writes.push({table,...value});return query;};
   query.single=async()=>({data:{name:table,display_name:'Remitente'},error:null});
   query.then=(resolve:any)=>Promise.resolve({data:values?[{id:invitation.id}]:[],error:null}).then(resolve);
   return query;
 }
 const client={from,rpc:async()=>authorized?{data:invitation,error:null}:{data:null,error:{message:'No tienes permiso',code:'P0001'}}};
 const admin={from,auth:{admin:{generateLink:async(params:{type:string})=>{
   linkTypes.push(params.type);
   if(existing&&params.type==='invite')return {data:{user:null,properties:null},error:{code:'email_exists'}};
   return {data:{user:{id:'auth-user'},properties:{hashed_token:'a'.repeat(64)}},error:null};
 }}}};
 const dependencies: Record<string,unknown>={
   'next/cache':{revalidatePath:()=>{}},
   '@/features/auth/application/session':{requireUser:async()=>({client,user:{id:'actor'}})},
   '@/lib/supabase/admin':{createAdminClient:()=>admin},
   './domain':{invitationInput,invitationUrl},'./email-template':{invitationEmail},
 };
 const module={exports:{} as {sendInvitation:(form:FormData)=>Promise<{ok:boolean;message:string}>}};
 const code=ts.transpileModule(readFileSync('src/features/invitations/actions.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 new Function('require','module','exports',code)((name:string)=>{assert.ok(name in dependencies);return dependencies[name];},module,module.exports);
 const form=new FormData();form.set('project_id',invitation.id);form.set('email',invitation.email);
 return {send:()=>module.exports.sendInvitation(form),writes,linkTypes};
}

test('envío: una solicitud sin permiso no genera enlaces ni llama al proveedor',async(t)=>{
 const old=process.env.RESEND_API_KEY;process.env.RESEND_API_KEY='fake-for-test';
 const oldSecret=process.env.SUPABASE_SECRET_KEY;process.env.SUPABASE_SECRET_KEY='fake-for-test';
 t.after(()=>{if(old===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=old;if(oldSecret===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=oldSecret;});
 let sends=0;t.mock.method(globalThis,'fetch',async()=>{sends++;return new Response('{}');});
 const app=subject(false);assert.equal((await app.send()).ok,false);assert.equal(sends,0);assert.equal(app.linkTypes.length,0);assert.equal(app.writes.length,0);
});
test('envío: usuario existente usa magiclink y fallo del proveedor deja historial sin asignar membresías',async(t)=>{
 const old=process.env.RESEND_API_KEY;const oldSecret=process.env.SUPABASE_SECRET_KEY;
 process.env.RESEND_API_KEY='fake-for-test';process.env.SUPABASE_SECRET_KEY='fake-for-test';
 t.after(()=>{if(old===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=old;if(oldSecret===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=oldSecret;});
 let mail:any;
 t.mock.method(globalThis,'fetch',async(_url:any,options:any)=>{mail=JSON.parse(options.body);return new Response('{}',{status:403});});
 const app=subject(true,true);assert.equal((await app.send()).ok,false);assert.deepEqual(app.linkTypes,['invite','magiclink']);
 assert.ok(mail.html.includes('type=magiclink'));assert.deepEqual(mail.to,['recipient@example.test']);
 assert.ok(app.writes.some(write=>write.status==='failed'));assert.ok(app.writes.every(write=>write.table==='email_invitations'));
 assert.ok(!JSON.stringify(mail).includes('fake-for-test'),'La clave no se incluye en el mensaje');
});

test('envío: Resend acepta la invitación y la respuesta pública no expone el token',async(t)=>{
 const old=process.env.RESEND_API_KEY;const oldSecret=process.env.SUPABASE_SECRET_KEY;
 process.env.RESEND_API_KEY='fake-for-test';process.env.SUPABASE_SECRET_KEY='fake-for-test';
 t.after(()=>{if(old===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=old;if(oldSecret===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=oldSecret;});
 let options:any;
 t.mock.method(globalThis,'fetch',async(_url:any,request:any)=>{options=request;return new Response(JSON.stringify({id:'provider-id'}),{status:200});});
 const app=subject(true);const result=await app.send();
 assert.equal(result.ok,true);assert.deepEqual(app.linkTypes,['invite']);
 assert.ok(options.headers['Idempotency-Key'].startsWith('nexo-invite/'));
 assert.ok(app.writes.some(write=>write.provider_message_id==='provider-id'));
 assert.ok(!JSON.stringify(result).includes('token_hash'));
 assert.ok(app.writes.every(write=>write.table==='email_invitations'));
});
