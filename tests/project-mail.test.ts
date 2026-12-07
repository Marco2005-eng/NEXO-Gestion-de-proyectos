import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import ts from 'typescript';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { projectMailInput, projectMailUrl } from '../src/features/project-mail/domain';
import { projectMailEmail } from '../src/features/project-mail/email-template';

const owner='11111111-1111-4111-8111-111111111111';
const lead='22222222-2222-4222-8222-222222222222';
const person='33333333-3333-4333-8333-333333333333';
const stranger='44444444-4444-4444-8444-444444444444';
const sendId='55555555-5555-4555-8555-555555555555';

test('avisos: valida contenido, destinatarios, fecha en Lima y origen de enlaces', () => {
  const form=new FormData();
  for(const [key,value] of Object.entries({id:sendId,project_id:owner,kind:'meeting',subject:' Reunión ',body:' Coordinar ',meeting_at:'2027-03-15T10:30'}))form.set(key,value);
  form.append('member_id',person);form.append('member_id',person);
  const input=projectMailInput(form,0);
  assert.deepEqual(input.memberIds,[person]);assert.equal(input.meetingAt,'2027-03-15T15:30:00.000Z');
  form.set('meeting_at','2027-02-30T10:30');assert.throws(()=>projectMailInput(form,0),/fecha válida/);
  form.set('meeting_at','2020-01-01T10:30');assert.throws(()=>projectMailInput(form),/futura/);
  form.set('kind','overdue');assert.throws(()=>projectMailInput(form),/Revisa/);
  form.set('kind','urgent');form.set('subject','Asunto\nBcc: otro@ejemplo.test');assert.throws(()=>projectMailInput(form));
  assert.throws(()=>projectMailUrl('https://user:pass@example.test',owner,null));
  assert.throws(()=>projectMailUrl('javascript:alert(1)',owner,null));
  const url=new URL(projectMailUrl('https://nexo.example.test',owner,person));
  assert.equal(url.pathname,'/tareas');assert.equal(url.searchParams.get('id'),person);
  const message={id:sendId,project_id:owner,kind:'urgent' as const,subject:'<script>x</script>',body:'<img src=x onerror=alert(1)>\nSegunda línea',meeting_at:null,project_name:'Obra & equipo',organization_name:'Organización',sender_name:'Jefe',task_id:null};
  const email=projectMailEmail(message,url.toString());
  assert.ok(!email.html.includes('<script>'));assert.ok(!email.html.includes('<img src=x'));
  assert.ok(email.html.includes('Obra &amp; equipo'));assert.ok(email.text.includes('Segunda línea'));
});

