import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('pending-actions: SoD, visibilidad por rol y respeto a materials_enabled', { timeout: 60000 }, async () => {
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
      'supabase/migrations/20261011020000_task_review.sql',
      'supabase/migrations/20261011030000_task_progress_review.sql',
      'supabase/migrations/20261011070000_restricted_documents.sql',
      'supabase/migrations/20261011110000_material_investment_budget.sql',
      'supabase/migrations/20261012000000_material_flow_completion.sql',
      'supabase/migrations/20261104000000_audit_events.sql',
      'supabase/migrations/20261104010000_roles_plantillas_y_pendientes.sql',
    ]) {
      await db.exec(sql(file));
    }

    const adminUser = '11111111-1111-4111-8111-111111111111';
    const leadUser = '22222222-2222-4222-8222-222222222222';
    const supUser = '33333333-3333-4333-8333-333333333333';
    const workerUser = '44444444-4444-4444-8444-444444444444';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@test.org'),
      ($2, 'lead@test.org'),
      ($3, 'sup@test.org'),
      ($4, 'worker@test.org')
    `, [adminUser, leadUser, supUser, workerUser]);

    await db.query("select private.bootstrap_organization('Empresa Alfa', 'empresa-alfa', $1)", [adminUser]);
    const org = (await db.query<{ id: string }>("select id from organizations where slug='empresa-alfa'")).rows[0].id;

    // Crear miembros
    await db.query(`
      insert into organization_members(organization_id, user_id, status) values
      ($1, $2, 'active'),
      ($1, $3, 'active'),
      ($1, $4, 'active')
    `, [org, leadUser, supUser, workerUser]);

    const leadMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [leadUser])).rows[0].id;
    const supMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [supUser])).rows[0].id;
    const workerMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [workerUser])).rows[0].id;

    // Crear un proyecto
    const proj = (await db.query<{ id: string }>(
      "insert into projects(organization_id, code, name, budget) values ($1, 'PRJ-1', 'Edificio Central', 50000) returning id",
      [org]
    )).rows[0].id;

    // Asignar roles
    const pmRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='project_manager'", [org])).rows[0].id;
    const supRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='supervisor'", [org])).rows[0].id;
    const workerRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='member'", [org])).rows[0].id;

    await db.query(`
      insert into member_role_assignments(organization_id, member_id, role_id, scope_type, project_id) values
      ($1, $2, $3, 'project', $4),
      ($1, $5, $6, 'project', $4),
      ($1, $7, $8, 'project', $4)
    `, [org, leadMember, pmRole, proj, supMember, supRole, workerMember, workerRole]);

    const asUser = async (uid: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
      await db.exec('set role authenticated');
    };

    // 1. Crear solicitud de material creada por el colaborador (worker)
    const reqId = (await db.query<{ id: string }>(`
      insert into material_requests (organization_id, project_id, request_number, status_code, requested_by_member_id, justification, created_by)
      values ($1, $2, 'REQ-001', 'pending', $3, 'Materiales para acabados de piso', $4) returning id
    `, [org, proj, workerMember, workerUser])).rows[0].id;

    // SoD: Worker NO debe ver su solicitud en "Por aprobar"
    await asUser(workerUser);
    const workerPending = await db.query<{ category: string; entity_id: string }>(
      "select category, entity_id from get_my_pending_actions($1)",
      [org]
    );
    const workerApprovals = workerPending.rows.filter(r => r.category === 'approve' && r.entity_id === reqId);
    assert.equal(workerApprovals.length, 0, 'El solicitante no puede ver su propia solicitud en Por aprobar (SoD)');

    // El Jefe de Proyecto (leadUser) sí debe ver la solicitud en "Por aprobar"
    await asUser(leadUser);
    const leadPending = await db.query<{ category: string; entity_id: string; title: string }>(
      "select category, entity_id, title from get_my_pending_actions($1)",
      [org]
    );
    const leadApprovals = leadPending.rows.filter(r => r.category === 'approve' && r.entity_id === reqId);
    assert.equal(leadApprovals.length, 1, 'El jefe de proyecto debe ver la solicitud de materiales por aprobar');
    assert.ok(leadApprovals[0].title.includes('REQ-001'));

    // 2. Crear tarea en 'in_review' con entrega enviada por el colaborador
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");

    const taskId = (await db.query<{ id: string }>(`
      insert into tasks (project_id, title, status_code, progress, created_by)
      values ($1, 'Vaciado de losa', 'in_progress', 50, $2) returning id
    `, [proj, leadUser])).rows[0].id;

    await db.query(`
      insert into task_submissions (task_id, submitted_by, requested_progress, summary, status)
      values ($1, $2, 50, 'Losa completada al 50%', 'pending')
    `, [taskId, workerUser]);

    await db.query(`update tasks set status_code = 'in_review' where id = $1`, [taskId]);

    // Worker NO debe ver la entrega de su propia tarea en "Por revisar" (SoD)
    await asUser(workerUser);
    const workerReviews = (await db.query<{ category: string; entity_id: string }>(
      "select category, entity_id from get_my_pending_actions($1)",
      [org]
    )).rows.filter(r => r.category === 'review' && r.entity_id === taskId);
    assert.equal(workerReviews.length, 0, 'El ejecutor no puede ver su propia entrega en Por revisar (SoD)');

    // Supervisor (supUser) SÍ debe verla en "Por revisar"
    await asUser(supUser);
    const supReviews = (await db.query<{ category: string; entity_id: string }>(
      "select category, entity_id from get_my_pending_actions($1)",
      [org]
    )).rows.filter(r => r.category === 'review' && r.entity_id === taskId);
    assert.equal(supReviews.length, 1, 'El supervisor debe ver la entrega pendiente de revisión');

    // 3. Probar desactivación de materiales:
    // Si materials_enabled = false en la organización, las solicitudes no deben aparecer
    await db.exec('reset role');
    await db.query("update organizations set materials_enabled = false where id=$1", [org]);

    await asUser(leadUser);
    const leadPendingAfterDisable = await db.query<{ category: string; entity_id: string }>(
      "select category, entity_id from get_my_pending_actions($1)",
      [org]
    );
    const materialReqsAfter = leadPendingAfterDisable.rows.filter(r => r.entity_id === reqId);
    assert.equal(materialReqsAfter.length, 0, 'Al desactivar materiales, las solicitudes no deben figurar en pendientes');

  } finally {
    await db.close();
  }
});

