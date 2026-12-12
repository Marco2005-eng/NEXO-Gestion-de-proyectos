import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readdirSync,readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
test('ingreso unificado: alta atómica, comprobante, reposición y stock tras verificación',{timeout:120000},async()=>{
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
      grant usage on schema storage to authenticated; grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);


 await db.exec('alter table auth.users add column email_confirmed_at timestamptz default now(), add column banned_until timestamptz');
 for(const file of readdirSync('supabase/migrations').filter(f=>f.endsWith('.sql')).sort())await db.exec(readFileSync('supabase/migrations/'+file,'utf8'));
 const owner='11111111-1111-4111-8111-111111111111',reviewer='22222222-2222-4222-8222-222222222222',outsider='33333333-3333-4333-8333-333333333333';
 await db.query("insert into auth.users(id,email) values($1,'owner@test.invalid'),($2,'reviewer@test.invalid'),($3,'outsider@test.invalid')",[owner,reviewer,outsider]);
 const org=(await db.query<{id:string}>("select private.bootstrap_organization('Intake','intake',$1) id",[owner])).rows[0].id;
 const project=(await db.query<{id:string}>("insert into projects(organization_id,code,name,budget,status_code) values($1,'I1','Ingreso',100000,'active') returning id",[org])).rows[0].id;
 const warehouse=(await db.query<{id:string}>("insert into warehouses(organization_id,project_id,code,name) values($1,$2,'I1','Almacén') returning id",[org,project])).rows[0].id;
 const member=(await db.query<{id:string}>("insert into organization_members(organization_id,user_id,status) values($1,$2,'active') returning id",[org,reviewer])).rows[0].id;
 await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type) select $1,$2,id,'organization' from roles where organization_id=$1 and code='project_manager'",[org,member]);
 const actor=async(id:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);await db.exec('set role authenticated');};
 const save=async(payload:Record<string,unknown>)=>(await db.query<{id:string}>('select nexo_save_material_intake($1::jsonb) id',[JSON.stringify(payload)])).rows[0].id;
 const payload={organization_id:org,project_id:project,warehouse_id:warehouse,voucher_type:'boleta',voucher_series:'B001',voucher_number:'0001',issue_date:'2026-01-01',supplier_name:'Proveedor',supplier_tax_id:'20123456789',currency:'PEN',subtotal:1500,tax_amount:0,total:1500,submit:true,client_token:'first-intake',items:[{new_material:{sku:'CAT-7A',name:'Cable CAT 7a',unit:'metro',kind:'consumable'},quantity:60,unit_cost:25}]};
 await actor(outsider);await assert.rejects(save(payload),/permiso/);
 await actor(owner);await assert.rejects(save(payload),/comprobante/);
 await db.exec('reset role');assert.equal((await db.query("select id from materials where sku='CAT-7A'")).rows.length,0,'Una compra inválida no deja una ficha huérfana');
 const complete={...payload,voucher_file_path:org+'/boleta.pdf',voucher_file_sha256:'a'.repeat(64)};
 await actor(owner);const purchase=await save(complete);
 assert.equal(await save(complete),purchase,'Reintentar no duplica compra ni material');
 const material=(await db.query<{id:string}>("select id from materials where sku='CAT-7A'")).rows[0].id;
 assert.equal((await db.query('select * from material_stock where material_id=$1',[material])).rows.length,0,'No sumar stock pendiente');
 await assert.rejects(db.query("select nexo_verify_purchase($1,'approve',null)",[purchase]),/propia|registró|registraste|creador|mismo/i);
 await actor(reviewer);await db.query("select nexo_verify_purchase($1,'approve',null)",[purchase]);
 const quantity=async()=>Number((await db.query<{on_hand:number}>('select on_hand from material_stock where material_id=$1 and warehouse_id=$2',[material,warehouse])).rows[0].on_hand);
 assert.equal(await quantity(),60);
 await assert.rejects(db.query("select nexo_verify_purchase($1,'approve',null)",[purchase]));assert.equal(await quantity(),60);
 await actor(owner);
 const replenishment=await save({...complete,client_token:'replenishment',voucher_number:'0002',voucher_file_path:org+'/boleta2.pdf',voucher_file_sha256:'b'.repeat(64),subtotal:600,total:600,items:[{material_id:material,quantity:20,unit_cost:30}]});
 assert.equal(await quantity(),60);
 await actor(reviewer);await db.query("select nexo_verify_purchase($1,'approve',null)",[replenishment]);assert.equal(await quantity(),80);
 const costs=(await db.query<{unit_cost:number}>('select unit_cost from material_purchase_items where purchase_id in ($1,$2) order by unit_cost',[purchase,replenishment])).rows.map(r=>Number(r.unit_cost));assert.deepEqual(costs,[25,30]);
 await actor(owner);await assert.rejects(save({...complete,client_token:'duplicate-sku',voucher_number:'0003',voucher_file_sha256:'c'.repeat(64)}),/ya existe/);
 await db.exec('reset role');const otherProject=(await db.query<{id:string}>("insert into projects(organization_id,code,name) values($1,'OTHER','Otro') returning id",[org])).rows[0].id;await actor(owner);await assert.rejects(save({...complete,project_id:otherProject,client_token:'cross-project'}),/almacén/);
 }finally{await db.close();}
});
