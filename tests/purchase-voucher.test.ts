import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

test('purchase-voucher: comprobantes obligatorios, anti-duplicados, SoD y reversión', { timeout: 60000 }, async () => {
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
      grant usage on schema storage to authenticated; grant select,insert,update on storage.objects to authenticated;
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
      'supabase/migrations/20261011110000_material_investment_budget.sql',
      'supabase/migrations/20261012000000_material_flow_completion.sql',
      'supabase/migrations/20261104000000_audit_events.sql',
      'supabase/migrations/20261104010000_roles_plantillas_y_pendientes.sql',
      'supabase/migrations/20261104020000_task_progress_and_cronograma.sql',
      'supabase/migrations/20261104030000_alerts_system.sql',
      'supabase/migrations/20261104040000_material_purchases.sql',
    ]) {
      await db.exec(sql(file));
    }

    const adminUser = '11111111-1111-4111-8111-111111111111';
    const whUser = '22222222-2222-4222-8222-222222222222';
    const pmUser = '33333333-3333-4333-8333-333333333333';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@nexo.test'), ($2, 'wh@nexo.test'), ($3, 'pm@nexo.test')
    `, [adminUser, whUser, pmUser]);

    await db.query(`
      insert into public.profiles(id, display_name) values
      ($1, 'Admin Org'),
      ($2, 'Almacenero WH'),
      ($3, 'Jefe PM')
      on conflict (id) do update set display_name = excluded.display_name;
    `, [adminUser, whUser, pmUser]);

    // Crear Organización con roles estándar usando private.bootstrap_organization
    const orgId = (await db.query<{ id: string }>(
      "select private.bootstrap_organization('Constructora Lima SAC', 'const-lima', $1) as id",
      [adminUser]
    )).rows[0].id;

    // Asignar miembros: Almacenero, Jefe
    const membersRes = await db.query<{ id: string; user_id: string }>(`
      insert into public.organization_members(organization_id, user_id, status)
      values
        ($1, $2, 'active'),
        ($1, $3, 'active')
      returning id, user_id;
    `, [orgId, whUser, pmUser]);

    const whMember = membersRes.rows.find(m => m.user_id === whUser)!.id;
    const pmMember = membersRes.rows.find(m => m.user_id === pmUser)!.id;

    const rolesRes = await db.query<{ id: string; code: string }>(`
      select id, code from public.roles where organization_id = $1
    `, [orgId]);
    const whRoleId = rolesRes.rows.find(r => r.code === 'warehouse_manager')!.id;
    const pmRoleId = rolesRes.rows.find(r => r.code === 'project_manager')!.id;

    await db.query(`
      insert into public.member_role_assignments(organization_id, member_id, role_id, scope_type)
      values
        ($1, $2, $3, 'organization'),
        ($1, $4, $5, 'organization')
    `, [orgId, whMember, whRoleId, pmMember, pmRoleId]);

    // Crear Almacén Central
    const whCentralRes = await db.query<{ id: string }>(`
      insert into public.warehouses(organization_id, name, code, is_active)
      values ($1, 'Almacén Central', 'ALM-CEN', true)
      returning id;
    `, [orgId]);
    const warehouseId = whCentralRes.rows[0].id;

    // Crear Proyecto Edificio Miraflores con presupuesto S/ 50,000
    const projRes = await db.query<{ id: string }>(`
      insert into public.projects(organization_id, name, code, budget, status_code, created_by)
      values ($1, 'Edificio Miraflores', 'ED-MIRA', 50000, 'active', $2)
      returning id;
    `, [orgId, adminUser]);
    const projectId = projRes.rows[0].id;

    // Crear 2 Materiales
    const matRes = await db.query<{ id: string; sku: string }>(`
      insert into public.materials(organization_id, sku, name, unit_of_measure, minimum_stock)
      values
        ($1, 'MAT-CEM-01', 'Cemento Sol Tipo I 42.5kg', 'bolsa', 20),
        ($1, 'MAT-VAR-01', 'Fierro Corrugado 1/2 pulg', 'varilla', 50)
      returning id, sku;
    `, [orgId]);
    const cementoId = matRes.rows.find(m => m.sku === 'MAT-CEM-01')!.id;
    const fierroId = matRes.rows.find(m => m.sku === 'MAT-VAR-01')!.id;

    // ------------------------------------------------------------------------
    // Test 1: Fallo al validar RUC (debe tener exactamente 11 dígitos)
    // ------------------------------------------------------------------------
    await db.exec(`
      set role authenticated;
      select set_config('request.jwt.claim.sub', '${whUser}', false);
    `);

    await assert.rejects(
      async () => {
        await db.query(`
          select public.nexo_save_purchase(jsonb_build_object(
            'organization_id', $1::uuid,
            'warehouse_id', $2::uuid,
            'voucher_type', 'factura',
            'voucher_series', 'F001',
            'voucher_number', '00001234',
            'issue_date', current_date::text,
            'supplier_name', 'Distribuidora Aceros SAC',
            'supplier_tax_id', '12345678', -- Invalido: 8 digitos
            'subtotal', 1000,
            'tax_amount', 180,
            'total', 1180,
            'items', jsonb_build_array(
              jsonb_build_object('material_id', $3::uuid, 'quantity', 10, 'unit_cost', 100)
            )
          ))
        `, [orgId, warehouseId, cementoId]);
      },
      (err: Error) => err.message.includes('RUC') && err.message.includes('11 dígitos'),
      'Debe rechazar RUC que no tenga 11 dígitos'
    );

    // ------------------------------------------------------------------------
    // Test 2: Fallo al intentar enviar sin archivo de comprobante
    // ------------------------------------------------------------------------
    await assert.rejects(
      async () => {
        await db.query(`
          select public.nexo_save_purchase(jsonb_build_object(
            'organization_id', $1::uuid,
            'warehouse_id', $2::uuid,
            'voucher_type', 'factura',
            'voucher_series', 'F001',
            'voucher_number', '00001234',
            'issue_date', current_date::text,
            'supplier_name', 'Distribuidora Aceros SAC',
            'supplier_tax_id', '20123456789',
            'subtotal', 1000,
            'tax_amount', 180,
            'total', 1180,
            'submit', true, -- Enviar a verificación
            'voucher_file_path', '', -- Vacio!
            'voucher_file_sha256', '',
            'items', jsonb_build_array(
              jsonb_build_object('material_id', $3::uuid, 'quantity', 10, 'unit_cost', 100)
            )
          ))
        `, [orgId, warehouseId, cementoId]);
      },
      (err: Error) => err.message.includes('obligatorio adjuntar el archivo del comprobante'),
      'Debe exigir archivo de comprobante para enviar a verificación'
    );

    // ------------------------------------------------------------------------
    // Test 3: Registro exitoso en borrador (draft) y posterior envío
    // ------------------------------------------------------------------------
    const draftRes = await db.query<{ nexo_save_purchase: string }>(`
      select public.nexo_save_purchase(jsonb_build_object(
        'organization_id', $1::uuid,
        'warehouse_id', $2::uuid,
        'project_id', $3::uuid,
        'voucher_type', 'factura',
        'voucher_series', 'F001',
        'voucher_number', '00001234',
        'issue_date', current_date::text,
        'supplier_name', 'Distribuidora Aceros SAC',
        'supplier_tax_id', '20123456789',
        'subtotal', 1000,
        'tax_amount', 180,
        'total', 1180,
        'submit', false,
        'items', jsonb_build_array(
          jsonb_build_object('material_id', $4::uuid, 'quantity', 20, 'unit_cost', 50)
        )
      ))
    `, [orgId, warehouseId, projectId, cementoId]);
    const purchaseId = draftRes.rows[0].nexo_save_purchase;

    const checkDraft = await db.query<{ status: string; voucher_file_path: string | null }>(`
      select status, voucher_file_path from public.material_purchases where id = $1
    `, [purchaseId]);
    assert.equal(checkDraft.rows[0].status, 'draft', 'Debe crearse en borrador');

    // Intentar submit sin archivo adjunto debe fallar
    await assert.rejects(
      async () => {
        await db.query(`select public.nexo_submit_purchase($1)`, [purchaseId]);
      },
      (err: Error) => err.message.includes('sin el archivo del comprobante'),
      'Submit sin archivo debe ser rechazado'
    );

    // Adjuntar comprobante y enviar
    const voucherHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';
    await db.query(`
      select public.nexo_save_purchase(jsonb_build_object(
        'id', $1::uuid,
        'organization_id', $2::uuid,
        'warehouse_id', $3::uuid,
        'project_id', $4::uuid,
        'voucher_type', 'factura',
        'voucher_series', 'F001',
        'voucher_number', '00001234',
        'issue_date', current_date::text,
        'supplier_name', 'Distribuidora Aceros SAC',
        'supplier_tax_id', '20123456789',
        'subtotal', 1000,
        'tax_amount', 180,
        'total', 1180,
        'voucher_file_path', 'material-vouchers/F001-00001234.pdf',
        'voucher_file_sha256', $5::text,
        'submit', true,
        'items', jsonb_build_array(
          jsonb_build_object('material_id', $6::uuid, 'quantity', 20, 'unit_cost', 50)
        )
      ))
    `, [purchaseId, orgId, warehouseId, projectId, voucherHash, cementoId]);

    const checkSubmitted = await db.query<{ status: string; submitted_at: string | null }>(`
      select status, submitted_at from public.material_purchases where id = $1
    `, [purchaseId]);
    assert.equal(checkSubmitted.rows[0].status, 'pending_verification', 'Debe pasar a pending_verification');
    assert.ok(checkSubmitted.rows[0].submitted_at, 'submitted_at debe quedar registrado');

    // ------------------------------------------------------------------------
    // Test 4: Anti-duplicados por comprobante y por hash de archivo
    // ------------------------------------------------------------------------
    // Mismo comprobante con diferente archivo
    await assert.rejects(
      async () => {
        await db.query(`
          select public.nexo_save_purchase(jsonb_build_object(
            'organization_id', $1::uuid,
            'warehouse_id', $2::uuid,
            'voucher_type', 'factura',
            'voucher_series', 'F001',
            'voucher_number', '00001234', -- Mismo numero de comprobante!
            'issue_date', current_date::text,
            'supplier_name', 'Distribuidora Aceros SAC',
            'supplier_tax_id', '20123456789', -- Mismo RUC!
            'subtotal', 500,
            'tax_amount', 90,
            'total', 590,
            'voucher_file_path', 'material-vouchers/otro.pdf',
            'voucher_file_sha256', 'ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff',
            'submit', false,
            'items', jsonb_build_array(
              jsonb_build_object('material_id', $3::uuid, 'quantity', 5, 'unit_cost', 100)
            )
          ))
        `, [orgId, warehouseId, cementoId]);
      },
      (err: Error) => err.message.includes('uq_purchase_voucher') || err.message.includes('unique'),
      'Debe rechazar comprobante duplicado del mismo proveedor'
    );

    // Mismo hash de archivo con diferente serie
    await assert.rejects(
      async () => {
        await db.query(`
          select public.nexo_save_purchase(jsonb_build_object(
            'organization_id', $1::uuid,
            'warehouse_id', $2::uuid,
            'voucher_type', 'factura',
            'voucher_series', 'F002',
            'voucher_number', '00009999',
            'issue_date', current_date::text,
            'supplier_name', 'Distribuidora Aceros SAC',
            'supplier_tax_id', '20123456789',
            'subtotal', 500,
            'tax_amount', 90,
            'total', 590,
            'voucher_file_path', 'material-vouchers/clon.pdf',
            'voucher_file_sha256', $3::text, -- Mismo hash ya usado en la compra activa!
            'submit', false,
            'items', jsonb_build_array(
              jsonb_build_object('material_id', $4::uuid, 'quantity', 5, 'unit_cost', 100)
            )
          ))
        `, [orgId, warehouseId, voucherHash, cementoId]);
      },
      (err: Error) => err.message.includes('uq_purchase_file_hash') || err.message.includes('unique'),
      'Debe rechazar comprobante con hash de archivo ya reutilizado'
    );

    // ------------------------------------------------------------------------
    // Test 5: Separación de funciones (SoD) — El creador NO puede aprobarse
    // ------------------------------------------------------------------------
    // whUser creó la compra. Intentar aprobar como whUser debe ser rechazado.
    await assert.rejects(
      async () => {
        await db.query(`
          select public.nexo_verify_purchase($1, 'approve')
        `, [purchaseId]);
      },
      (err: Error) => err.message.includes('Separación de funciones') && err.message.includes('no puede verificarla ni aprobarla'),
      'SoD: El creador de la compra no puede aprobarla'
    );

    // ------------------------------------------------------------------------
    // Test 6: Solicitud de corrección y exigencia de motivo >= 10 caracteres
    // ------------------------------------------------------------------------
    // Cambiar a pmUser (Jefe de Proyecto con rol de aprobación)
    await db.exec(`
      set role authenticated;
      select set_config('request.jwt.claim.sub', '${pmUser}', false);
    `);

    // Corrección sin motivo suficiente (< 10 caracteres)
    await assert.rejects(
      async () => {
        await db.query(`
          select public.nexo_verify_purchase($1, 'request_correction', 'error')
        `, [purchaseId]);
      },
      (err: Error) => err.message.includes('10 caracteres'),
      'Debe exigir al menos 10 caracteres de motivo de corrección'
    );

    // Corrección válida
    const corrRes = await db.query<{ nexo_verify_purchase: { ok: boolean; status: string } }>(`
      select public.nexo_verify_purchase($1, 'request_correction', 'Falta adjuntar la guía de remisión del transporte')
    `, [purchaseId]);
    assert.equal(corrRes.rows[0].nexo_verify_purchase.status, 'correction_requested');

    // ------------------------------------------------------------------------
    // Test 7: El creador ve la corrección en get_my_pending_actions
    // ------------------------------------------------------------------------
    await db.exec(`
      set role authenticated;
      select set_config('request.jwt.claim.sub', '${whUser}', false);
    `);
    const pendingWh = await db.query<{ category: string; entity_type: string; entity_id: string }>(`
      select category, entity_type, entity_id from public.get_my_pending_actions()
    `);
    const correctionAction = pendingWh.rows.find(p => p.entity_id === purchaseId);
    assert.ok(correctionAction, 'El creador debe ver la corrección en sus pendientes');
    assert.equal(correctionAction.category, 'correction');

    // Reenviar a verificación tras corregir
    await db.query(`select public.nexo_submit_purchase($1)`, [purchaseId]);

    // ------------------------------------------------------------------------
    // Test 8: Aprobación por pmUser y efecto en inventario y costos de proyecto
    // ------------------------------------------------------------------------
    await db.exec(`
      set role authenticated;
      select set_config('request.jwt.claim.sub', '${pmUser}', false);
    `);

    // pmUser ve la compra por aprobar en pendientes
    const pendingPm = await db.query<{ category: string; entity_type: string; entity_id: string }>(`
      select category, entity_type, entity_id from public.get_my_pending_actions()
    `);
    const approveAction = pendingPm.rows.find(p => p.entity_id === purchaseId);
    assert.ok(approveAction, 'El verificador debe ver la compra en pendientes por aprobar');
    assert.equal(approveAction.category, 'approve');

    // Comprobar stock inicial de cemento: 0
    const stockPre = await db.query<{ on_hand: number }>(`
      select coalesce(on_hand, 0) as on_hand from public.material_stock
      where material_id = $1 and warehouse_id = $2
    `, [cementoId, warehouseId]);
    assert.equal(stockPre.rows.length === 0 ? 0 : Number(stockPre.rows[0].on_hand), 0);

    // Aprobar compra
    const approveRes = await db.query<{ nexo_verify_purchase: { ok: boolean; status: string } }>(`
      select public.nexo_verify_purchase($1, 'approve')
    `, [purchaseId]);
    assert.equal(approveRes.rows[0].nexo_verify_purchase.status, 'approved');

    // Comprobar stock post-aprobación: debe haber aumentado a 20 con unit_cost 50
    const stockPost = await db.query<{ on_hand: number; unit_cost: number }>(`
      select on_hand, unit_cost from public.material_stock
      where material_id = $1 and warehouse_id = $2
    `, [cementoId, warehouseId]);
    assert.equal(Number(stockPost.rows[0].on_hand), 20, 'Stock físico debe ser 20');
    assert.equal(Number(stockPost.rows[0].unit_cost), 50, 'Costo unitario en stock debe ser 50');

    // Comprobar movimiento registrado en kardex
    const movement = await db.query<{ movement_type_code: string; quantity: number }>(`
      select movement_type_code, quantity from public.stock_movements
      where reference_id = $1 and movement_type_code = 'purchase'
    `, [purchaseId]);
    assert.equal(movement.rows.length, 1, 'Debe haberse insertado 1 movimiento de compra');
    assert.equal(Number(movement.rows[0].quantity), 20);

    // Comprobar que el costo se vinculó al presupuesto del proyecto
    const projectCost = await db.query<{ amount: number }>(`
      select sum(amount) as amount from public.project_material_costs
      where project_id = $1
    `, [projectId]);
    assert.equal(Number(projectCost.rows[0].amount), 1000, 'Costo invertido del proyecto debe ser S/ 1,000 (20 x S/ 50)');

    // Doble aprobación debe ser rechazada
    await assert.rejects(
      async () => {
        await db.query(`select public.nexo_verify_purchase($1, 'approve')`, [purchaseId]);
      },
      (err: Error) => err.message.includes('no se encuentra pendiente'),
      'Doble aprobación concurrente debe ser rechazada'
    );

    // ------------------------------------------------------------------------
    // Test 9: Bloqueo de presupuesto (blocked_budget) cuando supera lo disponible
    // ------------------------------------------------------------------------
    // Presupuesto total: 50,000. Gastado: 1,000. Disponible: 49,000.
    // Registramos una compra de S/ 60,000
    await db.exec(`
      set role authenticated;
      select set_config('request.jwt.claim.sub', '${whUser}', false);
    `);

    const bigPurchaseRes = await db.query<{ nexo_save_purchase: string }>(`
      select public.nexo_save_purchase(jsonb_build_object(
        'organization_id', $1::uuid,
        'warehouse_id', $2::uuid,
        'project_id', $3::uuid,
        'voucher_type', 'factura',
        'voucher_series', 'F003',
        'voucher_number', '00000001',
        'issue_date', current_date::text,
        'supplier_name', 'Siderurgica del Peru SA',
        'supplier_tax_id', '20987654321',
        'subtotal', 50847.46,
        'tax_amount', 9152.54,
        'total', 60000.00,
        'voucher_file_path', 'material-vouchers/F003-00000001.pdf',
        'voucher_file_sha256', 'a1b2c3d4e5f60718293a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2b3c4d5e',
        'submit', true,
        'items', jsonb_build_array(
          jsonb_build_object('material_id', $4::uuid, 'quantity', 600, 'unit_cost', 100)
        )
      ))
    `, [orgId, warehouseId, projectId, fierroId]);
    const bigPurchaseId = bigPurchaseRes.rows[0].nexo_save_purchase;

    const checkBig = await db.query<{ status: string }>(`
      select status from public.material_purchases where id = $1
    `, [bigPurchaseId]);
    assert.equal(checkBig.rows[0].status, 'blocked_budget', 'Debe quedar en blocked_budget por exceder presupuesto');

    // ------------------------------------------------------------------------
    // Test 10: Anulación de compra con contra-movimiento de inventario y reversión
    // ------------------------------------------------------------------------
    await db.exec(`
      set role authenticated;
      select set_config('request.jwt.claim.sub', '${pmUser}', false);
    `);

    // Anular purchaseId (la primera compra de cemento aprobada de 20 bolsas)
    const cancelRes = await db.query<{ nexo_cancel_purchase: { ok: boolean; status: string } }>(`
      select public.nexo_cancel_purchase($1, 'Error en el lote despachado por el proveedor')
    `, [purchaseId]);
    assert.equal(cancelRes.rows[0].nexo_cancel_purchase.status, 'cancelled');

    // Stock de cemento debe haber retornado a 0
    const stockAfterCancel = await db.query<{ on_hand: number }>(`
      select on_hand from public.material_stock
      where material_id = $1 and warehouse_id = $2
    `, [cementoId, warehouseId]);
    assert.equal(Number(stockAfterCancel.rows[0].on_hand), 0, 'Stock físico debe revertirse a 0');

    // Kardex debe tener movimiento de reversión
    const reversal = await db.query<{ movement_type_code: string; quantity: number }>(`
      select movement_type_code, quantity from public.stock_movements
      where reference_id = $1 and movement_type_code = 'purchase_reversal'
    `, [purchaseId]);
    assert.equal(reversal.rows.length, 1, 'Debe existir 1 movimiento de purchase_reversal');
    assert.equal(Number(reversal.rows[0].quantity), 20);

    // Gasto neto del proyecto debe haber regresado a 0
    const projectCostAfterCancel = await db.query<{ net_amount: number }>(`
      select coalesce(sum(amount), 0) as net_amount from public.project_material_costs
      where project_id = $1
    `, [projectId]);
    assert.equal(Number(projectCostAfterCancel.rows[0].net_amount), 0, 'Gasto neto invertido debe revertirse a 0');

    // Auditoría registrada (consultada sin RLS para ver el ciclo de vida completo de múltiples usuarios)
    await db.exec('reset role');
    const auditRes = await db.query<{ action: string }>(`
      select action from public.audit_events
      where entity_type = 'material_purchase' and entity_id = $1
      order by created_at asc
    `, [purchaseId]);
    const actions = auditRes.rows.map(r => r.action);
    assert.ok(actions.includes('create') || actions.includes('submit'));
    assert.ok(actions.includes('approve'));
    assert.ok(actions.includes('cancel'));

  } finally {
    await db.close();
  }
});

