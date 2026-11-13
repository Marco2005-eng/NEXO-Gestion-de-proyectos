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
    assert.equal(Number(overloads.rows[0].count), 1, 'Solo debe existir 1 firma de log_audit_event');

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
