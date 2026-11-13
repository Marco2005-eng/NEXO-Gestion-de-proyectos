import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('fase 10: limpieza segura de duplicados y chequeo de integridad', { timeout: 120000 }, async () => {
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
      'supabase/migrations/20261011070000_restricted_documents.sql',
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
      'supabase/migrations/20261104070000_inventory_adjustments_transfers.sql',
      'supabase/migrations/20261104080000_project_budget_enhancements.sql',
      'supabase/migrations/20261104090000_documents_and_reports.sql'
    ]) {
      await db.exec(sql(file));
    }

    const admin = '11111111-1111-4111-8111-111111111111';
    const userA = '22222222-2222-4222-8222-222222222222';
    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@example.test'),
      ($2, 'usera@example.test')
    `, [admin, userA]);

    await db.query("select private.bootstrap_organization('Empresa Limpieza', 'limpieza-org', $1)", [admin]);
    const org = (await db.query<{ id: string }>("select id from organizations where slug='limpieza-org'")).rows[0].id;

    const project = (await db.query<{ id: string }>(
      "insert into projects(organization_id, code, name, budget) values($1, 'P10', 'Proyecto Auditoría', 10000) returning id",
      [org]
    )).rows[0].id;

    await db.query("insert into organization_members(organization_id, user_id, status) values($1, $2, 'active')", [org, userA]);
    const memberA = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [userA])).rows[0].id;

    // 1. Simular duplicados en member_role_assignments
    const roleId = (await db.query<{ id: string }>("select id from roles where organization_id=$1 limit 1", [org])).rows[0].id;
    await db.query(`
      insert into member_role_assignments(organization_id, member_id, role_id, scope_type, project_id)
      values($1, $2, $3, 'project', $4)
    `, [org, memberA, roleId, project]);

    await db.query(`
      insert into member_role_assignments(organization_id, member_id, role_id, scope_type, project_id)
      values($1, $2, $3, 'project', $4)
    `, [org, memberA, roleId, project]);

    const mraBefore = (await db.query<{ count: string }>(
      'select count(*) as count from member_role_assignments where member_id=$1 and role_id=$2 and project_id=$3',
      [memberA, roleId, project]
    )).rows[0].count;
    assert.equal(Number(mraBefore), 2, 'Debe haber 2 asignaciones idénticas antes de la limpieza');

    // 2. Simular notificaciones duplicadas
    await db.query(`
      insert into notifications(organization_id, recipient_user_id, notification_type, title, body, action_url)
      values($1, $2, 'task', 'Aviso de Entrega', 'Tu entrega fue aprobada', '/tareas')
    `, [org, userA]);

    await db.query(`
      insert into notifications(organization_id, recipient_user_id, notification_type, title, body, action_url)
      values($1, $2, 'task', 'Aviso de Entrega', 'Tu entrega fue aprobada', '/tareas')
    `, [org, userA]);

    const notifBefore = (await db.query<{ count: string }>(
      "select count(*) as count from notifications where recipient_user_id=$1 and title='Aviso de Entrega'",
      [userA]
    )).rows[0].count;
    assert.equal(Number(notifBefore), 2, 'Debe haber 2 notificaciones repetidas antes de la limpieza');

    // 3. Simular silenciamiento viejo expirado (> 30 días)
    await db.query(`
      insert into alert_acknowledgements(user_id, alert_key, snoozed_until, acknowledged_at)
      values($1, 'alerta-vieja', now() - interval '35 days', now() - interval '40 days')
    `, [userA]);

    // 4. Ejecutar migración 33 de limpieza de duplicados y mantenimiento
    await db.exec(sql('supabase/migrations/20261104100000_cleanup_duplicates.sql'));

    // 5. Verificar que member_role_assignments conservó 1 fila
    const mraAfter = (await db.query<{ count: string }>(
      'select count(*) as count from member_role_assignments where member_id=$1 and role_id=$2 and project_id=$3',
      [memberA, roleId, project]
    )).rows[0].count;
    assert.equal(Number(mraAfter), 1, 'Debe quedar exactamente 1 asignación activa tras la deduplicación');

    // 6. Verificar que el índice de unicidad impide reinsertar duplicados
    await assert.rejects(
      async () => {
        await db.query(`
          insert into member_role_assignments(organization_id, member_id, role_id, scope_type, project_id)
          values($1, $2, $3, 'project', $4)
        `, [org, memberA, roleId, project]);
      },
      /unique|duplicate/i,
      'El índice uq_member_role_assignments_scope debe rechazar asignaciones duplicadas'
    );

    // 7. Verificar que notifications conservó 1 fila
    const notifAfter = (await db.query<{ count: string }>(
      "select count(*) as count from notifications where recipient_user_id=$1 and title='Aviso de Entrega'",
      [userA]
    )).rows[0].count;
    assert.equal(Number(notifAfter), 1, 'Debe quedar exactamente 1 notificación tras la limpieza');

    // 8. Verificar que el silenciamiento expirado fue purgado
    const ackAfter = (await db.query<{ count: string }>(
      "select count(*) as count from alert_acknowledgements where alert_key='alerta-vieja'"
    )).rows[0].count;
    assert.equal(Number(ackAfter), 0, 'Los silenciamientos expirados > 30 días deben ser purgados');

    // 9. Ejecutar RPC de diagnóstico nexo_database_integrity_check
    const integrityResult = (await db.query<{ nexo_database_integrity_check: { healthy: boolean; metrics: Record<string, number> } }>(
      'select public.nexo_database_integrity_check($1)',
      [org]
    )).rows[0].nexo_database_integrity_check;

    assert.equal(integrityResult.healthy, true, 'El estado de salud de la base de datos debe ser healthy = true');
    assert.equal(integrityResult.metrics.negative_stocks, 0);
    assert.equal(integrityResult.metrics.duplicate_role_assignments, 0);
    assert.equal(integrityResult.metrics.unjustified_closed_requests, 0);

    console.log('✅ Fase 10 probada exitosamente: Deduplicación segura, consolidación y chequeo de integridad.');
  } finally {
    await db.close();
  }
});

