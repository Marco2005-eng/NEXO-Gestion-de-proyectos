import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('alerts: motor de alertas calculadas, visibilidad por rol y silenciamiento con snooze', { timeout: 60000 }, async () => {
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
      'supabase/migrations/20261011050000_material_import_requests.sql',
      'supabase/migrations/20261011110000_material_investment_budget.sql',
      'supabase/migrations/20261012000000_material_flow_completion.sql',
      'supabase/migrations/20261104000000_audit_events.sql',
      'supabase/migrations/20261104010000_roles_plantillas_y_pendientes.sql',
      'supabase/migrations/20261104020000_task_progress_and_cronograma.sql',
      'supabase/migrations/20261104030000_alerts_system.sql',
    ]) {
      await db.exec(sql(file));
    }

    const adminUser = '11111111-1111-4111-8111-111111111111';
    const pmUser = '22222222-2222-4222-8222-222222222222';
    const whUser = '33333333-3333-4333-8333-333333333333';
    const workerUser = '44444444-4444-4444-8444-444444444444';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@nexo.test'), ($2, 'pm@nexo.test'), ($3, 'wh@nexo.test'), ($4, 'worker@nexo.test')
    `, [adminUser, pmUser, whUser, workerUser]);

    await db.query(`
      insert into profiles(id, display_name) values
      ($1, 'Admin'), ($2, 'Jefe PM'), ($3, 'Almacenero'), ($4, 'Colaborador')
      on conflict (id) do update set display_name = excluded.display_name
    `, [adminUser, pmUser, whUser, workerUser]);

    const org = (await db.query<{ id: string }>(
      "select private.bootstrap_organization('Constructora Alertas', 'const-alertas', $1) as id",
      [adminUser]
    )).rows[0].id;

    // Vincular miembros
    await db.query(`
      insert into organization_members (organization_id, user_id, status) values
      ($1, $2, 'active'), ($1, $3, 'active'), ($1, $4, 'active')
    `, [org, pmUser, whUser, workerUser]);

    const pmMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [pmUser])).rows[0].id;
    const whMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [whUser])).rows[0].id;
    const workerMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [workerUser])).rows[0].id;

    // Crear un proyecto
    const proj = (await db.query<{ id: string }>(
      "insert into projects(organization_id, code, name, budget, created_by) values ($1, 'PRJ-ALT', 'Puente Nuevo', 10000, $2) returning id",
      [org, pmUser]
    )).rows[0].id;

    // Asignar roles
    const pmRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='project_manager'", [org])).rows[0].id;
    const whRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='warehouse_manager'", [org])).rows[0].id;
    const workerRole = (await db.query<{ id: string }>("select id from roles where organization_id=$1 and code='member'", [org])).rows[0].id;

    await db.query(`
      insert into member_role_assignments(organization_id, member_id, role_id, scope_type, project_id) values
      ($1, $2, $3, 'project', $4),
      ($1, $5, $6, 'organization', null),
      ($1, $7, $8, 'project', $4)
    `, [org, pmMember, pmRole, proj, whMember, whRole, workerMember, workerRole]);

    const asUser = async (uid: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid]);
      await db.exec('set role authenticated');
    };

    // 1. TAREA VENCIDA (task_overdue) Y TAREA POR VENCER (task_due_soon)
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");

    // Tarea 1: Vencida ayer
    const taskOverdue = (await db.query<{ id: string }>(`
      insert into tasks (project_id, title, status_code, progress, created_by, responsible_id, start_date, due_date)
      values ($1, 'Cimentación vencida', 'in_progress', 30, $2, $3, current_date - 10, current_date - 1) returning id
    `, [proj, pmUser, workerMember])).rows[0].id;

    // Tarea 2: Vence en 2 días (próxima a vencer)
    const taskDueSoon = (await db.query<{ id: string }>(`
      insert into tasks (project_id, title, status_code, progress, created_by, responsible_id, start_date, due_date)
      values ($1, 'Vaciado próximo', 'in_progress', 10, $2, $3, current_date - 2, current_date + 2) returning id
    `, [proj, pmUser, workerMember])).rows[0].id;

    // Tarea 3: Vence en 20 días (no debe disparar alerta)
    const taskFuture = (await db.query<{ id: string }>(`
      insert into tasks (project_id, title, status_code, progress, created_by, responsible_id, start_date, due_date)
      values ($1, 'Pintura lejana', 'pending', 0, $2, $3, current_date + 15, current_date + 20) returning id
    `, [proj, pmUser, workerMember])).rows[0].id;

    // Como workerUser: debe ver taskOverdue y taskDueSoon
    await asUser(workerUser);
    const workerAlerts = await db.query<{ alert_key: string; rule_code: string; severity: string }>(
      "select alert_key, rule_code, severity from get_system_alerts($1)",
      [org]
    );

    const overdueAlert = workerAlerts.rows.find(a => a.rule_code === 'task_overdue');
    assert.ok(overdueAlert, 'El responsable debe ver la alerta de tarea vencida');
    assert.equal(overdueAlert.severity, 'critical');
    assert.ok(overdueAlert.alert_key.includes(taskOverdue));

    const dueSoonAlert = workerAlerts.rows.find(a => a.rule_code === 'task_due_soon');
    assert.ok(dueSoonAlert, 'El responsable debe ver la alerta de tarea próxima a vencer');
    assert.equal(dueSoonAlert.severity, 'warning');
    assert.ok(dueSoonAlert.alert_key.includes(taskDueSoon));

    // La tarea lejana no debe figurar
    assert.equal(workerAlerts.rows.some(a => a.alert_key.includes(taskFuture)), false);

    // 2. UMBRAL DE PRESUPUESTO (budget_threshold)
    // Registrar costo que supera el 80% (8500 de 10000)
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");

    const mat = (await db.query<{ id: string }>(`
      insert into materials(organization_id, sku, name, unit_of_measure, standard_cost)
      values ($1, 'CEMENT-ALT', 'Cemento Especial', 'bolsa', 50) returning id
    `, [org])).rows[0].id;

    const wh = (await db.query<{ id: string }>(`
      insert into warehouses(organization_id, code, name) values ($1, 'ALM-ALT', 'Almacén Central') returning id
    `, [org])).rows[0].id;

    const moveId = (await db.query<{ id: string }>(`
      insert into stock_movements (organization_id, warehouse_id, material_id, project_id, movement_type_code, quantity, quantity_delta, balance_after, reason, reference_type, reference_id, recorded_by)
      values ($1, $2, $3, $4, 'transfer_in', 170, 170, 170, 'Ingreso para alerta', 'manual', gen_random_uuid(), $5) returning id
    `, [org, wh, mat, proj, pmUser])).rows[0].id;

    // Registrar costo de material para el proyecto de 8500 (85%)
    await db.query(`
      insert into project_material_costs (movement_id, organization_id, project_id, quantity, unit_cost, recorded_at)
      values ($1, $2, $3, 170, 50, now())
    `, [moveId, org, proj]);

    // Como Jefe de Proyecto (pmUser): debe ver la alerta de presupuesto
    await asUser(pmUser);
    const pmAlerts = await db.query<{ alert_key: string; rule_code: string; severity: string; message: string }>(
      "select alert_key, rule_code, severity, message from get_system_alerts($1)",
      [org]
    );
    const budgetAlert = pmAlerts.rows.find(a => a.rule_code === 'budget_threshold');
    assert.ok(budgetAlert, 'El jefe de proyecto debe ver la alerta de umbral de presupuesto');
    assert.equal(budgetAlert.severity, 'warning');
    assert.ok(budgetAlert.message.includes('85'));

    // Como workerUser: NO tiene permiso de presupuesto ni admin -> NO debe ver budget_threshold
    await asUser(workerUser);
    const workerAlertsAfterBudget = await db.query<{ rule_code: string }>(
      "select rule_code from get_system_alerts($1)",
      [org]
    );
    assert.equal(
      workerAlertsAfterBudget.rows.some(a => a.rule_code === 'budget_threshold'),
      false,
      'Un colaborador sin permiso de presupuesto no debe ver alertas de presupuesto'
    );

    // 3. SILENCIAMIENTO DE ALERTAS (SNOOZE)
    // pmUser silencia la alerta de presupuesto
    await asUser(pmUser);
    const alertToSnooze = budgetAlert.alert_key;

    const snoozeRes = await db.query<{ nexo_snooze_alert: boolean }>(
      "select nexo_snooze_alert($1, 24)",
      [alertToSnooze]
    );
    assert.equal(snoozeRes.rows[0].nexo_snooze_alert, true);

    // Consulta posterior de pmUser: la alerta silenciada ya NO debe aparecer
    const pmAlertsAfterSnooze = await db.query<{ alert_key: string }>(
      "select alert_key from get_system_alerts($1)",
      [org]
    );
    assert.equal(
      pmAlertsAfterSnooze.rows.some(a => a.alert_key === alertToSnooze),
      false,
      'La alerta silenciada no debe aparecer para el usuario que la silenció'
    );

    // Sin embargo, para adminUser (otro usuario con acceso) la alerta SÍ debe continuar visible (aislamiento por usuario)
    await asUser(adminUser);
    const adminAlerts = await db.query<{ alert_key: string }>(
      "select alert_key from get_system_alerts($1)",
      [org]
    );
    assert.equal(
      adminAlerts.rows.some(a => a.alert_key === alertToSnooze),
      true,
      'El silenciamiento es por usuario; otros usuarios autorizados siguen viendo la alerta'
    );

    // 4. DESACTIVACIÓN DE MATERIALES (materials_enabled = false)
    // Crear stock crítico de material
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claim.sub', '', false)");
    await db.query("update materials set minimum_stock = 50 where id = $1", [mat]);
    await db.query(`
      insert into material_stock (material_id, warehouse_id, on_hand, reserved, unit_cost)
      values ($1, $2, 10, 0, 50)
      on conflict (material_id, warehouse_id)
      do update set on_hand = 10, reserved = 0, unit_cost = 50
    `, [mat, wh]);

    // Como almacenero (whUser): con materials_enabled=true, ve stock_low
    await asUser(whUser);
    const whAlertsBefore = await db.query<{ rule_code: string }>(
      "select rule_code from get_system_alerts($1)",
      [org]
    );
    assert.ok(whAlertsBefore.rows.some(a => a.rule_code === 'stock_low'), 'El almacenero debe ver alerta de stock bajo');

    // Desactivar materials_enabled en la organización
    await db.exec('reset role');
    await db.query("update organizations set materials_enabled = false where id = $1", [org]);

    // Consultar de nuevo: la alerta de stock_low NO debe figurar
    await asUser(whUser);
    const whAlertsAfter = await db.query<{ rule_code: string }>(
      "select rule_code from get_system_alerts($1)",
      [org]
    );
    assert.equal(
      whAlertsAfter.rows.some(a => a.rule_code === 'stock_low'),
      false,
      'Al desactivar materiales, las alertas de stock no deben figurar'
    );

  } finally {
    await db.close();
  }
});

