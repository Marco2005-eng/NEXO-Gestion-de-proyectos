import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
test('inversión: costo histórico, presupuesto, ampliación, stock y aislamiento',{timeout:60000},async()=>{
 const db=new PGlite({extensions:{pgcrypto}});try{
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create schema storage;
      create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}'::jsonb);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,owner_id text,metadata jsonb);
      alter table storage.objects enable row level security;
      grant usage on schema storage to authenticated;grant select,insert on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);
    const sql=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
    await db.exec(sql('supabase/migrations/20260920000000_initial_schema.sql'));
    await db.exec(sql('supabase/migrations/20261010000000_interface_workflows.sql'));
    await db.exec(sql('supabase/migrations/20261010010000_team_assignments.sql'));
    await db.exec(sql('supabase/migrations/20261010020000_notifications_roles.sql'));
    await db.exec(sql('supabase/migrations/20261010030000_replace_roles.sql'));
    await db.exec(sql('supabase/migrations/20261010040000_personal_profile.sql'));
    await db.exec(sql('supabase/migrations/20261011000000_task_update_policy.sql'));
    await db.exec(sql('supabase/migrations/20261011010000_platform_organizations.sql'));
    await db.exec(sql('supabase/migrations/20261011100000_project_creation_role_permissions.sql'));
    await db.exec(sql('supabase/migrations/20261011100000_project_creation_role_permissions.sql'));

    await db.exec(sql('supabase/migrations/20261011050000_material_import_requests.sql'));

 const admin='11111111-1111-4111-8111-111111111111',lead='22222222-2222-4222-8222-222222222222';
 await db.query('insert into auth.users(id,email) values($1,$2),($3,$4)',[admin,'admin@example.test',lead,'lead@example.test']);
 await db.query("select private.bootstrap_organization('Uno','uno',$1)",[admin]);
 const org=(await db.query<{id:string}>("select id from organizations where slug='uno'")).rows[0].id;
 const project=(await db.query<{id:string}>("insert into projects(organization_id,code,name,budget) values($1,'P1','Red',100) returning id",[org])).rows[0].id;
 const actor=async(u:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[u]);await db.exec('set role authenticated');};
 const entry=async(operation:string,quantity:number,price:number,token:string)=>db.query('select nexo_material_entry($1::jsonb)',[JSON.stringify({project_id:project,operation,sku:'CAB',name:'Cable',unit:'metro',kind:'consumable',quantity,price,minimum:0,digest:token.repeat(64)})]);
 await actor(admin);
 await db.query('select nexo_import_materials($1::jsonb)',[JSON.stringify({project_id:project,mode:'initial',file_digest:'a'.repeat(64),file_name:'historia.xlsx',rows:[{sku:'CAB',name:'Cable',unit:'metro',kind:'consumable',quantity:5,price:10,minimum:0}]})]);
 await db.exec('reset role');await db.exec(sql('supabase/migrations/20261011110000_material_investment_budget.sql'));await db.exec(sql('supabase/migrations/20261011110000_material_investment_budget.sql'));
 await actor(admin);
 const balance=async()=>((await db.query<{value:{budget:number;spent:number;remaining:number|null;missing:number;costs:{id:string}[]}}>('select nexo_project_balance($1) value',[project])).rows[0].value);
 assert.equal((await balance()).missing,1);assert.equal((await balance()).remaining,null);
 await assert.rejects(entry('purchase',2,15,'b'),/sin costo histórico/);
 const legacy=(await balance()).costs[0].id;
 const command=async(c:string,p:object)=>db.query<{id:string}>('select nexo_budget_command($1,$2::jsonb) id',[c,JSON.stringify({project_id:project,...p})]);
 await command('budget.value',{id:legacy,unit_cost:10,note:'Factura histórica'});
 await entry('purchase',2,15,'b');assert.equal((await balance()).spent,80);assert.equal((await balance()).remaining,20);
 await assert.rejects(entry('purchase',2,15,'c'),/Presupuesto insuficiente/);
 assert.equal((await balance()).spent,80);
 const material=(await db.query<{id:string}>("select id from materials where sku='CAB'")).rows[0].id;
 const warehouse=(await db.query<{id:string}>('select id from warehouses where project_id=$1',[project])).rows[0].id;
 assert.equal((await db.query<{qty:string}>('select on_hand qty from material_stock where material_id=$1',[material])).rows[0].qty,'7.0000');
 await db.query("insert into stock_movements(organization_id,project_id,material_id,warehouse_id,movement_type_code,quantity,quantity_delta,balance_after,recorded_by,reference_id,reference_type) values($1,$2,$3,$4,'reservation',1,0,0,$5,$2,'test')",[org,project,material,warehouse,admin]);
 await db.query("insert into stock_movements(organization_id,project_id,material_id,warehouse_id,movement_type_code,quantity,quantity_delta,balance_after,recorded_by,reference_id,reference_type) values($1,$2,$3,$4,'delivery',1,0,0,$5,$2,'test')",[org,project,material,warehouse,admin]);
 assert.equal((await balance()).spent,80);
 const request=(await command('budget.request',{amount:50,reason:'Compra adicional de conectores'})).rows[0].id;
 await command('budget.decide',{id:request,decision:'approved'});assert.equal((await balance()).budget,150);
 await assert.rejects(command('budget.decide',{id:request,decision:'approved'}),/no está pendiente/);
 await entry('purchase',2,15,'c');assert.equal((await balance()).spent,110);assert.equal((await balance()).remaining,40);
 await assert.rejects(entry('purchase',2,15,'c'),/ya fue importado/);
 await assert.rejects(db.query('select nexo_import_materials($1::jsonb)',[JSON.stringify({project_id:project,mode:'purchase',file_digest:'d'.repeat(64),file_name:'compra-excedida.xlsx',rows:[{sku:'A-NUEVO',name:'Conector',unit:'unidad',kind:'consumable',quantity:1,price:10,minimum:0},{sku:'CAB',name:'Cable',unit:'metro',kind:'consumable',quantity:5,price:10,minimum:0}]})]),/Presupuesto insuficiente/);
 assert.equal((await balance()).spent,110);
 assert.equal((await db.query<{n:number}>("select count(*)::int n from materials where sku='A-NUEVO'")).rows[0].n,0);

 await db.exec('reset role');
 await db.query("insert into organization_members(organization_id,user_id,status) values($1,$2,'active')",[org,lead]);
 const member=(await db.query<{id:string}>('select id from organization_members where user_id=$1',[lead])).rows[0].id;
 await db.query("insert into project_members(project_id,member_id,is_project_manager) values($1,$2,true)",[project,member]);
 await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type,project_id) select $1,$2,id,'project',$3 from roles where organization_id=$1 and code='project_manager'",[org,member,project]);
 await actor(lead);
 await command('budget.request',{amount:25,reason:'Materiales para completar el trabajo'});
 await assert.rejects(command('budget.set',{amount:99999}),/administrador/);
 await assert.rejects(db.query('update projects set budget=99999 where id=$1',[project]),/administrador/);
 const pedido=(await db.query<{id:string}>('select nexo_material_command($1,$2::jsonb) id',['request.create',JSON.stringify({project_id:project,justification:'Solicitud que excede el stock',items:[{material_id:material,warehouse_id:warehouse,quantity:100}]})])).rows[0].id;
 await db.query('select nexo_material_command($1,$2::jsonb)',['request.submit',JSON.stringify({id:pedido})]);
 await actor(admin);
 await assert.rejects(db.query('select nexo_material_command($1,$2::jsonb)',['request.decide',JSON.stringify({id:pedido,decision:'approved'})]),/Stock disponible insuficiente para aprobar/);

 }finally{await db.close();}
});

