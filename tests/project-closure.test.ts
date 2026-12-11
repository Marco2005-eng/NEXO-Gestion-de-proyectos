import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {limaToday,projectTiming} from '../src/features/projects/lifecycle';
test('fechas de cierre: días de Lima, adelanto, retraso y aprobación independiente',()=>{
 assert.equal(limaToday(new Date('2026-12-13T02:00:00Z')),'2026-12-12');
 assert.equal(projectTiming('2026-12-12','2026-12-11','2026-12-15').days,-1);
 assert.equal(projectTiming('2026-12-12','2026-12-12').label,'Terminó a tiempo');
 assert.equal(projectTiming('2026-12-12','2026-12-14').days,2);
 assert.equal(projectTiming('2026-12-12',null,'2026-12-15').label,'Vencido hace 3 días');
});
test('cierre formal: pendientes, unanimidad de jefes, fechas, historial, bloqueo y reapertura',{timeout:120000},async()=>{
 const db=new PGlite({extensions:{pgcrypto}});try{
    await db.exec(`
      create role anon; create role authenticated; create role service_role;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,owner_id text,metadata jsonb);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated; grant select,insert on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);

    const sql = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
    for (const file of [
      'supabase/migrations/20260920000000_initial_schema.sql',
      'supabase/migrations/20261010000000_interface_workflows.sql',
      'supabase/migrations/20261010010000_team_assignments.sql',
      'supabase/migrations/20261010020000_notifications_roles.sql',
      'supabase/migrations/20261010030000_replace_roles.sql',
      'supabase/migrations/20261010040000_personal_profile.sql',
      'supabase/migrations/20261011000000_task_update_policy.sql',
      'supabase/migrations/20261011010000_platform_organizations.sql',
      'supabase/migrations/20261011020000_task_review.sql',
      'supabase/migrations/20261011030000_task_progress_review.sql',
      'supabase/migrations/20261011070000_restricted_documents.sql',
      'supabase/migrations/20261011050000_material_import_requests.sql',
      'supabase/migrations/20261011100000_project_creation_role_permissions.sql',
      'supabase/migrations/20261011110000_material_investment_budget.sql',
      'supabase/migrations/20261012000000_material_flow_completion.sql',
      'supabase/migrations/20261104000000_audit_events.sql',
      'supabase/migrations/20261104010000_roles_plantillas_y_pendientes.sql',
      'supabase/migrations/20261104020000_task_progress_and_cronograma.sql',
      'supabase/migrations/20261104030000_alerts_system.sql',
      'supabase/migrations/20261104040000_material_purchases.sql',
      'supabase/migrations/20261104050000_material_requests_vouchers.sql',
      'supabase/migrations/20261104060000_returns_usage_reconciliation.sql',
      'supabase/migrations/20261104070000_inventory_adjustments_transfers.sql'
    ]) {
      await db.exec(sql(file));
    }



 const admin='11111111-1111-4111-8111-111111111111',head1='22222222-2222-4222-8222-222222222222',head2='33333333-3333-4333-8333-333333333333';
 await db.query("insert into auth.users(id,email) values($1,'admin@test.invalid'),($2,'head1@test.invalid'),($3,'head2@test.invalid')",[admin,head1,head2]);
 await db.query("select private.bootstrap_organization('Cierres','cierres',$1)",[admin]);
 const org=(await db.query<{id:string}>("select id from organizations where slug='cierres'")).rows[0].id;
 await db.exec(sql('supabase/migrations/20261210000000_project_formal_closure.sql'));
 await db.exec(sql('supabase/migrations/20261210000000_project_formal_closure.sql'));
 const project=(await db.query<{id:string}>("insert into projects(organization_id,code,name,status_code,planned_start_date,planned_end_date,budget,created_by) values($1,'C1','Proyecto para cierre','active',current_date-30,current_date-2,5000,$2) returning id",[org,admin])).rows[0].id;
 await db.query("insert into organization_members(organization_id,user_id,status) values($1,$2,'active'),($1,$3,'active')",[org,head1,head2]);
 const member=async(user:string)=>(await db.query<{id:string}>('select id from organization_members where user_id=$1',[user])).rows[0].id;
 const m1=await member(head1),m2=await member(head2);
 await db.query('insert into project_members(project_id,member_id,is_project_manager) values($1,$2,true),($1,$3,true)',[project,m1,m2]);
 await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type,project_id) select $1,m,id,'project',$2 from roles cross join unnest($3::uuid[]) m where organization_id=$1 and code='project_manager'",[org,project,[m1,m2]]);
 const task=(await db.query<{id:string}>("insert into tasks(project_id,title,status_code,progress,created_by,evidence_required,requires_evidence) values($1,'Entrega final','in_progress',0,$2,true,true) returning id",[project,admin])).rows[0].id;
 const actor=async(user:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await db.exec('set role authenticated');};
 const cmd=async(command:string,payload:Record<string,unknown>={})=>(await db.query<{id:string}>('select nexo_project_lifecycle($1,$2::jsonb) id',[command,JSON.stringify({...payload,project_id:project})])).rows[0].id;
 const ctx=async()=>(await db.query<{value:any}>('select nexo_project_lifecycle_context($1) value',[project])).rows[0].value;
 const actual=(await db.query<{d:string}>("select ((now() at time zone 'America/Lima')::date-3)::text d")).rows[0].d;
 await actor(head1);
 assert.ok((await ctx()).blockers.some((s:string)=>s.includes('tareas sin terminar')));
 await assert.rejects(cmd('request_closure',{actual_end_date:actual,summary:'Entrega final de todo el proyecto'}),/No se puede cerrar/);
 await db.exec('reset role');
 // Preparar una tarea aprobada mediante el flujo real de entrega y revisión.
 await actor(admin);
 // La tarea necesita un ejecutor para enviar evidencias desde la RPC.
 await db.exec('reset role');
 await db.query("insert into task_assignees(task_id,member_id,assignment_type) values($1,$2,'responsible')",[task,m1]);
 await db.query("insert into storage.objects(bucket_id,name,owner_id,metadata) values('task-evidence',$1,$2,$3::jsonb)",[head1+'/'+task+'/final.jpg',head1,JSON.stringify({mimetype:'image/jpeg',size:100})]);
 await actor(head1);
 const submission=(await db.query<{id:string}>("select nexo_task_command('task.submit',$1::jsonb) id",[JSON.stringify({task_id:task,summary:'Trabajo completado con evidencia final verificada',requested_progress:100,files:[{path:head1+'/'+task+'/final.jpg',file_name:'final.jpg',file_size:100,mime_type:'image/jpeg'}]})])).rows[0].id;
 await actor(head2);
 await db.query("select nexo_task_command('task.review',$1::jsonb)",[JSON.stringify({task_id:task,submission_id:submission,decision:'approved',confirmed_progress:100,evidence_checked:'on',comment:'Entrega final verificada y aceptada'})]);
 await actor(head1);
 await db.exec('reset role');
 const pendingMaterial=(await db.query<{id:string}>("insert into material_requests(organization_id,project_id,request_number,requested_by_member_id,justification,created_by) values($1,$2,'OPEN-CLOSE',$3,'Pedido aún sin conciliar',$4) returning id",[org,project,m1,head1])).rows[0].id;
 const pendingPurchase=(await db.query<{id:string}>("insert into material_purchases(organization_id,project_id,warehouse_id,voucher_type,voucher_series,voucher_number,issue_date,supplier_name,supplier_tax_id,subtotal,total,created_by) select $1,$2,id,'factura','F001','CLOSE-PENDING',current_date,'Proveedor','20123456789',10,10,$3 from warehouses where organization_id=$1 limit 1 returning id",[org,project,head1])).rows[0]?.id;
 await actor(head1);
 assert.ok((await ctx()).blockers.some((s:string)=>s.includes('solicitudes de materiales')));
 if(pendingPurchase)assert.ok((await ctx()).blockers.some((s:string)=>s.includes('compras pendientes')));
 await assert.rejects(cmd('request_closure',{actual_end_date:actual,summary:'No se debe cerrar con asuntos materiales abiertos.'}),/No se puede cerrar/);
 await db.exec('reset role');await db.query('delete from material_requests where id=$1',[pendingMaterial]);if(pendingPurchase)await db.query('delete from material_purchases where id=$1',[pendingPurchase]);
 await actor(head1);
 assert.deepEqual((await ctx()).blockers,[]);

 const request=await cmd('request_closure',{actual_end_date:actual,summary:'Resultado final entregado, sin materiales ni compras pendientes.'});
 assert.equal((await ctx()).project.status_code,'closing');
 assert.equal((await db.query("select * from get_my_pending_actions() where entity_type='project' and entity_id=$1",[project])).rows.length,1);
 await actor(admin);
 await assert.rejects(cmd('approve',{request_id:request,confirmed:true}),/Solo los jefes/);
 await db.exec('reset role');
 await assert.rejects(db.query("update projects set status_code='completed' where id=$1",[project]),/confirmaciones/);
 await assert.rejects(db.query("update projects set status_code='active' where id=$1",[project]),/observar/);
 await assert.rejects(db.query("insert into tasks(project_id,title,created_by) values($1,'Trabajo extra',$2)",[project,admin]),/cierre/);
 await actor(head1);
 await assert.rejects(cmd('approve',{request_id:request}),/Confirma/);
 await cmd('approve',{request_id:request,confirmed:true});
 assert.equal((await ctx()).project.status_code,'closing');
 assert.equal((await db.query("select * from get_my_pending_actions() where entity_type='project' and entity_id=$1",[project])).rows.length,0);
 await assert.rejects(cmd('approve',{request_id:request,confirmed:true}),/Ya registraste/);
 await actor(head2);
 await cmd('approve',{request_id:request,confirmed:true});
 let context=await ctx();assert.equal(context.project.status_code,'completed');assert.equal(context.project.actual_end_date,actual);assert.ok(context.project.closed_at);
 assert.equal(context.history[0].votes.filter((v:any)=>v.decision==='approved').length,2);
 await db.exec('reset role');
 await assert.rejects(db.query("update tasks set title='Alterado' where id=$1",[task]),/cerrad[oa]/);
 await assert.rejects(db.query("update projects set name='Alterado' where id=$1",[project]),/cerrado/);
 await actor(head1);
 await assert.rejects(cmd('reopen',{comment:'corto'}),/motivo/);
 await cmd('reopen',{comment:'Reabrimos para una corrección documentada del alcance.'});
 context=await ctx();assert.equal(context.project.status_code,'active');assert.equal(context.project.actual_end_date,null);assert.equal(context.history[0].status,'reopened');
 // Un plazo nuevo no borra el original y necesita también a los dos jefes.
 const original=context.project.original_planned_end_date;
 const deadline=(await db.query<{d:string}>("select ((now() at time zone 'America/Lima')::date+7)::text d")).rows[0].d;
 let extension=await cmd('request_deadline',{proposed_deadline:deadline,summary:'Ampliación justificada para resolver el alcance adicional.'});
 await assert.rejects(cmd('request_closure',{actual_end_date:actual,summary:'Intento con ampliación pendiente de aprobación.'}),/modificación de plazo/);
 await cmd('approve',{request_id:extension,confirmed:true});
 assert.notEqual((await ctx()).project.planned_end_date,deadline);
 await cmd('observe',{request_id:extension,comment:'Rectifico mi conformidad hasta revisar el alcance adicional.'});
 assert.equal((await ctx()).history.find((h:any)=>h.id===extension).status,'observed');
 extension=await cmd('request_deadline',{proposed_deadline:deadline,summary:'Ampliación después de revisar el alcance adicional.'});
 await cmd('approve',{request_id:extension,confirmed:true});
 await actor(head2);await cmd('approve',{request_id:extension,confirmed:true});
 context=await ctx();assert.equal(context.project.planned_end_date,deadline);assert.equal(context.project.original_planned_end_date,original);
 await db.exec('reset role');await assert.rejects(db.query("update projects set planned_end_date=planned_end_date+1 where id=$1",[project]),/aprobación/);
 await actor(head1);
 const next=await cmd('request_closure',{actual_end_date:actual,summary:'Nueva entrega final con resultados conciliados.'});
 await cmd('approve',{request_id:next,confirmed:true});
 await db.exec('reset role');await db.query('update project_members set left_at=now() where project_id=$1 and member_id=$2',[project,m2]);
 await actor(head1);await assert.rejects(cmd('approve',{request_id:next,confirmed:true}),/jefes activos cambiaron/);
 const renewed=await cmd('request_closure',{actual_end_date:actual,summary:'Renovación después de actualizar el equipo de jefes.'});
 assert.notEqual(renewed,next);assert.equal((await ctx()).history.find((h:any)=>h.id===next).status,'superseded');
 await cmd('observe',{request_id:renewed,comment:'Revisar los detalles de la entrega antes de cerrar.'});
 assert.equal((await ctx()).project.status_code,'active');
 }finally{await db.close();}
});
