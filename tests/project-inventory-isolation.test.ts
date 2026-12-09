import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';

test('inventarios independientes: almacenes propios, rechazo de cruces, saldos y traslado explícito', {timeout:120000}, async()=>{
 const db=new PGlite({extensions:{pgcrypto}});
 try {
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


 const admin='11111111-1111-4111-8111-111111111111';
 const reviewer='22222222-2222-4222-8222-222222222222';
 const lead='33333333-3333-4333-8333-333333333333';
 await db.query("insert into auth.users(id,email) values($1,'admin@test.invalid'),($2,'reviewer@test.invalid'),($3,'lead@test.invalid')",[admin,reviewer,lead]);
 await db.query("select private.bootstrap_organization('Inventarios','inventarios',$1)",[admin]);
 const org=(await db.query<{id:string}>("select id from organizations where slug='inventarios'")).rows[0].id;
 const p1=(await db.query<{id:string}>("insert into projects(organization_id,code,name,budget) values($1,'A','Proyecto A',100000) returning id",[org])).rows[0].id;
 const legacy=(await db.query<{id:string}>("insert into warehouses(organization_id,code,name) values($1,'LEGACY','Almacén sin atribuir') returning id",[org])).rows[0].id;
 const attributable=(await db.query<{id:string}>("insert into warehouses(organization_id,code,name) values($1,'OWNED-LEGACY','Almacén histórico A') returning id",[org])).rows[0].id;
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
 const historicalMaterial=(await db.query<{id:string}>("insert into materials(organization_id,sku,name,unit_of_measure,material_kind,standard_cost,created_by) values($1,'OLD','Material histórico','unidad','consumable',0,$2) returning id",[org,admin])).rows[0].id;
 await db.query('insert into material_stock(material_id,warehouse_id,unit_cost) values($1,$2,0)',[historicalMaterial,attributable]);
 await db.query("insert into stock_movements(organization_id,material_id,warehouse_id,movement_type_code,quantity,quantity_delta,balance_after,project_id,recorded_by,reason,reference_type,reference_id) values($1,$2,$3,'initial',9,0,0,$4,$5,'Saldo anterior','legacy',gen_random_uuid())",[org,historicalMaterial,attributable,p1,admin]);
 await db.exec(sql('supabase/migrations/20261209000000_project_inventory_isolation.sql'));
 // Reejecución segura y creación automática para proyectos futuros.
 await db.exec(sql('supabase/migrations/20261209000000_project_inventory_isolation.sql'));
 const p2=(await db.query<{id:string}>("insert into projects(organization_id,code,name,budget) values($1,'B','Proyecto B',100000) returning id",[org])).rows[0].id;
 const wh=async(project:string)=>(await db.query<{id:string}>('select id from warehouses where project_id=$1',[project])).rows[0].id;
 const a=await wh(p1), b=await wh(p2);
 assert.notEqual(a,b);
 assert.equal(a,attributable);
 assert.equal(Number((await db.query<{on_hand:string}>('select on_hand from material_stock where material_id=$1 and warehouse_id=$2',[historicalMaterial,a])).rows[0].on_hand),9);
 await db.query("insert into organization_members(organization_id,user_id,status) values($1,$2,'active'),($1,$3,'active')",[org,reviewer,lead]);
 const member=async(user:string)=>(await db.query<{id:string}>('select id from organization_members where user_id=$1',[user])).rows[0].id;
 const reviewerMember=await member(reviewer),leadMember=await member(lead);
 await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type) select $1,$2,id,'organization' from roles where organization_id=$1 and code='admin'",[org,reviewerMember]);
 await db.query('insert into project_members(project_id,member_id,is_project_manager) values($1,$2,true)',[p1,leadMember]);
 await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type,project_id) select $1,$2,id,'project',$3 from roles where organization_id=$1 and code='project_manager'",[org,leadMember,p1]);
 const actor=async(user:string)=>{await db.exec('reset role');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await db.exec('set role authenticated');};
 const imp=async(project:string,warehouse:string,quantity:number,digest:string,minimum=0)=>db.query('select nexo_import_materials($1::jsonb)',[JSON.stringify({project_id:project,warehouse_id:warehouse,file_name:'stock.xlsx',file_digest:digest.repeat(64),mode:'initial',rows:[{sku:'CAB',name:project===p2?'Cable B':'Cable',unit:'metro',quantity,price:2,minimum,kind:'consumable'}]})]);
 await actor(admin);
 await imp(p1,a,40,'a'); await imp(p2,b,70,'b',4);
 await assert.rejects(imp(p1,b,1,'c'),/almacén|Almacén|proyecto/);
 await assert.rejects(imp(p1,legacy,1,'d'),/proyecto|almacén|Almacén/);
 const mat=(await db.query<{material_id:string}>("select material_id from inventory_availability where warehouse_id=$1 and sku='CAB'",[a])).rows[0].material_id;
 const command=async(warehouse:string)=>db.query<{id:string}>("select nexo_material_command('request.create',$1::jsonb) id",[JSON.stringify({project_id:p1,justification:'Materiales para ejecutar trabajo del proyecto A',items:[{material_id:mat,warehouse_id:warehouse,quantity:5}]})]);
 await assert.rejects(command(b),/almacén|Almacén|proyecto/);
 await assert.rejects(command(legacy),/almacén|Almacén|proyecto/);
 const request=(await command(a)).rows[0].id;
 await db.exec('reset role');
 await assert.rejects(db.query('update material_requests set project_id=$1 where id=$2',[p2,request]),/proyecto/);
 await assert.rejects(db.query('update warehouses set project_id=$1 where id=$2',[p2,a]),/proyecto|transferencia/);
 await assert.rejects(db.query("insert into stock_movements(organization_id,material_id,warehouse_id,movement_type_code,quantity,quantity_delta,balance_after,project_id,recorded_by,reason,reference_type,reference_id) values($1,$2,$3,'purchase',1,0,0,$4,$5,'Cruce indebido','test',gen_random_uuid())",[org,mat,b,p1,admin]),/proyecto/);
 // El jefe A no puede consultar el saldo de B ni el almacén compartido.
 await actor(lead);
 assert.equal((await db.query('select * from warehouses where id=$1',[b])).rows.length,0);
 assert.equal((await db.query('select * from inventory_availability where warehouse_id=$1',[b])).rows.length,0);
 assert.equal((await db.query('select * from warehouses where id=$1',[legacy])).rows.length,0);
 assert.equal((await db.query('select * from inventory_availability where warehouse_id=$1',[a])).rows.length,2);
 await db.query('select nexo_material_entry($1::jsonb)',[JSON.stringify({operation:'edit',project_id:p1,warehouse_id:a,material_id:mat,name:'Cable del proyecto A',minimum:50,price:3,reason:'Actualización del inventario A'})]);
 const own=(await db.query<{name:string;minimum_stock:string;unit_cost:string}>("select name,minimum_stock,unit_cost from inventory_availability where warehouse_id=$1 and sku='CAB'",[a])).rows[0];
 assert.equal(own.name,'Cable del proyecto A'); assert.equal(Number(own.minimum_stock),50); assert.equal(Number(own.unit_cost),3);
 await actor(admin);
 const other=(await db.query<{name:string;minimum_stock:string;unit_cost:string}>("select name,minimum_stock,unit_cost from inventory_availability where warehouse_id=$1 and sku='CAB'",[b])).rows[0];
 assert.equal(other.name,'Cable B'); assert.equal(Number(other.minimum_stock),4); assert.equal(Number(other.unit_cost),2);
 await db.exec('reset role');
 await assert.rejects(db.query("insert into material_purchases(organization_id,project_id,warehouse_id,voucher_type,voucher_series,voucher_number,issue_date,supplier_name,supplier_tax_id,subtotal,total,created_by) values($1,$2,$3,'factura','F001','ISOLATION',current_date,'Proveedor','20123456789',10,10,$4)",[org,p1,b,admin]),/proyecto/);
 // El único cruce admitido es el flujo de transferencia registrado.
 await actor(admin);
 const transfer=(await db.query<{value:{id:string}}>("select nexo_transfer_flow('request',$1::jsonb) value",[JSON.stringify({organization_id:org,source_warehouse_id:a,target_warehouse_id:b,items:[{material_id:mat,qty_requested:10}]})])).rows[0].value.id;
 await actor(reviewer);
 await db.query("select nexo_transfer_flow('decide',$1::jsonb)",[JSON.stringify({transfer_id:transfer,decision:'approved'})]);
 await actor(admin);
 await db.query("select nexo_transfer_flow('dispatch',$1::jsonb)",[JSON.stringify({transfer_id:transfer})]);
 await actor(reviewer);
 await db.query("select nexo_transfer_flow('receive',$1::jsonb)",[JSON.stringify({transfer_id:transfer})]);
 const balances=(await db.query<{warehouse_id:string;on_hand:string}>('select warehouse_id,on_hand from material_stock where material_id=$1',[mat])).rows;
 assert.equal(Number(balances.find(x=>x.warehouse_id===a)?.on_hand),30);
 assert.equal(Number(balances.find(x=>x.warehouse_id===b)?.on_hand),80);
 } finally {await db.close();}
});
