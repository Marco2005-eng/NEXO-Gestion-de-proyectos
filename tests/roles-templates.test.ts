import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('roles-templates: 5 plantillas predefinidas y control de modulo de materiales', { timeout: 60000 }, async () => {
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
      'supabase/migrations/20261104000000_audit_events.sql',
      'supabase/migrations/20261104010000_roles_plantillas_y_pendientes.sql',
    ]) {
      await db.exec(sql(file));
    }

    const adminUser = '11111111-1111-4111-8111-111111111111';
    await db.query("insert into auth.users(id, email) values ($1, 'admin@test.org')", [adminUser]);

    await db.query("select private.bootstrap_organization('Empresa Demo', 'empresa-demo', $1)", [adminUser]);
    const org = (await db.query<{ id: string; materials_enabled: boolean }>("select id, materials_enabled from organizations where slug='empresa-demo'")).rows[0];

    assert.equal(org.materials_enabled, true, 'Por defecto el módulo de materiales debe estar habilitado');

    // Comprobar que los 5 roles existen en la organización
    const roles = await db.query<{ code: string }>("select code from roles where organization_id=$1", [org.id]);
    const codes = roles.rows.map(r => r.code);

    assert.ok(codes.includes('admin'), 'Debe existir rol admin');
    assert.ok(codes.includes('project_manager'), 'Debe existir rol project_manager');
    assert.ok(codes.includes('supervisor'), 'Debe existir rol supervisor');
    assert.ok(codes.includes('member'), 'Debe existir rol member (colaborador)');
    assert.ok(codes.includes('warehouse_manager'), 'Debe existir rol warehouse_manager (almacenero)');

    // Comprobar permisos del Supervisor
    const supRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='supervisor'", [org.id])).rows[0].id;
    const supPerms = (await db.query<{ code: string }>(
      "select p.code from role_permissions rp join permissions p on p.id=rp.permission_id where rp.role_id=$1",
      [supRole]
    )).rows.map(p => p.code);

    assert.ok(supPerms.includes('task.view'), 'Supervisor debe tener task.view');
    assert.ok(supPerms.includes('task.review'), 'Supervisor debe tener task.review');
    assert.ok(!supPerms.includes('material.approve'), 'Supervisor no debe tener material.approve');

    // Comprobar permisos del Almacenero
    const wmRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='warehouse_manager'", [org.id])).rows[0].id;
    const wmPerms = (await db.query<{ code: string }>(
      "select p.code from role_permissions rp join permissions p on p.id=rp.permission_id where rp.role_id=$1",
      [wmRole]
    )).rows.map(p => p.code);

    assert.ok(wmPerms.includes('material.manage_stock'), 'Almacenero debe tener material.manage_stock');
    assert.ok(wmPerms.includes('material.purchase'), 'Almacenero debe tener material.purchase');
    assert.ok(wmPerms.includes('material.return_verify'), 'Almacenero debe tener material.return_verify');

    // Comprobar toggle de materiales
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [adminUser]);
    await db.exec('set role authenticated');

    await db.query("select nexo_toggle_materials($1, false)", [org.id]);
    const disabledOrg = (await db.query<{ materials_enabled: boolean }>("select materials_enabled from organizations where id=$1", [org.id])).rows[0];
    assert.equal(disabledOrg.materials_enabled, false, 'materials_enabled debe cambiar a false');

  } finally {
    await db.close();
  }
});