test('BD: avisos con permisos, idempotencia, cola con arrendamiento y alertas sin destinatarios ajenos', {timeout:120000}, async()=>{
  const db=new PGlite({extensions:{pgcrypto}});
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create schema auth;create schema storage;
      create table auth.users(id uuid primary key,email text,raw_user_meta_data jsonb default '{}'::jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,owner_id text,metadata jsonb);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;`);
    for(const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort())await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
    await db.query('insert into auth.users(id,email) values($1,$2),($3,$4),($5,$6),($7,$8)',[owner,'owner@example.test',lead,'lead@example.test',person,'person@example.test',stranger,'stranger@example.test']);
    await db.query("select private.bootstrap_organization('Correos','correos',$1)",[owner]);
    const org=(await db.query<{id:string}>("select id from organizations where slug='correos'")).rows[0].id;
    const project=(await db.query<{id:string}>("insert into projects(organization_id,code,name,status_code) values($1,'MAIL','Proyecto de prueba','active') returning id",[org])).rows[0].id;
    const other=(await db.query<{id:string}>("insert into projects(organization_id,code,name,status_code) values($1,'OTHER','Otro','active') returning id",[org])).rows[0].id;
    const members=(await db.query<{id:string;user_id:string}>("insert into organization_members(organization_id,user_id) values($1,$2),($1,$3),($1,$4) returning id,user_id",[org,lead,person,stranger])).rows;
    const leadMember=members.find(m=>m.user_id===lead)!.id,personMember=members.find(m=>m.user_id===person)!.id,strangerMember=members.find(m=>m.user_id===stranger)!.id;
    await db.query('insert into project_members(project_id,member_id) values($1,$2),($1,$3)',[project,leadMember,personMember]);
    await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type,project_id) select $1,$2,id,'project',$3 from roles where organization_id=$1 and code='project_manager'",[org,leadMember,project]);
    const actor=async(id:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
    const root=async()=>{await db.exec('reset role');await db.exec("select set_config('request.jwt.claim.sub','',false)");};
    const prepare=(id=sendId,p=project,recipients=[personMember])=>db.query('select nexo_prepare_project_mail($1,$2,$3,$4,$5,$6::uuid[])',[id,p,'urgent','Coordinar entrega','Mensaje del jefe',recipients]);
    await actor(person);await assert.rejects(prepare(),/No puedes/);
    await assert.rejects(db.query('select nexo_claim_project_mail()'),/permission denied/);
    await assert.rejects(db.query('select nexo_enqueue_overdue_mail()'),/permission denied/);
    await actor(lead);await assert.rejects(prepare(sendId,other),/No puedes/);
    await assert.rejects(prepare(sendId,project,[strangerMember]),/integrantes activos/);
    await prepare();await prepare();
    assert.equal((await db.query('select * from project_email_messages')).rows.length,1,'Reintentar el mismo envío no duplica');
    await assert.rejects(db.query("update project_email_deliveries set status='sent'"),/permission denied/);
    await assert.rejects(prepare(stranger),/minuto/);
    await actor(person);assert.equal((await db.query('select * from project_email_messages')).rows.length,0,'Un colaborador no consulta avisos administrativos');
    await root();
    const claim=async()=>(await db.query<{mail:any}>('select nexo_claim_project_mail() as mail')).rows[0].mail;
    const first=await claim();assert.equal(first.delivery.recipient_email,'person@example.test');
    assert.equal(await claim(),null,'Otro trabajador no toma el mismo correo mientras esté reservado');
    const finish=async(token:string,provider:string|null,retry=true)=>(await db.query<{done:boolean}>('select nexo_finish_project_mail($1,$2,$3,$4,$5) as done',[first.delivery.id,token,provider,provider?null:'Proveedor temporalmente caído',retry])).rows[0].done;
    assert.equal(await finish(owner,'wrong'),false,'Un token ajeno no cierra el envío');
    assert.equal(await finish(first.delivery.lease_token,null),true);
    assert.equal(await claim(),null,'El reintento espera cinco minutos');
    await db.query("update project_email_deliveries set next_attempt_at=now()-interval '1 minute'");
    const second=await claim();assert.equal(second.delivery.id,first.delivery.id,'El reintento mantiene la clave de idempotencia');
    assert.notEqual(second.delivery.lease_token,first.delivery.lease_token);
    assert.equal(await finish(first.delivery.lease_token,'stale'),false,'Un trabajador anterior no pisa al actual');
    assert.equal(await finish(second.delivery.lease_token,'provider-id'),true);assert.equal(await claim(),null);
    // Fecha de tarea prioritaria sobre due_at, coherente con el cronograma de Nexo.
    const task=(await db.query<{id:string}>("insert into tasks(project_id,title,created_by,responsible_id,due_date) values($1,'Tarea vencida',$2,$3,(now() at time zone 'America/Lima')::date-1) returning id",[project,owner,personMember])).rows[0].id;
    await db.query('insert into project_members(project_id,member_id) values($1,$2)',[project,strangerMember]);
    await db.query("insert into task_assignees(task_id,member_id,assignment_type) values($1,$2,'responsible'),($1,$3,'collaborator'),($1,$4,'responsible')",[task,personMember,leadMember,strangerMember]);
    await db.query('update project_members set left_at=now() where project_id=$1 and member_id=$2',[project,strangerMember]);
    const enqueue=async(time:string)=>(await db.query<{n:number}>("select nexo_enqueue_overdue_mail(((now() at time zone 'America/Lima')::date::text||$1)::timestamptz) n",[time])).rows[0].n;
    for(const [title,status,offset] of [['Terminada','completed',-1],['Cancelada','cancelled',-1],['Vence hoy','pending',0],['Futura','pending',1]] as const) {
      await db.query("insert into tasks(project_id,title,created_by,responsible_id,due_date,status_code) values($1,$2,$3,$4,(now() at time zone 'America/Lima')::date+$5::integer,$6)",[project,title,owner,personMember,offset,status]);
    }
    assert.equal(await enqueue(' 07:59:00-05:00'),0);assert.equal(await enqueue(' 08:00:00-05:00'),1);assert.equal(await enqueue(' 09:00:00-05:00'),0);
    const deliveries=(await db.query<{member_id:string}>("select d.member_id from project_email_deliveries d join project_email_messages m on m.id=d.message_id where m.kind='overdue'")).rows;
    assert.deepEqual(deliveries.map(d=>d.member_id),[personMember],'Solo responsables activos del equipo, sin duplicar responsible_id y assignees');
    await db.query("update tasks set due_date=(now() at time zone 'America/Lima')::date+1 where id=$1",[task]);
    assert.equal(await claim(),null,'Una tarea reprogramada cancela su alerta en cola');
    assert.equal((await db.query<{s:string}>("select d.status s from project_email_deliveries d join project_email_messages m on m.id=d.message_id where m.kind='overdue'")).rows[0].s,'cancelled');
    // Revalidar la pertenencia y los permisos también al momento de procesar un aviso manual.
    await db.query("update project_email_messages set created_at=now()-interval '2 minutes' where id=$1",[sendId]);
    await actor(lead);await prepare(stranger);
    await root();await db.query('delete from member_role_assignments where member_id=$1',[leadMember]);
    assert.equal(await claim(),null,'Retirar permisos al remitente impide despachar sus correos pendientes');
    const counts=(await db.query<{n:number}>("select count(*)::integer n from project_email_deliveries where status='cancelled'")).rows[0].n;
    assert.equal(counts,2);
    await actor(owner);
    const context=(await db.query<{context:{messages:any[];recipients:any[]}}>('select nexo_project_mail_context($1) context',[project])).rows[0].context;
    assert.ok(context.messages.some(message=>message.sent===1));assert.equal(context.recipients.length,2);
  } finally { await db.close(); }
});

test('ruta programada: rechaza el secreto ausente o incorrecto antes de acceder a BD',async(t)=>{
  const old=process.env.CRON_SECRET;
  t.after(()=>{if(old===undefined)delete process.env.CRON_SECRET;else process.env.CRON_SECRET=old;});
  let touched=0;
  const dependencies:Record<string,unknown>={
    'node:crypto':{timingSafeEqual:(a:Buffer,b:Buffer)=>a.equals(b)},
    '@/lib/supabase/admin':{createAdminClient:()=>{touched++;throw new Error('Unexpected DB access');}},
    '@/features/project-mail/worker':{projectMailConfigured:()=>false},
  };
  const module={exports:{} as {GET:(request:Request)=>Promise<Response>}};
  const code=ts.transpileModule(readFileSync('src/app/api/cron/project-mail/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',code)((name:string)=>{assert.ok(name in dependencies);return dependencies[name];},module,module.exports);
  delete process.env.CRON_SECRET;
  assert.equal((await module.exports.GET(new Request('https://example.test/api/cron/project-mail'))).status,401);
  process.env.CRON_SECRET='a-test-secret';
  assert.equal((await module.exports.GET(new Request('https://example.test/api/cron/project-mail',{headers:{Authorization:'Bearer wrong'}}))).status,401);
  assert.equal((await module.exports.GET(new Request('https://example.test/api/cron/project-mail',{headers:{Authorization:'Bearer a-test-secret'}}))).status,503);
  assert.equal(touched,0);
});

test('trabajador: correo individual, clave estable, sin secretos en el contenido y sin éxito falso',async(t)=>{
  const oldKey=process.env.RESEND_API_KEY,oldSecret=process.env.SUPABASE_SECRET_KEY;
  process.env.RESEND_API_KEY='test-key';process.env.SUPABASE_SECRET_KEY='test-secret';
  t.after(()=>{if(oldKey===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=oldKey;if(oldSecret===undefined)delete process.env.SUPABASE_SECRET_KEY;else process.env.SUPABASE_SECRET_KEY=oldSecret;});
  const mail={delivery:{id:sendId,lease_token:owner,recipient_email:'recipient@example.test'},message:{id:sendId,project_id:person,kind:'urgent' as const,subject:'Aviso',body:'Atender hoy',meeting_at:null,project_name:'Proyecto',organization_name:'Organización',sender_name:'Jefe',task_id:null}};
  const finishes:any[]=[];let claimed=false;let request:any;
  const admin={rpc:async(name:string,params:any)=>{
    if(name==='nexo_claim_project_mail'){if(claimed)return {data:null,error:null};claimed=true;return {data:mail,error:null};}
    finishes.push(params);return {data:true,error:null};
  }};
  const dependencies:Record<string,unknown>={'server-only':{},'@/lib/supabase/admin':{createAdminClient:()=>admin},'./domain':{projectMailUrl},'./email-template':{projectMailEmail}};
  const module={exports:{} as {processProjectMail:(options?:any)=>Promise<{sent:number;failed:number}>}};
  const code=ts.transpileModule(readFileSync('src/features/project-mail/worker.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function('require','module','exports',code)((name:string)=>{assert.ok(name in dependencies);return dependencies[name];},module,module.exports);
  t.mock.method(globalThis,'fetch',async(_url:any,options:any)=>{request=options;return Response.json({id:'accepted'});});
  assert.deepEqual(await module.exports.processProjectMail({limit:1}),{sent:1,failed:0});
  assert.deepEqual(JSON.parse(request.body).to,['recipient@example.test']);
  assert.equal(request.headers['Idempotency-Key'],'nexo-project-mail/'+sendId);
  assert.ok(!request.body.includes('test-key'));assert.ok(!request.body.includes('test-secret'));assert.equal(finishes[0].p_provider_id,'accepted');
  claimed=false;t.mock.method(globalThis,'fetch',async()=>new Response('{}',{status:429}));
  assert.deepEqual(await module.exports.processProjectMail({limit:1}),{sent:0,failed:1});
  assert.equal(finishes[1].p_retry,true);assert.equal(finishes[1].p_provider_id,null);
  claimed=false;t.mock.method(globalThis,'fetch',async()=>new Response('{}',{status:403}));
  await module.exports.processProjectMail({limit:1});assert.equal(finishes[2].p_retry,false);
});
