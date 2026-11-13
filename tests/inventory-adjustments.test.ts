import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

type JsonObject = Record<string, unknown>;

test('fase 7: ajustes de inventario y traslados entre almacenes', { timeout: 120000 }, async () => {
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
      'supabase/migrations/20261104070000_inventory_adjustments_transfers.sql'
    ]) {
      await db.exec(sql(file));
    }

    const admin = '11111111-1111-4111-8111-111111111111';
    const supervisor = '22222222-2222-4222-8222-222222222222';
    const keeperOrigin = '33333333-3333-4333-8333-333333333333';
    const keeperTarget = '44444444-4444-4444-8444-444444444444';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@example.test'),
      ($2, 'supervisor@example.test'),
      ($3, 'origin-wh@example.test'),
      ($4, 'target-wh@example.test')
    `, [admin, supervisor, keeperOrigin, keeperTarget]);

    await db.query("select private.bootstrap_organization('Empresa Fase 7', 'fase7', $1)", [admin]);
    const org = (await db.query<{ id: string }>("select id from organizations where slug='fase7'")).rows[0].id;
    const project = (await db.query<{ id: string }>("insert into projects(organization_id, code, name, budget) values($1, 'P7', 'Proyecto 7', 100000) returning id", [org])).rows[0].id;

    for (const [userId, roleCode] of [
      [supervisor, 'project_manager'],
      [keeperOrigin, 'warehouse_manager'],
      [keeperTarget, 'warehouse_manager']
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
    const originMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [keeperOrigin])).rows[0].id;
    const targetMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [keeperTarget])).rows[0].id;

    await db.query('insert into project_members(project_id, member_id, is_project_manager) values($1, $2, true)', [project, adminMember]);

    // Crear dos almacenes: Central (origen) y Obra (destino)
    const whOrigin = (await db.query<{ id: string }>(
      "insert into warehouses(organization_id, code, name, project_id) values($1, 'WH-ORIGIN', 'Almacén Central', $2) returning id",
      [org, project]
    )).rows[0].id;

    const whTarget = (await db.query<{ id: string }>(
      "insert into warehouses(organization_id, code, name, project_id) values($1, 'WH-TARGET', 'Almacén de Obra', $2) returning id",
      [org, project]
    )).rows[0].id;

    // Crear material de prueba
    const material = (await db.query<{ id: string }>(
      "insert into materials(organization_id, sku, name, unit_of_measure, standard_cost) values($1, 'CEM-01', 'Cemento Tipo I', 'bolsa', 32.50) returning id",
      [org]
    )).rows[0].id;

    // Establecer costo unitario inicial en material_stock
    await db.query(`
      insert into material_stock(material_id, warehouse_id, on_hand, reserved, unit_cost)
      values ($1, $2, 0, 0, 32.50)
      on conflict (material_id, warehouse_id) do update set unit_cost = 32.50
    `, [material, whOrigin]);

    // Inicializar stock en almacén de origen: 50 bolsas
    await db.query(`
      insert into stock_movements(
        organization_id, material_id, warehouse_id, movement_type_code,
        quantity, quantity_delta, balance_after, reference_type, reference_id, recorded_by, reason, project_id
      ) values (
        $1, $2, $3, 'initial', 50, 50, 50, 'manual_init', $1, $4, 'Saldo inicial para pruebas', $5
      )
    `, [org, material, whOrigin, admin, project]);

    const actor = async (user: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
      await db.exec('set role authenticated');
    };

    const createAdj = async (payload: JsonObject) =>
      (await db.query<{ value: JsonObject }>('select nexo_create_adjustment($1::jsonb) value', [JSON.stringify(payload)])).rows[0].value;

    const decideAdj = async (id: string, decision: string, reason?: string) =>
      (await db.query<{ value: JsonObject }>('select nexo_decide_adjustment($1, $2, $3) value', [id, decision, reason ?? null])).rows[0].value;

    const transferFlow = async (cmd: string, payload: JsonObject) =>
      (await db.query<{ value: JsonObject }>('select nexo_transfer_flow($1, $2::jsonb) value', [cmd, JSON.stringify(payload)])).rows[0].value;

    // -------------------------------------------------------------------------
    // CASO 1: Regla de evidencia obligatoria en daño/pérdida/vencimiento
    // -------------------------------------------------------------------------
    await actor(keeperOrigin);
    await assert.rejects(
      async () => {
        await createAdj({
          organization_id: org,
          warehouse_id: whOrigin,
          reason: 'damage',
          // Sin evidence_file_path
          items: [{ material_id: material, qty_delta: -5 }]
        });
      },
      /Para mermas, pérdidas o vencimientos es obligatorio adjuntar un archivo de evidencia/
    );

    // Con evidencia obligatoria adjunta, se crea exitosamente con prefijo AJ-YYYY-NNNNNN
    const adjCreated = await createAdj({
      organization_id: org,
      warehouse_id: whOrigin,
      reason: 'damage',
      evidence_file_path: 'ajustes/foto_bolsas_rotas.jpg',
      evidence_file_sha256: 'abc123sha256',
      notes: 'Bolsas rotas por humedad en transporte local',
      items: [{ material_id: material, qty_delta: -5, notes: '5 bolsas rotas inutilizables' }]
    });

    assert.ok(typeof adjCreated.id === 'string');
    assert.match(adjCreated.adjustment_number as string, /^AJ-\d{4}-\d{6}$/);
    assert.equal(adjCreated.status, 'pending');

    // -------------------------------------------------------------------------
    // CASO 2: Integridad de inventario - el stock nunca puede ser negativo
    // -------------------------------------------------------------------------
    await assert.rejects(
      async () => {
        await createAdj({
          organization_id: org,
          warehouse_id: whOrigin,
          reason: 'error_correction',
          items: [{ material_id: material, qty_delta: -100 }] // stock actual es 50
        });
      },
      /dejaría el stock en negativo/
    );

    // -------------------------------------------------------------------------
    // CASO 3: Separación de funciones (SoD) en aprobación de ajustes
    // Quien registró el ajuste no puede auto-aprobarlo
    // -------------------------------------------------------------------------
    await assert.rejects(
      async () => {
        await decideAdj(adjCreated.id as string, 'approved');
      },
      /El aprobador debe ser distinto de quien registró el ajuste \(SoD\)/
    );

    // -------------------------------------------------------------------------
    // CASO 4: Rechazo con validación de justificación obligatoria (>= 10 chars)
    // -------------------------------------------------------------------------
    await actor(supervisor);
    await assert.rejects(
      async () => {
        await decideAdj(adjCreated.id as string, 'rejected', 'muy corto');
      },
      /El motivo de rechazo del ajuste debe tener al menos 10 caracteres/
    );

    // -------------------------------------------------------------------------
    // CASO 5: Aprobación exitosa por supervisor y verificación de impacto en stock
    // -------------------------------------------------------------------------
    const adjDecision = await decideAdj(adjCreated.id as string, 'approved');
    assert.equal(adjDecision.status, 'approved');

    // Stock en whOrigin debe haber bajado de 50 a 45
    const stockAfterAdj = await db.query<{ on_hand: number }>(
      'select on_hand from material_stock where warehouse_id=$1 and material_id=$2',
      [whOrigin, material]
    );
    assert.equal(Number(stockAfterAdj.rows[0].on_hand), 45);

    // Debe existir movimiento negative_adjustment
    const movAdj = await db.query<{ movement_type_code: string; quantity: number }>(
      "select movement_type_code, quantity from stock_movements where reference_type='inventory_adjustment' and reference_id=$1",
      [adjCreated.id]
    );
    assert.equal(movAdj.rows[0].movement_type_code, 'negative_adjustment');
    assert.equal(Number(movAdj.rows[0].quantity), 5);

    // -------------------------------------------------------------------------
    // CASO 6: Solicitud de traslado entre almacenes (TR-YYYY-NNNNNN)
    // -------------------------------------------------------------------------
    await actor(keeperTarget);
    // Origen y destino no pueden ser el mismo
    await assert.rejects(
      async () => {
        await transferFlow('request', {
          organization_id: org,
          source_warehouse_id: whOrigin,
          target_warehouse_id: whOrigin,
          items: [{ material_id: material, qty_requested: 20 }]
        });
      },
      /El almacén de origen y destino no pueden ser el mismo/
    );

    const trReq = await transferFlow('request', {
      organization_id: org,
      source_warehouse_id: whOrigin,
      target_warehouse_id: whTarget,
      notes: 'Envío de cemento para vaciado de columnas',
      items: [{ material_id: material, qty_requested: 20 }]
    });

    assert.ok(typeof trReq.id === 'string');
    assert.match(trReq.transfer_number as string, /^TR-\d{4}-\d{6}$/);
    assert.equal(trReq.status, 'requested');

    // -------------------------------------------------------------------------
    // CASO 7: Separación de funciones (SoD) en traslados
    // Quien solicita el traslado no puede auto-aprobarlo
    // -------------------------------------------------------------------------
    await assert.rejects(
      async () => {
        await transferFlow('decide', {
          transfer_id: trReq.id,
          decision: 'approved'
        });
      },
      /El aprobador debe ser distinto de quien solicitó el traslado \(SoD\)/
    );

    // Supervisor aprueba el traslado
    await actor(supervisor);
    const trApproved = await transferFlow('decide', {
      transfer_id: trReq.id,
      decision: 'approved'
    });
    assert.equal(trApproved.status, 'approved');

    // -------------------------------------------------------------------------
    // CASO 8: Despacho (dispatch) -> Stock en tránsito
    // Descuenta de origen pero NO entra a destino todavía
    // -------------------------------------------------------------------------
    await actor(keeperOrigin);
    const trDispatched = await transferFlow('dispatch', {
      transfer_id: trReq.id
    });
    assert.equal(trDispatched.status, 'in_transit');

    // Verificar stock:
    // Origen: 45 - 20 = 25
    const stockOriginAfterDispatch = await db.query<{ on_hand: number }>(
      'select on_hand from material_stock where warehouse_id=$1 and material_id=$2',
      [whOrigin, material]
    );
    assert.equal(Number(stockOriginAfterDispatch.rows[0].on_hand), 25);

    // Destino: todavía 0 (en tránsito)
    const stockTargetAfterDispatch = await db.query<{ on_hand: number }>(
      'select coalesce(on_hand, 0) on_hand from material_stock where warehouse_id=$1 and material_id=$2',
      [whTarget, material]
    );
    assert.equal(Number(stockTargetAfterDispatch.rows[0]?.on_hand ?? 0), 0);

    // -------------------------------------------------------------------------
    // CASO 9: Recepción con discrepancia -> Auto-ajuste de pérdida
    // Se despacharon 20, pero físicamente llegan 18 (faltaron 2)
    // -------------------------------------------------------------------------
    await actor(keeperTarget);
    const trReceivedWithDiff = await transferFlow('receive', {
      transfer_id: trReq.id,
      items: [{ material_id: material, qty_received: 18 }]
    });

    assert.equal(trReceivedWithDiff.status, 'with_discrepancy');
    assert.ok(typeof trReceivedWithDiff.discrepancy_adjustment_id === 'string');

    // Destino recibe efectivamente 18
    const stockTargetAfterRec = await db.query<{ on_hand: number }>(
      'select on_hand from material_stock where warehouse_id=$1 and material_id=$2',
      [whTarget, material]
    );
    assert.equal(Number(stockTargetAfterRec.rows[0].on_hand), 18);

    // Se generó automáticamente un ajuste de tipo 'loss' pendiente de aprobación
    const autoAdj = await db.query<{ id: string; reason: string; status: string; adjustment_number: string }>(
      'select id, reason, status, adjustment_number from inventory_adjustments where id=$1',
      [trReceivedWithDiff.discrepancy_adjustment_id]
    );
    assert.equal(autoAdj.rows[0].reason, 'loss');
    assert.equal(autoAdj.rows[0].status, 'pending');
    assert.match(autoAdj.rows[0].adjustment_number, /^AJ-\d{4}-\d{6}$/);

    // -------------------------------------------------------------------------
    // CASO 10: Traslado completo y recepción conforme sin diferencias -> Closed
    // Traslado de 10 unidades desde Central (stock restante 25) a Obra
    // -------------------------------------------------------------------------
    await actor(keeperTarget);
    const tr2Req = await transferFlow('request', {
      organization_id: org,
      source_warehouse_id: whOrigin,
      target_warehouse_id: whTarget,
      notes: 'Segundo envío de cemento complementario',
      items: [{ material_id: material, qty_requested: 10 }]
    });

    await actor(supervisor);
    await transferFlow('decide', { transfer_id: tr2Req.id, decision: 'approved' });

    await actor(keeperOrigin);
    await transferFlow('dispatch', { transfer_id: tr2Req.id });

    await actor(keeperTarget);
    const tr2ReceivedClean = await transferFlow('receive', {
      transfer_id: tr2Req.id,
      items: [{ material_id: material, qty_received: 10 }]
    });

    assert.equal(tr2ReceivedClean.status, 'closed');

    // Destino ahora tiene 18 + 10 = 28
    const stockTargetFinal = await db.query<{ on_hand: number }>(
      'select on_hand from material_stock where warehouse_id=$1 and material_id=$2',
      [whTarget, material]
    );
    assert.equal(Number(stockTargetFinal.rows[0].on_hand), 28);

    // Origen final: 25 - 10 = 15
    const stockOriginFinal = await db.query<{ on_hand: number }>(
      'select on_hand from material_stock where warehouse_id=$1 and material_id=$2',
      [whOrigin, material]
    );
    assert.equal(Number(stockOriginFinal.rows[0].on_hand), 15);

    // Auditoría registrada (consultada como admin sin filtro de actor)
    await actor(admin);
    const allAudit = await db.query<{ entity_type: string; action: string }>(
      "select entity_type, action from audit_events"
    );
    assert.ok(allAudit.rows.length >= 6);

  } finally {
    await db.close();
  }
});

