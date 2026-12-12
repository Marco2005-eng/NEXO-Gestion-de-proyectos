import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('bd: todas las migraciones aplican limpiamente con índices y vista optimizada', { timeout: 120000 }, async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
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
      grant usage on schema storage to authenticated; grant select,insert,delete on storage.objects to authenticated;
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
    `);

    const migrationsDir = join(process.cwd(), 'supabase', 'migrations');
    const files = readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort();
    assert.ok(files.includes('20261112000000_common_areas_seed.sql'));
    assert.ok(files.includes('20261112010000_db_cleanup_and_performance.sql'));

    for (const file of files) {
      await db.exec(readFileSync(join(migrationsDir, file), 'utf8'));
    }

    const overloads = await db.query<{ count: string }>(
      "select count(*) as count from pg_proc where proname = 'log_audit_event'"
    );
    assert.equal(Number(overloads.rows[0].count), 2, 'Firma canónica y adaptador para operaciones antiguas');

    const actor = '11111111-1111-4111-8111-111111111111';
    const spoofed = '22222222-2222-4222-8222-222222222222';
    await db.query("insert into auth.users(id,email) values ($1,'audit@test.invalid'),($2,'other@test.invalid')", [actor, spoofed]);
    const org = (await db.query<{id:string}>("select private.bootstrap_organization('Audit compatibility','audit-compatibility',$1) id", [actor])).rows[0].id;
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor]);
    await db.exec('set role authenticated');
    const legacy = (await db.query<{id:string}>(
      "select public.log_audit_event($1::uuid,$2::uuid,'task',$3::uuid,'submit_review','pending','in_review',null,'{\"requested_progress\":100}'::jsonb) id",
      [org, spoofed, actor]
    )).rows[0].id;
    const event = (await db.query<{actor_id:string;metadata:{requested_progress:number}}>('select actor_id,metadata from audit_events where id=$1',[legacy])).rows[0];
    assert.equal(event.actor_id, actor, 'El argumento antiguo no puede suplantar al actor autenticado');
    assert.equal(event.metadata.requested_progress, 100);
    await assert.rejects(db.query("select public.log_audit_event($1::uuid,$2::uuid,'task',$3::uuid,'reject','in_review','needs_changes','corto','{}'::jsonb)",[org,spoofed,actor]), /al menos 10 caracteres/);
    await db.exec('reset role');

    const indexes = await db.query<{ indexname: string }>(
      `select indexname from pg_indexes
       where schemaname = 'public'
         and indexname in (
           'idx_inventory_adjustments_org_wh_status',
           'idx_warehouse_transfers_org_wh_status',
           'idx_task_submissions_task_submitted_at',
           'idx_document_library_org_project',
           'idx_material_delivery_items_delivery'
         )`
    );
    assert.equal(indexes.rows.length, 5, 'Deben existir los nuevos índices de rendimiento');

    const viewCols = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and table_name = 'material_request_item_balances'`
    );
    const colNames = viewCols.rows.map((r) => r.column_name);
    for (const required of [
      'request_item_id',
      'quantity_confirmed',
      'quantity_returned',
      'quantity_returned_good',
      'quantity_returned_damaged',
      'quantity_used',
      'quantity_used_verified',
      'quantity_unjustified'
    ]) {
      assert.ok(colNames.includes(required), `Falta columna ${required} en material_request_item_balances`);
    }
  } finally {
    await db.close();
  }
});
