import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

type JsonObject = Record<string, unknown>;

test('fase 8: presupuesto, historial append-only, ampliaciones y reactivación de compras bloqueadas', { timeout: 120000 }, async () => {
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
      'supabase/migrations/20261104080000_project_budget_enhancements.sql'
    ]) {
      await db.exec(sql(file));
    }

    const admin = '11111111-1111-4111-8111-111111111111';
    const manager = '22222222-2222-4222-8222-222222222222';
    const warehouseKeeper = '33333333-3333-4333-8333-333333333333';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@example.test'),
      ($2, 'manager@example.test'),
      ($3, 'warehouse@example.test')
    `, [admin, manager, warehouseKeeper]);

    await db.query("select private.bootstrap_organization('Empresa Presupuesto', 'fase8-org', $1)", [admin]);
    const org = (await db.query<{ id: string }>("select id from organizations where slug='fase8-org'")).rows[0].id;

    // Crear proyecto con presupuesto inicial de S/ 10,000
    const project = (await db.query<{ id: string }>(
      "insert into projects(organization_id, code, name, budget) values($1, 'P8', 'Proyecto Hospital', 10000) returning id",
      [org]
    )).rows[0].id;

    for (const [userId, roleCode] of [
      [manager, 'project_manager'],
      [warehouseKeeper, 'warehouse_manager']
    ]) {
      await db.query("insert into organization_members(organization_id, user_id, status) values($1, $2, 'active')", [org, userId]);
      const memberId = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [userId])).rows[0].id;
      await db.query('insert into project_members(project_id, member_id) values($1, $2)', [project, memberId]);
      await db.query(`
        insert into member_role_assignments(organization_id, member_id, role_id, scope_type, project_id)
        select $1, $2, id, 'project', $3 from roles where organization_id=$1 and code=$4
      `, [org, memberId, project, roleCode]);
    }

    const adminMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [admin])).rows[0].id;
    await db.query('insert into project_members(project_id, member_id, is_project_manager) values($1, $2, true)', [project, adminMember]);

    const warehouse = (await db.query<{ id: string }>(
      "insert into warehouses(organization_id, code, name, project_id) values($1, 'WH-HOSP', 'Almacén de Obra', $2) returning id",
      [org, project]
    )).rows[0].id;

    const actor = async (user: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
      await db.exec('set role authenticated');
    };

    const budgetCommand = async (command: string, payload: JsonObject) =>
      (await db.query<{ id: string }>('select nexo_budget_command($1, $2::jsonb) id', [command, JSON.stringify(payload)])).rows[0].id;

    const projectBalance = async (pId: string) =>
      (await db.query<{ value: JsonObject }>('select nexo_project_balance($1) value', [pId])).rows[0].value;

    // -------------------------------------------------------------------------
    // CASO 1: budget.set exige motivo >= 10 caracteres y registra historial
    // -------------------------------------------------------------------------
    await actor(admin);
    await assert.rejects(
      async () => {
        await budgetCommand('budget.set', {
          project_id: project,
          amount: 15000,
          reason: 'corto' // menos de 10 caracteres
        });
      },
      /Indica el motivo del cambio de presupuesto \(mínimo 10 caracteres\)/
    );

    // Ajuste válido de presupuesto directo por administración: pasa de 10,000 a 15,000
    await budgetCommand('budget.set', {
      project_id: project,
      amount: 15000,
      reason: 'Ajuste inicial aprobado en directorio general'
    });

    const historyAfterSet = await db.query<{ previous_amount: number; new_amount: number; delta_amount: number; reason: string }>(
      'select previous_amount, new_amount, delta_amount, reason from project_budget_history where project_id=$1 order by created_at desc limit 1',
      [project]
    );
    assert.equal(Number(historyAfterSet.rows[0].previous_amount), 10000);
    assert.equal(Number(historyAfterSet.rows[0].new_amount), 15000);
    assert.equal(Number(historyAfterSet.rows[0].delta_amount), 5000);
    assert.match(historyAfterSet.rows[0].reason, /Ajuste inicial aprobado/);

    // -------------------------------------------------------------------------
    // CASO 2: Solicitud de ampliación exige documento de respaldo obligatorio
    // -------------------------------------------------------------------------
    await actor(manager);
    await assert.rejects(
      async () => {
        await budgetCommand('budget.request', {
          project_id: project,
          amount: 8000,
          reason: 'Ampliación para adquisición de generador de emergencia',
          // Sin support_document_path
        });
      },
      /El documento de respaldo \(cotización o informe técnico\) es obligatorio para solicitar una ampliación/
    );

    // Con documento de respaldo obligatorio y motivo válido
    const budgetReqId = await budgetCommand('budget.request', {
      project_id: project,
      amount: 8000,
      reason: 'Ampliación para adquisición de generador de emergencia según estudio de carga',
      support_document_path: 'presupuestos/cotizacion_generador_cat.pdf',
      support_document_sha256: 'sha256-cotizacion-cat-123'
    });
    assert.ok(typeof budgetReqId === 'string');

    // -------------------------------------------------------------------------
    // CASO 3: Separación de funciones (SoD) en aprobación de ampliaciones
    // Otorgamos permiso project.manage_budget a manager para verificar que,
    // aún teniendo el permiso, la regla SoD le impide auto-aprobar su solicitud.
    // -------------------------------------------------------------------------
    await db.exec('reset role');
    await db.query(`
      insert into role_permissions(role_id, permission_id)
      select r.id, p.id from roles r cross join permissions p
      where r.organization_id=$1 and r.code='project_manager' and p.code='project.manage_budget'
      on conflict do nothing
    `, [org]);
    await actor(manager);

    await assert.rejects(
      async () => {
        await budgetCommand('budget.decide', {
          project_id: project,
          id: budgetReqId,
          decision: 'approved'
        });
      },
      /El aprobador debe ser distinto del solicitante \(SoD\)/
    );

    // -------------------------------------------------------------------------
    // CASO 4: Rechazo con justificación obligatoria (>= 10 caracteres)
    // -------------------------------------------------------------------------
    await actor(admin);
    await assert.rejects(
      async () => {
        await budgetCommand('budget.decide', {
          project_id: project,
          id: budgetReqId,
          decision: 'rejected',
          note: 'corto' // 5 caracteres (< 10)
        });
      },
      /Indica el motivo del rechazo \(mínimo 10 caracteres\)/
    );

    // -------------------------------------------------------------------------
    // CASO 5: Compra que excede presupuesto disponible entra a 'blocked_budget'
    // Y vinculación con solicitud de ampliación
    // -------------------------------------------------------------------------
    // Material
    const matCable = (await db.query<{ id: string }>(
      "insert into materials(organization_id, sku, name, unit_of_measure, standard_cost) values($1, 'CAB-HOSP', 'Cable THW 10AWG', 'rollo', 200.00) returning id",
      [org]
    )).rows[0].id;

    // Almacenero intenta registrar una compra por S/ 20,000 (el presupuesto es 15,000, por lo que excede)
    await actor(warehouseKeeper);
    const blockedPurchaseRes = await db.query<{ id: string; status: string }>(`
      select nexo_save_purchase($1::jsonb) as id
    `, [JSON.stringify({
      organization_id: org,
      project_id: project,
      warehouse_id: warehouse,
      supplier_tax_id: '20123456789',
      supplier_name: 'Distribuidora Eléctrica S.A.C.',
      voucher_type: 'factura',
      voucher_series: 'F001',
      voucher_number: '00009999',
      issue_date: '2026-11-01',
      subtotal: 16949.15,
      tax_amount: 3050.85,
      total: 20000.00,
      voucher_file_path: 'facturas/F001-9999.pdf',
      voucher_file_sha256: 'hash-f001-9999',
      items: [{ material_id: matCable, quantity: 100, unit_cost: 200.00 }]
    })]);

    const purchaseId = blockedPurchaseRes.rows[0].id;
    // Enviar compra a verificación: debe quedar en 'blocked_budget'
    const submitRes = (await db.query<{ value: JsonObject }>('select nexo_submit_purchase($1) value', [purchaseId])).rows[0].value;
    assert.equal(submitRes.status, 'blocked_budget');

    // -------------------------------------------------------------------------
    // CASO 6: Solicitud de ampliación vinculada a la compra bloqueada
    // -------------------------------------------------------------------------
    await actor(manager);
    const linkedReqId = await budgetCommand('budget.request', {
      project_id: project,
      amount: 10000,
      reason: 'Ampliación presupuestal para cubrir lote urgente de cables hospitalarios',
      support_document_path: 'sustentos/cotizacion_cables_hospital.pdf',
      purchase_id: purchaseId
    });

    // -------------------------------------------------------------------------
    // CASO 7: Aprobación de ampliación reactiva la compra bloqueada
    // -------------------------------------------------------------------------
    await actor(admin);
    await budgetCommand('budget.decide', {
      project_id: project,
      id: linkedReqId,
      decision: 'approved',
      note: 'Aprobado conforme con visto bueno del comitente'
    });

    // 1. El presupuesto del proyecto aumentó de 15,000 a 25,000
    const projAfterApprove = await db.query<{ budget: number }>('select budget from projects where id=$1', [project]);
    assert.equal(Number(projAfterApprove.rows[0].budget), 25000);

    // 2. Historial append-only contiene el registro de la ampliación
    const historyEntry = await db.query<{ previous_amount: number; new_amount: number; delta_amount: number; budget_request_id: string }>(
      'select previous_amount, new_amount, delta_amount, budget_request_id from project_budget_history where budget_request_id=$1',
      [linkedReqId]
    );
    assert.equal(Number(historyEntry.rows[0].previous_amount), 15000);
    assert.equal(Number(historyEntry.rows[0].new_amount), 25000);
    assert.equal(Number(historyEntry.rows[0].delta_amount), 10000);
    assert.equal(historyEntry.rows[0].budget_request_id, linkedReqId);

    // 3. ¡LA COMPRA BLOQUEADA SE REACTIVÓ A 'pending_verification'!
    const purchaseAfterUnblock = await db.query<{ status: string }>('select status from material_purchases where id=$1', [purchaseId]);
    assert.equal(purchaseAfterUnblock.rows[0].status, 'pending_verification');

    // -------------------------------------------------------------------------
    // CASO 8: Verificación de compra reactivada -> Imputa a Ejecutado (spent)
    // -------------------------------------------------------------------------
    // Ahora el verificador (manager) puede aprobar la compra
    await actor(manager);
    const verifyPurchaseRes = (await db.query<{ value: JsonObject }>('select nexo_verify_purchase($1, $2, $3) value', [purchaseId, 'approve', null])).rows[0].value;
    assert.equal(verifyPurchaseRes.status, 'approved');

    // -------------------------------------------------------------------------
    // CASO 9: Métricas de balance y entrega que NO duplica el ejecutado
    // -------------------------------------------------------------------------
    // Inicializar balance de prueba:
    // Presupuesto autorizado: 25,000
    // Ejecutado (compras aprobadas): 20,000
    // Disponible: 25,000 - 20,000 = 5,000
    const bal1 = await projectBalance(project);
    assert.equal(Number(bal1.budget), 25000);
    assert.equal(Number(bal1.spent), 20000);
    assert.equal(Number(bal1.remaining), 5000);

    // Ahora simular una entrega a obra desde almacén
    // Las entregas de materiales ya adquiridos NO deben duplicar el ejecutado
    await db.exec('reset role');
    const task = (await db.query<{ id: string }>(
      "insert into tasks(project_id, title, status_code, priority_code, created_by) values($1, 'Instalación de cables', 'pending', 'high', $2) returning id",
      [project, admin]
    )).rows[0].id;

    // Crear solicitud aprobada y entregada
    const reqMat = (await db.query<{ id: string }>(
      "insert into material_requests(organization_id, project_id, task_id, request_number, justification, status_code, requested_by_member_id, created_by) values($1, $2, $3, 'SOL-2026-000001', 'Instalación programada de cables', 'received', $4, $5) returning id",
      [org, project, task, adminMember, admin]
    )).rows[0].id;

    await db.query(`
      insert into material_request_items(request_id, material_id, preferred_warehouse_id, quantity_requested, quantity_approved, quantity_delivered, unit_cost)
      values ($1, $2, $3, 30, 30, 30, 200.00)
    `, [reqMat, matCable, warehouse]);

    await actor(manager);

    // Consultar el balance del proyecto:
    // El ejecutado (spent) DEBE SEGUIR SIENDO 20,000 (no 20,000 + 6,000 = 26,000)
    // Entregado a obra (delivered_to_site) = 6,000 (30 x 200.00)
    const bal2 = await projectBalance(project);
    assert.equal(Number(bal2.spent), 20000, 'El ejecutado no debe duplicarse al entregar materiales a tareas');
    assert.equal(Number(bal2.delivered_to_site), 6000, 'Entregado a obra debe reflejar el valor entregado');
    assert.equal(Number(bal2.remaining), 5000, 'El saldo disponible no debe verse afectado por entregas a tareas');

    // El historial retornado contiene las 2 modificaciones de presupuesto
    const historyList = bal2.history as Array<JsonObject>;
    assert.equal(historyList.length, 2);

  } finally {
    await db.close();
  }
});

