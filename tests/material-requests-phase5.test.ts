import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

type JsonObject = Record<string, unknown>;

test('fase 5: solicitudes, vales de salida, bloqueo por 5 intentos y reglas de negocio', { timeout: 120000 }, async () => {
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
      'supabase/migrations/20261011100000_project_creation_role_permissions.sql',
      'supabase/migrations/20261011050000_material_import_requests.sql',
      'supabase/migrations/20261011110000_material_investment_budget.sql',
      'supabase/migrations/20261012000000_material_flow_completion.sql',
      'supabase/migrations/20261104000000_audit_events.sql',
      'supabase/migrations/20261104010000_roles_plantillas_y_pendientes.sql',
      'supabase/migrations/20261104020000_task_progress_and_cronograma.sql',
      'supabase/migrations/20261104050000_material_requests_vouchers.sql',
    ]) {
      await db.exec(sql(file));
    }

    const admin = '11111111-1111-4111-8111-111111111111';
    const pm = '22222222-2222-4222-8222-222222222222';
    const requester = '33333333-3333-4333-8333-333333333333';
    const warehouseKeeper = '44444444-4444-4444-8444-444444444444';

    await db.query('insert into auth.users(id,email) values($1,$2),($3,$4),($5,$6),($7,$8)', [
      admin, 'admin@example.test',
      pm, 'pm@example.test',
      requester, 'requester@example.test',
      warehouseKeeper, 'warehouse@example.test',
    ]);

    await db.query("select private.bootstrap_organization('Constructora Nexo','nexo',$1)", [admin]);
    const org = (await db.query<{ id: string }>("select id from organizations where slug='nexo'")).rows[0].id;
    const project = (await db.query<{ id: string }>("insert into projects(organization_id,code,name,budget) values($1,'PRJ-01','Torre Sol',50000) returning id", [org])).rows[0].id;

    // Members
    await db.query("insert into organization_members(organization_id,user_id,status) values($1,$2,'active'),($1,$3,'active'),($1,$4,'active')", [org, pm, requester, warehouseKeeper]);
    const pmMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [pm])).rows[0].id;
    const requesterMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [requester])).rows[0].id;
    const whMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [warehouseKeeper])).rows[0].id;

    // Roles
    await db.query('insert into project_members(project_id,member_id,is_project_manager) values($1,$2,true)', [project, pmMember]);
    await db.query('insert into project_members(project_id,member_id) values($1,$2)', [project, requesterMember]);
    await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type,project_id) select $1,$2,id,'project',$3 from roles where organization_id=$1 and code='project_manager'", [org, pmMember, project]);
    await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type,project_id) select $1,$2,id,'project',$3 from roles where organization_id=$1 and code='member'", [org, requesterMember, project]);
    await db.query("insert into member_role_assignments(organization_id,member_id,role_id,scope_type) select $1,$2,id,'organization' from roles where organization_id=$1 and code='warehouse_manager'", [org, whMember]);

    // Create a task
    const task = (await db.query<{ id: string }>(
      "insert into tasks(project_id,title,priority_code,status_code,created_by,start_date,due_date,weight) values($1,'Instalación de tuberías','medium','pending',$2,current_date,current_date + interval '10 days',10) returning id",
      [project, pm]
    )).rows[0].id;
    await db.query("insert into task_assignees(task_id,member_id,assignment_type) values($1,$2,'responsible')", [task, requesterMember]);

    const actor = async (user: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user]);
      await db.exec('set role authenticated');
    };

    const command = async (name: string, payload: JsonObject) =>
      (await db.query<{ id: string }>('select nexo_material_command($1,$2::jsonb) id', [name, JSON.stringify(payload)])).rows[0].id;

    const flow = async (name: string, payload: JsonObject) =>
      (await db.query<{ value: JsonObject }>('select nexo_material_flow($1,$2::jsonb) value', [name, JSON.stringify(payload)])).rows[0].value;

    const scalar = async <T>(query: string, params: unknown[] = []) =>
      Object.values((await db.query<Record<string, T>>(query, params)).rows[0])[0];

    // Import initial materials
    await actor(admin);
    await db.query('select nexo_import_materials($1::jsonb)', [JSON.stringify({
      project_id: project, mode: 'initial', file_digest: 'b'.repeat(64), file_name: 'fase5_inicial.xlsx',
      rows: [
        { sku: 'TUB', name: 'Tubo PVC 2 pulg', unit: 'metro', kind: 'consumable', quantity: 20, price: 15, minimum: 2 },
        { sku: 'AND', name: 'Andamio Colgante', unit: 'unidad', kind: 'returnable', quantity: 3, price: 200, minimum: 1 },
      ],
    })]);

    const tube = (await db.query<{ id: string }>("select id from materials where sku='TUB'")).rows[0].id;
    const scaffold = (await db.query<{ id: string }>("select id from materials where sku='AND'")).rows[0].id;
    const warehouse = (await db.query<{ id: string }>('select id from warehouses where project_id=$1', [project])).rows[0].id;

    // 1. Validar vinculación a tarea o justificación de uso general
    await actor(requester);
    await assert.rejects(
      command('request.create', {
        project_id: project,
        is_general_usage: false,
        justification: 'Uso breve',
        items: [{ material_id: tube, warehouse_id: warehouse, quantity: 5 }],
      }),
      /Debes asociar una tarea o marcar uso general del proyecto con justificación detallada/
    );

    // Crear solicitud válida vinculada a tarea
    const req1 = await command('request.create', {
      project_id: project,
      task_id: task,
      justification: 'Materiales requeridos para tubería sector norte',
      items: [
        { material_id: tube, warehouse_id: warehouse, quantity: 10 },
        { material_id: scaffold, warehouse_id: warehouse, quantity: 2 },
      ],
    });
    assert.ok(req1);

    // Enviar a aprobación
    await command('request.submit', { id: req1 });
    assert.equal(await scalar<string>('select status_code from material_requests where id=$1', [req1]), 'pending');

    // 2. Segregación de funciones (SoD): el solicitante no puede aprobar su solicitud
    await assert.rejects(
      command('request.decide', { id: req1, decision: 'approved' }),
      /El solicitante no puede decidir su propia solicitud/
    );

    // 3. Rechazo o corrección exigen motivo (>= 10 caracteres)
    await actor(pm);
    await assert.rejects(
      command('request.decide', { id: req1, decision: 'needs_changes', comment: 'corto' }),
      /Ingresa el motivo detallado de la decisión/
    );

    // Aprobación reduciendo cantidad (10 pedidos -> aprueba 8 de tubos)
    const tubeItem = (await db.query<{ id: string }>("select id from material_request_items where request_id=$1 and material_id=$2", [req1, tube])).rows[0].id;
    const scaffoldItem = (await db.query<{ id: string }>("select id from material_request_items where request_id=$1 and material_id=$2", [req1, scaffold])).rows[0].id;

    // No se puede aprobar más de lo solicitado
    await assert.rejects(
      command('request.decide', {
        id: req1,
        decision: 'approved',
        items: [
          { id: tubeItem, quantity_approved: 15 }, // 15 > 10
        ],
      }),
      /La cantidad aprobada no puede superar la solicitada/
    );

    // Aprueba reduciendo tubos a 8 y andamios a 2
    await command('request.decide', {
      id: req1,
      decision: 'approved',
      items: [
        { id: tubeItem, quantity_approved: 8 },
        { id: scaffoldItem, quantity_approved: 2 },
      ],
    });
    assert.equal(await scalar<string>('select status_code from material_requests where id=$1', [req1]), 'approved');
    assert.equal(await scalar<string>('select quantity_approved::text from material_request_items where id=$1', [tubeItem]), '8.0000');

    // 4. Reserva de stock y test de concurrencia / stock disponible
    await actor(warehouseKeeper);
    await command('request.reserve', { id: req1 });
    assert.equal(await scalar<string>('select status_code from material_requests where id=$1', [req1]), 'reserved');

    // En material_stock, reserved debe ser 8 para tubos y 2 para andamios
    assert.equal(await scalar<string>('select reserved::text from material_stock where material_id=$1 and warehouse_id=$2', [tube, warehouse]), '8.0000');
    assert.equal(await scalar<string>('select reserved::text from material_stock where material_id=$1 and warehouse_id=$2', [scaffold, warehouse]), '2.0000');

    // 5. Retornables exigen fecha límite de devolución
    await assert.rejects(
      flow('deliver', {
        request_id: req1,
        items: [
          { request_item_id: tubeItem, quantity: 4 },
          { request_item_id: scaffoldItem, quantity: 1 }, // falta returnable_due_date
        ],
      }),
      /requiere una fecha límite de devolución válida/
    );

    // 6. Entrega parcial válida: genera Vale de Salida único (VS-YYYY-NNNNNN)
    const today = new Date().toISOString().slice(0, 10);
    const futureDate = new Date(Date.now() + 86400000 * 5).toISOString().slice(0, 10);
    const deliveryRes1 = await flow('deliver', {
      request_id: req1,
      items: [
        { request_item_id: tubeItem, quantity: 4 },
        { request_item_id: scaffoldItem, quantity: 1, returnable_due_date: futureDate },
      ],
    });

    const currentYear = new Date().getFullYear();
    assert.match(String(deliveryRes1.voucher_number), new RegExp(`^VS-${currentYear}-\\d{6}$`));
    assert.match(String(deliveryRes1.code), /^\d{6}$/);
    assert.equal(deliveryRes1.status, 'partially_delivered');

    // Stock físico descontado en kardex y reserva decrementada
    assert.equal(await scalar<string>('select on_hand::text from material_stock where material_id=$1 and warehouse_id=$2', [tube, warehouse]), '16.0000');
    assert.equal(await scalar<string>('select reserved::text from material_stock where material_id=$1 and warehouse_id=$2', [tube, warehouse]), '4.0000');

    // 7. Hash del código en DB no es visible en texto plano
    await db.exec('reset role');
    const hashInDb = await scalar<string>('select confirmation_code_hash from material_deliveries where id=$1', [deliveryRes1.id]);
    assert.notEqual(hashInDb, deliveryRes1.code);
    assert.equal(hashInDb.length, 64); // SHA-256

    // 8. Intentos fallidos y bloqueo a los 5 intentos
    await actor(requester);
    await assert.rejects(
      flow('receive', { request_id: req1, delivery_id: deliveryRes1.id, code: '000000' }),
      /Código de confirmación incorrecto/
    );

    // Registrar 5 intentos fallidos acumulados
    for (let i = 1; i <= 5; i++) {
      const att = await flow('record_attempt', { request_id: req1, delivery_id: deliveryRes1.id });
      assert.equal(att.code_attempts, i);
      if (i === 5) assert.equal(att.locked, true);
    }

    // El intento de recepción queda bloqueado
    await assert.rejects(
      flow('receive', { request_id: req1, delivery_id: deliveryRes1.id, code: deliveryRes1.code }),
      /Código bloqueado por exceso de intentos fallidos/
    );

    // Probar expiración temporal
    await db.exec('reset role');
    await db.query("update material_deliveries set code_attempts = 0, code_expires_at = now() - interval '1 hour' where id=$1", [deliveryRes1.id]);
    await actor(requester);
    await assert.rejects(
      flow('receive', { request_id: req1, delivery_id: deliveryRes1.id, code: deliveryRes1.code }),
      /El código de confirmación ha expirado/
    );

    // 9. Regeneración de código por almacén
    await actor(warehouseKeeper);
    const regen = await flow('regenerate_code', { request_id: req1, delivery_id: deliveryRes1.id });
    assert.ok(regen.ok);
    assert.match(String(regen.code), /^\d{6}$/);

    // Intentos reseteados a 0
    await db.exec('reset role');
    assert.equal(await scalar<number>('select code_attempts from material_deliveries where id=$1', [deliveryRes1.id]), 0);

    // 10. Ahora el solicitante puede confirmar con el nuevo código
    await actor(requester);
    const receiveRes = await flow('receive', { request_id: req1, delivery_id: deliveryRes1.id, code: regen.code });
    assert.equal(receiveRes.received, false); // era entrega parcial

    // Entrega de lo restante
    await actor(warehouseKeeper);
    const deliveryRes2 = await flow('deliver', {
      request_id: req1,
      items: [
        { request_item_id: tubeItem, quantity: 4 },
        { request_item_id: scaffoldItem, quantity: 1, returnable_due_date: futureDate },
      ],
    });
    assert.match(String(deliveryRes2.voucher_number), new RegExp(`^VS-${currentYear}-\\d{6}$`));
    assert.notEqual(deliveryRes1.voucher_number, deliveryRes2.voucher_number); // vales únicos consecutivos

    await actor(requester);
    const receiveFinal = await flow('receive', { request_id: req1, delivery_id: deliveryRes2.id, code: deliveryRes2.code });
    assert.equal(receiveFinal.received, true);
    assert.equal(await scalar<string>('select status_code from material_requests where id=$1', [req1]), 'received');

    // 11. Liberación de reserva con motivo auditado
    // Crear una segunda solicitud para probar cancelación y liberación
    const req2 = await command('request.create', {
      project_id: project,
      task_id: task,
      justification: 'Tuberías para ampliación lateral',
      items: [{ material_id: tube, warehouse_id: warehouse, quantity: 5 }],
    });
    await command('request.submit', { id: req2 });
    await actor(pm);
    await command('request.decide', { id: req2, decision: 'approved' });
    await actor(warehouseKeeper);
    await command('request.reserve', { id: req2 });

    // Cancelación con motivo >= 10 chars libera reservas
    await assert.rejects(
      flow('cancel', { request_id: req2, comment: 'corto' }),
      /Ingresa el motivo detallado de la cancelación/
    );

    await flow('cancel', { request_id: req2, comment: 'Se cancela por cambio de especificación técnica' });
    assert.equal(await scalar<string>('select status_code from material_requests where id=$1', [req2]), 'cancelled');
    assert.equal(await scalar<string>('select quantity_reserved::text from material_request_items where request_id=$1', [req2]), '0.0000');

    // Auditoría registrada
    await db.exec('reset role');
    const auditCount = await scalar<number>("select count(*)::int from audit_events where organization_id=$1 and entity_type in ('material_request','material_delivery')", [org]);
    assert.ok(auditCount >= 8, `Se esperaban al menos 8 eventos de auditoría, se encontraron ${auditCount}`);
  } finally {
    await db.close();
  }
});

