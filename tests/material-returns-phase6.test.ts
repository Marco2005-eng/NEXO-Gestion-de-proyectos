import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

type JsonObject = Record<string, unknown>;

test('fase 6: devoluciones, consumo, conciliación y cierre de solicitudes', { timeout: 120000 }, async () => {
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
      'supabase/migrations/20261104060000_returns_usage_reconciliation.sql'
    ]) {
      await db.exec(sql(file));
    }

    const admin = '11111111-1111-4111-8111-111111111111';
    const supervisor = '22222222-2222-4222-8222-222222222222';
    const requester = '33333333-3333-4333-8333-333333333333';
    const warehouseKeeper = '44444444-4444-4444-8444-444444444444';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@example.test'),
      ($2, 'supervisor@example.test'),
      ($3, 'requester@example.test'),
      ($4, 'warehouse@example.test')
    `, [admin, supervisor, requester, warehouseKeeper]);

    await db.query("select private.bootstrap_organization('Empresa Fase 6', 'fase6', $1)", [admin]);
    const org = (await db.query<{ id: string }>("select id from organizations where slug='fase6'")).rows[0].id;
    const project = (await db.query<{ id: string }>("insert into projects(organization_id, code, name, budget) values($1, 'P6', 'Proyecto 6', 50000) returning id", [org])).rows[0].id;

    for (const [userId, roleCode] of [
      [supervisor, 'project_manager'],
      [requester, 'member'],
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
    const supervisorMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [supervisor])).rows[0].id;
    const requesterMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [requester])).rows[0].id;
    const warehouseMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [warehouseKeeper])).rows[0].id;

    await db.query('insert into project_members(project_id, member_id, is_project_manager) values($1, $2, true)', [project, adminMember]);

    const actor = async (user: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
      await db.exec('set role authenticated');
    };

    const command = async (name: string, payload: JsonObject) =>
      (await db.query<{ id: string }>('select nexo_material_command($1, $2::jsonb) id', [name, JSON.stringify(payload)])).rows[0].id;

    const flow = async (name: string, payload: JsonObject) =>
      (await db.query<{ value: JsonObject }>('select nexo_material_flow($1, $2::jsonb) value', [name, JSON.stringify(payload)])).rows[0].value;

    const scalar = async <T>(query: string, params: unknown[] = []) =>
      Object.values((await db.query<Record<string, T>>(query, params)).rows[0])[0];

    // Cargar inventario inicial
    await actor(admin);
    await db.query('select nexo_import_materials($1::jsonb)', [JSON.stringify({
      project_id: project, mode: 'initial', file_digest: 'f'.repeat(64), file_name: 'fase6.xlsx',
      rows: [
        { sku: 'CAB6', name: 'Cable Eléctrico 6', unit: 'metro', kind: 'consumable', quantity: 20, price: 10, minimum: 0 },
        { sku: 'TAL6', name: 'Taladro Percutor 6', unit: 'unidad', kind: 'returnable', quantity: 5, price: 150, minimum: 0 }
      ]
    })]);

    const cabId = (await db.query<{ id: string }>("select id from materials where sku='CAB6'")).rows[0].id;
    const talId = (await db.query<{ id: string }>("select id from materials where sku='TAL6'")).rows[0].id;
    const warehouseId = (await db.query<{ id: string }>('select id from warehouses where project_id=$1', [project])).rows[0].id;

    // Crear tarea asignada
    await db.exec('reset role');
    const taskId = (await db.query<{ id: string }>(`
      insert into tasks(project_id, title, status_code, responsible_id, created_by, start_date, due_date)
      values($1, 'Instalación Fase 6', 'pending', $2, $3, current_date, current_date + 7)
      returning id
    `, [project, requesterMember, admin])).rows[0].id;
    await db.query("insert into task_assignees(task_id, member_id, assignment_type) values($1, $2, 'responsible')", [taskId, requesterMember]);

    // -------------------------------------------------------------------------
    // 1. Solicitud, entrega y recepción de 10 cables y 2 taladros
    // -------------------------------------------------------------------------
    await actor(requester);
    const reqId = await command('request.create', {
      project_id: project,
      task_id: taskId,
      justification: 'Materiales para cableado y perforaciones en muro principal',
      items: [
        { material_id: cabId, warehouse_id: warehouseId, quantity: 10 },
        { material_id: talId, warehouse_id: warehouseId, quantity: 2 }
      ]
    });
    await command('request.submit', { id: reqId });

    // Aprobación por supervisor
    await actor(supervisor);
    await command('request.decide', { id: reqId, decision: 'approved' });

    // Reserva por almacenero
    await actor(warehouseKeeper);
    await command('request.reserve', { id: reqId });

    // Entrega por almacenero
    const cabItem = (await db.query<{ id: string }>('select id from material_request_items where request_id=$1 and material_id=$2', [reqId, cabId])).rows[0].id;
    const talItem = (await db.query<{ id: string }>('select id from material_request_items where request_id=$1 and material_id=$2', [reqId, talId])).rows[0].id;

    const returnDueDate = await scalar<string>("select (current_date + 7)::text");
    const deliveryRes = await flow('deliver', {
      request_id: reqId,
      items: [
        { request_item_id: cabItem, quantity: 10 },
        { request_item_id: talItem, quantity: 2, returnable_due_date: returnDueDate }
      ]
    });
    assert.match(String(deliveryRes.voucher_number), /^VS-2026-\d{6}$/);

    // Un código vencido se recupera sin repetir la salida ni modificar el stock.
    await db.exec('reset role');
    await db.query("update material_deliveries set code_expires_at=now()-interval '1 minute', confirmation_code_hash=encode(extensions.digest('000000','sha256'),'hex') where id=$1", [deliveryRes.delivery_id]);
    await actor(requester);
    await assert.rejects(flow('receive', { request_id: reqId, delivery_id: deliveryRes.delivery_id, code: '000000' }), /caducado/);
    await assert.rejects(flow('regenerate_code', { request_id: reqId, delivery_id: deliveryRes.delivery_id }), /Solo el almacenero o administrador/);
    await actor(warehouseKeeper);
    const stockBeforeRenewal = await scalar<number>('select on_hand from material_stock where material_id=$1 and warehouse_id=$2', [talId, warehouseId]);
    const renewed = await flow('regenerate_code', { request_id: reqId, delivery_id: deliveryRes.delivery_id });
    assert.match(String(renewed.code), /^[0-9]{6}$/);
    assert.ok(Date.parse(String(renewed.expires_at)) > Date.now());
    assert.equal(await scalar<number>('select code_attempts from material_deliveries where id=$1', [deliveryRes.delivery_id]), 0);
    assert.equal(await scalar<number>('select count(*)::int from material_deliveries where request_id=$1', [reqId]), 1);
    assert.equal(await scalar<number>('select on_hand from material_stock where material_id=$1 and warehouse_id=$2', [talId, warehouseId]), stockBeforeRenewal);
    await actor(requester);
    await assert.rejects(flow('receive', { request_id: reqId, delivery_id: deliveryRes.delivery_id, code: '000000' }), /incorrecto/);
    await flow('receive', { request_id: reqId, delivery_id: deliveryRes.delivery_id, code: renewed.code });
    assert.equal(await scalar<string>('select status_code from material_requests where id=$1', [reqId]), 'received');

    // -------------------------------------------------------------------------
    // 2. Límites y Verificación de Consumo
    // -------------------------------------------------------------------------
    // 2.1 No se puede consumir más de lo entregado (11 > 10)
    await actor(requester);
    await assert.rejects(
      flow('usage', {
        request_id: reqId,
        summary: 'Exceso de consumo',
        items: [{ request_item_id: cabItem, quantity_used: 11, quantity_remaining: 0 }]
      }),
      /El consumo supera lo entregado menos devuelto/
    );

    // 2.2 Registro de consumo válido (6 cables usados, 4 sobrantes)
    const usageRes = await flow('usage', {
      request_id: reqId,
      summary: 'Uso de 6 metros de cable en acometida principal',
      items: [{ request_item_id: cabItem, quantity_used: 6, quantity_remaining: 4 }]
    });
    const usageReportId = String(usageRes.id);
    assert.equal(await scalar<string>('select status from material_usage_reports where id=$1', [usageReportId]), 'pending_verification');

    // 2.3 SoD: El solicitante NO puede verificar su propio informe de consumo
    await assert.rejects(
      flow('usage_verify', {
        usage_report_id: usageReportId,
        decision: 'verified'
      }),
      /El verificador debe ser distinto de quien reportó el consumo \(SoD\)/
    );

    // 2.4 Rechazo exige motivo >= 10 caracteres
    await actor(supervisor);
    await assert.rejects(
      flow('usage_verify', {
        usage_report_id: usageReportId,
        decision: 'rejected',
        reason: 'Corto'
      }),
      /El motivo de rechazo debe tener al menos 10 caracteres/
    );

    // 2.5 Aprobación/verificación por supervisor
    const verifyUsageRes = await flow('usage_verify', {
      usage_report_id: usageReportId,
      decision: 'verified'
    });
    assert.equal(verifyUsageRes.status, 'verified');

    // -------------------------------------------------------------------------
    // 3. Límites, Vales (VD-YYYY-NNNNNN) y Verificación de Devoluciones
    // -------------------------------------------------------------------------
    // 3.1 Límite: No se puede devolver más de lo entregado (3 > 2 taladros)
    await actor(requester);
    await assert.rejects(
      flow('return_register', {
        request_id: reqId,
        notes: 'Devolución excesiva',
        items: [{ request_item_id: talItem, quantity: 3, condition: 'good' }]
      }),
      /supera lo pendiente de devolución/
    );

    // 3.2 Registro de devolución por el solicitante (2 taladros)
    const returnReg = await flow('return_register', {
      request_id: reqId,
      notes: 'Devolución de taladros al culminar la tarea',
      items: [{ request_item_id: talItem, quantity: 2, condition: 'good' }]
    });
    assert.match(String(returnReg.voucher_number), /^VD-2026-\d{6}$/);
    assert.equal(returnReg.status, 'registered');
    const returnId = String(returnReg.id);

    // 3.3 Regla: El stock en almacén NO se mueve antes de la verificación física
    // Originalmente 5, entregados 2 -> en almacén quedan 3.
    const stockBefore = await scalar<string>('select on_hand::text from material_stock where material_id=$1 and warehouse_id=$2', [talId, warehouseId]);
    assert.equal(Number(stockBefore), 3);

    // 3.4 SoD: El solicitante NO puede verificar su propia devolución
    await assert.rejects(
      flow('return_verify', {
        return_id: returnId,
        decision: 'verified'
      }),
      /El verificador debe ser distinto de quien registró la devolución \(SoD\)/
    );

    // 3.5 Verificación por almacén: 1 en buen estado y 1 dañado
    // Material dañado NO ingresa al stock disponible
    await actor(warehouseKeeper);
    const verifyReturnRes = await flow('return_verify', {
      return_id: returnId,
      decision: 'verified',
      items: [
        {
          request_item_id: talItem,
          qty_received_good: 1,
          qty_received_damaged: 1,
          qty_missing: 0,
          condition_notes: 'Uno operativo; el segundo con mandril roto que pasa a baja/reparación'
        }
      ]
    });
    assert.equal(verifyReturnRes.status, 'verified');

    // 3.6 Verificar existencias: de 3 sube a 4 (solo el taladro en buen estado; el dañado NO suma a on_hand)
    const stockAfter = await scalar<string>('select on_hand::text from material_stock where material_id=$1 and warehouse_id=$2', [talId, warehouseId]);
    assert.equal(Number(stockAfter), 4);

    // -------------------------------------------------------------------------
    // 4. Conciliación y Cierre de Solicitud
    // -------------------------------------------------------------------------
    // En este punto:
    // Cable: 10 entregados, 6 consumidos (verificados) -> quedan 4 metros sin conciliar.
    // Taladros: 2 entregados, 1 devuelto bueno + 1 devuelto dañado = 2 conciliados.
    // 4.1 Cierre rechazado si hay diferencia (diferencia = 4 cables pendientes de justificar)
    await actor(supervisor);
    await assert.rejects(
      flow('close', { request_id: reqId }),
      /La solicitud tiene diferencias pendientes de justificar \(4 unidades\)/
    );

    // 4.2 Cierre por administrador exige justificación >= 10 caracteres
    await actor(admin);
    await assert.rejects(
      flow('close', { request_id: reqId, justification: 'Cerrar' }),
      /Para cerrar una solicitud con diferencias se requiere una justificación escrita de al menos 10 caracteres/
    );

    // 4.3 Cierre exitoso por administrador con justificación formal
    const closeRes = await flow('close', {
      request_id: reqId,
      justification: 'Merma de 4 metros aprobada por corte y empalmes técnicos en ductos'
    });
    assert.equal(closeRes.status, 'closed');
    assert.equal(await scalar<string>('select status_code from material_requests where id=$1', [reqId]), 'closed');

    // 4.4 Verificar auditoría inmutable
    const auditCount = await scalar<number>(`
      select count(*)::int from audit_events
      where entity_type = 'material_request' and entity_id = $1 and action = 'close_with_discrepancy'
    `, [reqId]);
    assert.equal(auditCount, 1);
  } finally {
    await db.close();
  }
});

