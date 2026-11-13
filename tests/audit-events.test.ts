import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('auditoria: tabla append-only, helper log_audit_event y RLS', { timeout: 60000 }, async () => {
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
    ]) {
      await db.exec(sql(file));
    }

    const adminUser = '11111111-1111-4111-8111-111111111111';
    const auditorUser = '22222222-2222-4222-8222-222222222222';
    const regularUser = '33333333-3333-4333-8333-333333333333';
    const outsiderUser = '44444444-4444-4444-8444-444444444444';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@test.org'),
      ($2, 'auditor@test.org'),
      ($3, 'regular@test.org'),
      ($4, 'outsider@other.org')
    `, [adminUser, auditorUser, regularUser, outsiderUser]);

    // Bootstrap org 1
    await db.query("select private.bootstrap_organization('Empresa Uno', 'empresa-uno', $1)", [adminUser]);
    const org1 = (await db.query<{ id: string }>("select id from organizations where slug='empresa-uno'")).rows[0].id;

    // Bootstrap org 2 for outsider
    await db.query("select private.bootstrap_organization('Empresa Dos', 'empresa-dos', $1)", [outsiderUser]);
    const org2 = (await db.query<{ id: string }>("select id from organizations where slug='empresa-dos'")).rows[0].id;

    // Add auditor and regular to org 1
    await db.query("insert into organization_members(organization_id, user_id, status) values ($1, $2, 'active'), ($1, $3, 'active')", [org1, auditorUser, regularUser]);
    const auditorMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [auditorUser])).rows[0].id;

    // Assign audit.view role to auditor in org 1
    const auditorRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='auditor'", [org1])).rows[0].id;
    await db.query("insert into member_role_assignments(organization_id, member_id, role_id, scope_type) values ($1, $2, $3, 'organization')", [org1, auditorMember, auditorRole]);

    const asUser = async (uid: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
      await db.exec('set role authenticated');
    };

    // 1. Inserción mediante helper log_audit_event
    await asUser(adminUser);
    const taskId = '99999999-9999-4999-8999-999999999999';
    const event1 = await db.query<{ log_audit_event: string }>(
      "select log_audit_event($1, 'task', $2, 'create', null, 'pending', 'Creación inicial de la tarea', '{\"priority\":\"high\"}'::jsonb)",
      [org1, taskId]
    );
    assert.ok(event1.rows[0].log_audit_event, 'Debe retornar el ID del evento creado');

    // 2. Intento de UPDATE directo debe fallar por el trigger prevent_audit_event_mutation
    await assert.rejects(
      async () => {
        await db.query("update audit_events set action='hack' where id=$1", [event1.rows[0].log_audit_event]);
      },
      /audit_events es inmutable/,
      'El trigger debe impedir cualquier UPDATE en audit_events'
    );

    // 3. Intento de DELETE directo debe fallar por el trigger
    await assert.rejects(
      async () => {
        await db.query("delete from audit_events where id=$1", [event1.rows[0].log_audit_event]);
      },
      /audit_events es inmutable/,
      'El trigger debe impedir cualquier DELETE en audit_events'
    );

    // 4. Regla general de rechazo: motivo obligatorio de al menos 10 caracteres
    await assert.rejects(
      async () => {
        await db.query(
          "select log_audit_event($1, 'task', $2, 'reject', 'in_review', 'needs_changes', 'corto')",
          [org1, taskId]
        );
      },
      /El motivo es obligatorio y debe tener al menos 10 caracteres/,
      'Debe fallar si el motivo de rechazo tiene menos de 10 caracteres'
    );

    // Rechazo con motivo válido de ≥ 10 caracteres sí procede
    const rejectEvent = await db.query<{ log_audit_event: string }>(
      "select log_audit_event($1, 'task', $2, 'reject', 'in_review', 'needs_changes', 'Faltan evidencias fotográficas del vaciado de concreto')",
      [org1, taskId]
    );
    assert.ok(rejectEvent.rows[0].log_audit_event, 'Debe proceder cuando el motivo tiene al menos 10 caracteres');

    // 5. Verificación de RLS:
    // RegularUser inserta su propio evento
    await asUser(regularUser);
    const regularEvent = await db.query<{ log_audit_event: string }>(
      "select log_audit_event($1, 'task', $2, 'submit', 'in_progress', 'in_review', 'Entrega de informe')",
      [org1, taskId]
    );
    assert.ok(regularEvent.rows[0].log_audit_event);

    // RegularUser solo debe ver eventos donde actor_id = su uid (no tiene audit.view)
    const regularSeen = await db.query<{ id: string }>('select id from audit_events');
    assert.equal(regularSeen.rows.length, 1, 'Regular solo ve su propio evento');
    assert.equal(regularSeen.rows[0].id, regularEvent.rows[0].log_audit_event);

    // AuditorUser con permiso audit.view en org1 ve todos los eventos de org1
    await asUser(auditorUser);
    const auditorSeen = await db.query<{ id: string }>('select id from audit_events');
    assert.equal(auditorSeen.rows.length, 3, 'Auditor ve todos los eventos de su organización');

    // OutsiderUser de org2 no ve ningún evento de org1
    await asUser(outsiderUser);
    const outsiderSeen = await db.query<{ id: string }>('select id from audit_events');
    assert.equal(outsiderSeen.rows.length, 0, 'Usuario de otra organización no ve eventos ajenos');

    // 6. Verificación de la función RPC nexo_entity_audit_events
    await asUser(adminUser);
    const entityHistory = await db.query<{ action: string; reason: string }>(
      "select action, reason from nexo_entity_audit_events('task', $1)",
      [taskId]
    );
    assert.equal(entityHistory.rows.length, 3, 'Debe retornar los 3 eventos asociados a la tarea');
    assert.equal(entityHistory.rows[0].action, 'submit', 'El evento más reciente debe estar primero');
  } finally {
    await db.close();
  }
});

