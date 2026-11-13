import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('task-progress: P2 (responsable y fechas), bloqueo de update directo de progreso, SoD y ponderacion', { timeout: 60000 }, async () => {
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
      'supabase/migrations/20261104000000_audit_events.sql',
      'supabase/migrations/20261104010000_roles_plantillas_y_pendientes.sql',
      'supabase/migrations/20261104020000_task_progress_and_cronograma.sql',
    ]) {
      await db.exec(sql(file));
    }

    const adminUser = '11111111-1111-4111-8111-111111111111';
    const pmUser = '22222222-2222-4222-8222-222222222222';
    const supUser = '33333333-3333-4333-8333-333333333333';
    const workerUser = '44444444-4444-4444-8444-444444444444';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@nexo.test'), ($2, 'pm@nexo.test'), ($3, 'sup@nexo.test'), ($4, 'worker@nexo.test')
    `, [adminUser, pmUser, supUser, workerUser]);

    await db.query(`
      insert into profiles(id, display_name) values
      ($1, 'Admin'), ($2, 'PM'), ($3, 'Supervisor'), ($4, 'Colaborador')
      on conflict (id) do update set display_name = excluded.display_name
    `, [adminUser, pmUser, supUser, workerUser]);

    const org = (await db.query<{ id: string }>(
      "select private.bootstrap_organization('Empresa Constructora', 'empresa-const', $1) as id",
      [adminUser]
    )).rows[0].id;

    // Vincular miembros
    await db.query(`
      insert into organization_members (organization_id, user_id, status) values
      ($1, $2, 'active'), ($1, $3, 'active'), ($1, $4, 'active')
    `, [org, pmUser, supUser, workerUser]);

    const pmMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [pmUser])).rows[0].id;
    const supMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [supUser])).rows[0].id;
    const workerMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [workerUser])).rows[0].id;

    // Crear proyecto
    const proj = (await db.query<{ id: string }>(
      "insert into projects(organization_id, code, name, budget, created_by) values ($1, 'PRJ-1', 'Torre 1', 100000, $2) returning id",
      [org, pmUser]
    )).rows[0].id;

    // Asignar roles en el proyecto
    const pmRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='project_manager'", [org])).rows[0].id;
    const supRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='supervisor'", [org])).rows[0].id;
    const workerRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='member'", [org])).rows[0].id;

    await db.query(`
      insert into member_role_assignments(organization_id, member_id, role_id, scope_type, project_id) values
      ($1, $2, $3, 'project', $4),
      ($1, $5, $6, 'project', $4),
      ($1, $7, $8, 'project', $4)
    `, [org, pmMember, pmRole, proj, supMember, supRole, workerMember, workerRole]);

    const asUser = async (uid: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
      await db.exec('set role authenticated');
    };

    // 1. REGLA P2: Intentar pasar a 'in_progress' sin responsable o sin fechas
    await asUser(pmUser);

    const task1 = (await db.query<{ id: string }>(`
      insert into tasks (project_id, title, status_code, progress, created_by)
      values ($1, 'Trazo y replanteo', 'pending', 0, $2) returning id
    `, [proj, pmUser])).rows[0].id;

    // Sin responsable ni fechas -> debe fallar al intentar pasar a in_progress
    await assert.rejects(
      async () => {
        await db.query("update tasks set status_code = 'in_progress' where id = $1", [task1]);
      },
      /Para pasar a En progreso, la tarea debe tener un responsable asignado/
    );

    // Asignar responsable pero sin fechas -> debe fallar
    await db.query("update tasks set responsible_id = $1 where id = $2", [workerMember, task1]);
    await assert.rejects(
      async () => {
        await db.query("update tasks set status_code = 'in_progress' where id = $1", [task1]);
      },
      /Para pasar a En progreso, la tarea debe tener fechas de inicio y vencimiento/
    );

    // Asignar fechas válidas -> ahora sí pasa a in_progress
    await db.query(`
      update tasks set start_date = '2026-11-01', due_date = '2026-11-10', status_code = 'in_progress'
      where id = $1
    `, [task1]);

    const updatedTask1 = (await db.query<{ status_code: string }>("select status_code from tasks where id = $1", [task1])).rows[0];
    assert.equal(updatedTask1.status_code, 'in_progress', 'La tarea con responsable y fechas debe pasar a in_progress');

    // 2. BLOQUEO KANBAN A COMPLETED: Arrastrar directo a 'completed' sin entrega aprobada debe ser rechazado
    await assert.rejects(
      async () => {
        await db.query("update tasks set status_code = 'completed' where id = $1", [task1]);
      },
      /Completar una tarea requiere una entrega aprobada al 100%/
    );

    // 3. BLOQUEO DE UPDATE DIRECTO DE PROGRESO:
    // Intentar modificar directamente progress en tasks con rol de usuario debe fallar por trigger
    await asUser(pmUser);
    await assert.rejects(
      async () => {
        await db.query("update tasks set progress = 80 where id = $1", [task1]);
      },
      /El avance solo cambia con una revisión aprobada de sus evidencias/
    );

    // 4. AVANCE PONDERADO DEL PROYECTO:
    // Crear una segunda tarea en el mismo proyecto con diferente peso
    await asUser(pmUser);
    const task2 = (await db.query<{ id: string }>(`
      insert into tasks (project_id, title, status_code, progress, weight, created_by, responsible_id, start_date, due_date)
      values ($1, 'Estructura pesada', 'in_progress', 0, 3, $2, $3, '2026-11-05', '2026-11-20') returning id
    `, [proj, pmUser, workerMember])).rows[0].id;

    // Tarea 1 tiene peso 1 (default) y avance 0
    // Tarea 2 tiene peso 3 y avance 0
    // Total ponderado = 0%
    const progress0 = (await db.query<{ progress_percent: number }>(
      "select progress_percent from project_progress_summary where project_id = $1",
      [proj]
    )).rows[0].progress_percent;
    assert.equal(Number(progress0), 0);

    // Simular que tarea 1 (peso 1) se completa al 100% mediante entrega aprobada
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    const submissionId = (await db.query<{ id: string }>(`
      insert into task_submissions (task_id, submitted_by, requested_progress, confirmed_progress, summary, status, reviewed_by, reviewed_at)
      values ($1, $2, 100, 100, 'Trabajo completado al 100%', 'approved', $3, now()) returning id
    `, [task1, workerUser, supUser])).rows[0].id;

    await db.query("update tasks set status_code = 'completed', progress = 100, completed_at = now() where id = $1", [task1]);

    // Tarea 1 (peso 1, avance 100) -> 1 * 100 = 100
    // Tarea 2 (peso 3, avance 0)   -> 3 * 0 = 0
    // Total ponderado = 100 / (1 + 3) = 25% (NO 50% como sería con promedio simple!)
    const weightedProg = (await db.query<{ progress_percent: number }>(
      "select progress_percent from project_progress_summary where project_id = $1",
      [proj]
    )).rows[0].progress_percent;
    assert.equal(Number(weightedProg), 25, 'El avance ponderado debe ser 25%');

    // 5. TAREAS CANCELADAS SE EXCLUYEN DE LA PONDERACIÓN:
    // Si agregamos una Tarea 3 cancelada con peso 10, no debe alterar el 25%
    await db.query(`
      insert into tasks (project_id, title, status_code, progress, weight, created_by, responsible_id)
      values ($1, 'Tarea descartada', 'cancelled', 0, 10, $2, $3)
    `, [proj, pmUser, workerMember]);

    const weightedProgAfterCancel = (await db.query<{ progress_percent: number }>(
      "select progress_percent from project_progress_summary where project_id = $1",
      [proj]
    )).rows[0].progress_percent;
    assert.equal(Number(weightedProgAfterCancel), 25, 'Las tareas canceladas no deben entrar al cálculo de avance ponderado');

    // 6. SoD: El autor de la entrega no puede aprobar su propia entrega
    await asUser(workerUser);
    await assert.rejects(
      async () => {
        await db.query(`
          select nexo_task_command('task.review', jsonb_build_object(
            'task_id', $1::text,
            'submission_id', $2::text,
            'decision', 'approved',
            'evidence_checked', 'true'
          ))
        `, [task2, submissionId]);
      },
      /No puedes aprobar ni revisar tu propia tarea|No eres jefe o revisor autorizado/
    );

    // 7. Flujo real de nexo_task_command('task.submit') y ('task.review') con log_audit_event
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.query(`
      insert into project_members (project_id, member_id)
      values ($1, $2), ($1, $3)
      on conflict do nothing
    `, [proj, workerMember, supMember]);
    await db.query(`
      insert into task_assignees (task_id, member_id, assignment_type, assigned_by)
      values ($1, $2, 'responsible', $3), ($1, $4, 'reviewer', $3)
    `, [task2, workerMember, pmUser, supMember]);

    const evidencePath = `${workerUser}/${task2}/foto-avance.jpg`;
    await db.query(`
      insert into storage.objects (bucket_id, name, owner_id, metadata)
      values ('task-evidence', $1, $2, '{"mimetype":"image/jpeg","size":1024}'::jsonb)
    `, [evidencePath, workerUser]);

    await asUser(workerUser);
    const sub2Res = await db.query<{ nexo_task_command: string }>(`
      select nexo_task_command('task.submit', jsonb_build_object(
        'task_id', $1::text,
        'requested_progress', 60,
        'summary', 'Se completó el armado de estructura principal según plano.',
        'files', jsonb_build_array(jsonb_build_object(
          'path', $2::text,
          'file_name', 'foto-avance.jpg',
          'mime_type', 'image/jpeg',
          'file_size', 1024
        ))
      ))
    `, [task2, evidencePath]);
    const sub2Id = sub2Res.rows[0].nexo_task_command;
    assert.ok(sub2Id, 'task.submit debe devolver el ID de la entrega y registrar auditoría sin error');

    await asUser(supUser);
    await db.query(`
      select nexo_task_command('task.review', jsonb_build_object(
        'task_id', $1::text,
        'submission_id', $2::text,
        'decision', 'approved',
        'confirmed_progress', 60,
        'evidence_checked', 'true',
        'comment', 'Evidencia verificada correctamente.'
      ))
    `, [task2, sub2Id]);

    const task2After = (await db.query<{ progress: number; status_code: string }>(
      'select progress, status_code from tasks where id = $1',
      [task2]
    )).rows[0];
    assert.equal(Number(task2After.progress), 60);
    assert.equal(task2After.status_code, 'in_progress');

  } finally {
    await db.close();
  }
});

