import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { buildReport, reportCsv, type ReportRow } from '../src/features/reports/domain/report-rows';

test('fase 9: documentos con categoría, vencimiento, SoD, alerta document_expiring y 7 reportes auditables', { timeout: 120000 }, async () => {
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
    const manager = '22222222-2222-4222-8222-222222222222';
    const author = '33333333-3333-4333-8333-333333333333';

    await db.query(`
      insert into auth.users(id, email) values
      ($1, 'admin@example.test'),
      ($2, 'manager@example.test'),
      ($3, 'author@example.test')
    `, [admin, manager, author]);

    await db.query("select private.bootstrap_organization('Empresa Documentos', 'fase9-org', $1)", [admin]);
    const org = (await db.query<{ id: string }>("select id from organizations where slug='fase9-org'")).rows[0].id;

    // Crear proyecto
    const project = (await db.query<{ id: string }>(
      "insert into projects(organization_id, code, name, budget) values($1, 'P9', 'Proyecto Acabados', 50000) returning id",
      [org]
    )).rows[0].id;

    // Crear miembros: manager y author
    for (const [userId, roleCode] of [
      [manager, 'project_manager'],
      [author, 'engineer']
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

    const managerMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [manager])).rows[0].id;
    await db.query('update project_members set is_project_manager = true where project_id = $1 and member_id = $2', [project, managerMember]);

    const authorMember = (await db.query<{ id: string }>('select id from organization_members where user_id=$1', [author])).rows[0].id;

    // Crear tarea en el proyecto
    const task = (await db.query<{ id: string }>(
      `insert into tasks(project_id, title, responsible_id, start_date, due_date, status_code, progress, created_by)
       values($1, 'Levantamiento topográfico', $2, current_date - 5, current_date + 5, 'in_progress', 30, $3) returning id`,
      [project, authorMember, author]
    )).rows[0].id;

    const actor = async (user: string) => {
      await db.exec('reset role');
      await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
      await db.exec('set role authenticated');
    };

    // -------------------------------------------------------------------------
    // TEST 1: Crear documento con categoría inválida debe ser rechazado
    // -------------------------------------------------------------------------
    await actor(manager);
    const docId1 = '44444444-4444-4444-4444-444444444441';
    await assert.rejects(
      async () => {
        await db.query("select public.nexo_document_command('create', $1)", [
          JSON.stringify({
            id: docId1,
            project_id: project,
            title: 'Documento Inválido',
            category: 'categoria_inexistente',
            storage_path: `${org}/${project}/${docId1}/${manager}/file.pdf`
          })
        ]);
      },
      /Categoría de documento inválida/i,
      'Debe rechazar categoría no permitida'
    );

    // -------------------------------------------------------------------------
    // TEST 2: Crear documento válido con categoría 'contrato', task_id y fecha de vencimiento próxima (3 días)
    // -------------------------------------------------------------------------
    const docId2 = '44444444-4444-4444-4444-444444444442';
    const storagePath2 = `${org}/${project}/${docId2}/${author}/contrato.pdf`;

    // Simular archivo cargado en storage.objects como admin/superuser
    await db.exec('reset role');
    await db.query(`
      insert into storage.objects(bucket_id, name, owner_id, metadata)
      values('restricted-documents', $1, $2, '{"size": 10240, "mimetype": "application/pdf"}'::jsonb)
    `, [storagePath2, author]);

    await db.query(`
      insert into member_role_assignments(organization_id, member_id, role_id, scope_type, project_id)
      select $1, $2, id, 'project', $3 from roles where organization_id=$1 and code='project_manager'
    `, [org, authorMember, project]);

    await actor(author);
    const docExpiryNear = new Date(Date.now() + 3 * 86400000).toISOString();
    await db.query("select public.nexo_document_command('create', $1)", [
      JSON.stringify({
        id: docId2,
        project_id: project,
        title: 'Contrato de Proveedor Obra',
        description: 'Contrato firmado para ejecución de acabados',
        category: 'contrato',
        task_id: task,
        expires_at: docExpiryNear,
        storage_path: storagePath2,
        file_name: 'contrato.pdf'
      })
    ]);

    const createdDoc = (await db.query<{ category: string; task_id: string; expires_at: string }>(
      'select category, task_id, expires_at from document_library where id = $1',
      [docId2]
    )).rows[0];

    assert.equal(createdDoc.category, 'contrato', 'La categoría debe ser contrato');
    assert.equal(createdDoc.task_id, task, 'La tarea vinculada debe guardarse correctamente');
    assert.ok(createdDoc.expires_at, 'La fecha de vencimiento debe estar registrada');

    // -------------------------------------------------------------------------
    // TEST 3: Separación de funciones (SoD): el autor no puede revisar su propia versión
    // -------------------------------------------------------------------------
    await actor(author);
    await assert.rejects(
      async () => {
        await db.query("select public.nexo_document_command('review', $1)", [
          JSON.stringify({
            id: docId2,
            version: 1,
            status: 'approved'
          })
        ]);
      },
      /No puedes revisar tu propio documento/i,
      'El autor no puede auto-aprobar su propio documento (SoD)'
    );

    // -------------------------------------------------------------------------
    // TEST 4: Revisión con 'needs_changes' exige motivo de al menos 10 caracteres
    // -------------------------------------------------------------------------
    await actor(manager);
    await assert.rejects(
      async () => {
        await db.query("select public.nexo_document_command('review', $1)", [
          JSON.stringify({
            id: docId2,
            version: 1,
            status: 'needs_changes',
            note: 'mal'
          })
        ]);
      },
      /Explica qué debe corregirse con al menos 10 caracteres/i,
      'Rechazo o corrección exige motivo mínimo de 10 caracteres'
    );

    // Revisión válida con solicitud de cambios
    await db.query("select public.nexo_document_command('review', $1)", [
      JSON.stringify({
        id: docId2,
        version: 1,
        status: 'needs_changes',
        note: 'Falta la cláusula décima segunda sobre penalidades.'
      })
    ]);

    const docAfterReview = (await db.query<{ status: string; review_note: string }>(
      'select status, review_note from document_library where id = $1',
      [docId2]
    )).rows[0];

    assert.equal(docAfterReview.status, 'needs_changes');
    assert.equal(docAfterReview.review_note, 'Falta la cláusula décima segunda sobre penalidades.');

    // -------------------------------------------------------------------------
    // TEST 5: Alerta document_expiring se dispara para documentos por vencer o vencidos
    // -------------------------------------------------------------------------
    // Documento 2 vence en 3 días -> debe generar alerta de severidad 'warning'
    const alertsNear = (await db.query<{ rule_code: string; severity: string; title: string }>(
      'select rule_code, severity, title from public.get_system_alerts($1)',
      [org]
    )).rows;

    const docAlert = alertsNear.find(a => a.rule_code === 'document_expiring');
    assert.ok(docAlert, 'Debe existir una alerta de regla document_expiring');
    assert.equal(docAlert.severity, 'warning', 'Documento que vence en 3 días genera alerta warning');
    assert.match(docAlert.title, /próximo a vencer/i);

    // Crear un documento ya vencido (hace 2 días)
    const docId3 = '44444444-4444-4444-4444-444444444443';
    const storagePath3 = `${org}/${project}/${docId3}/${manager}/acta.pdf`;
    await db.exec('reset role');
    await db.query(`
      insert into storage.objects(bucket_id, name, owner_id, metadata)
      values('restricted-documents', $1, $2, '{"size": 8192, "mimetype": "application/pdf"}'::jsonb)
    `, [storagePath3, manager]);

    await actor(manager);
    const docExpiryPast = new Date(Date.now() - 2 * 86400000).toISOString();
    await db.query("select public.nexo_document_command('create', $1)", [
      JSON.stringify({
        id: docId3,
        project_id: project,
        title: 'Acta de Entrega de Terreno',
        category: 'acta',
        expires_at: docExpiryPast,
        storage_path: storagePath3,
        file_name: 'acta.pdf'
      })
    ]);

    const alertsExpired = (await db.query<{ rule_code: string; severity: string; title: string; entity_id: string }>(
      'select rule_code, severity, title, entity_id from public.get_system_alerts($1)',
      [org]
    )).rows;

    const expiredAlert = alertsExpired.find(a => a.rule_code === 'document_expiring' && a.entity_id === docId3);
    assert.ok(expiredAlert, 'Debe existir alerta para el documento vencido');
    assert.equal(expiredAlert.severity, 'critical', 'Documento vencido debe generar alerta crítica');
    assert.match(expiredAlert.title, /vencido/i);

    // -------------------------------------------------------------------------
    // TEST 6: Registro inmutable en audit_events al revisar documento
    // -------------------------------------------------------------------------
    await actor(admin);
    const docAudit = (await db.query<{ count: string }>(
      "select count(*) as count from public.audit_events where entity_type = 'document' and entity_id = $1",
      [docId2]
    )).rows[0];

    assert.ok(Number(docAudit.count) >= 2, 'Debe registrar eventos de creación y revisión en audit_events');

    // -------------------------------------------------------------------------
    // TEST 7: Verificación de los 7 nuevos reportes auditables
    // -------------------------------------------------------------------------
    const mockData = {
      projects: [
        { id: 'proj-1', name: 'Edificio Central', status_code: 'in_progress', planned_end_date: '2026-10-01' },
        { id: 'proj-2', name: 'Torre Norte', status_code: 'in_progress', planned_end_date: '2026-12-30' }
      ],
      tasks: [
        { id: 'task-1', project_id: 'proj-1', title: 'Excavación', status_code: 'in_progress', progress: 40, due_date: '2026-10-15', responsible_id: 'user-1' },
        { id: 'task-2', project_id: 'proj-1', title: 'Cimentación', status_code: 'pending', progress: 0, due_date: '2026-11-20', responsible_id: 'user-1' },
        { id: 'task-3', project_id: 'proj-2', title: 'Estructuras', status_code: 'completed', progress: 100, due_date: '2026-09-01', responsible_id: 'user-2' }
      ],
      members: [
        { id: 'mem-1', user_id: 'user-1', job_title: 'Ingeniero Residente' },
        { id: 'mem-2', user_id: 'user-2', job_title: 'Supervisor de Calidad' }
      ],
      profiles: [
        { id: 'user-1', display_name: 'Carlos Ruiz', email: 'carlos@obra.pe' },
        { id: 'user-2', display_name: 'María Flores', email: 'maria@obra.pe' }
      ],
      materials: [
        { id: 'mat-1', name: 'Cemento Portland', unit_of_measure: 'bolsa' },
        { id: 'mat-2', name: 'Taladro Percutor', unit_of_measure: 'unidad' }
      ],
      requests: [
        { id: 'req-1', request_number: 'SOL-2026-000001', project_id: 'proj-1', created_at: '2026-10-10', needed_at: '2026-10-12', requested_by_member_id: 'mem-1' }
      ],
      purchases: [
        {
          id: 'pur-1',
          project_id: 'proj-1',
          purchase_number: 'COM-2026-000001',
          supplier_name: 'Aceros Arequipa',
          supplier_ruc: '20100070970',
          voucher_type: 'factura',
          voucher_series: 'F001',
          voucher_number: '00045612',
          voucher_issue_date: '2026-10-05',
          total_amount: 15400.50,
          legacy_without_voucher: false,
          created_by: 'user-1',
          verified_by: 'user-2',
          status_code: 'approved',
          voucher_file_path: 'factura.pdf'
        },
        {
          id: 'pur-2',
          project_id: 'proj-1',
          purchase_number: 'COM-2026-000002',
          supplier_name: 'Ferretería Antigua',
          total_amount: 3200.00,
          legacy_without_voucher: true,
          created_by: 'user-1',
          status_code: 'approved',
          created_at: '2026-01-15',
          observations: 'Factura física traspapelada en obra anterior'
        }
      ],
      balances: [
        {
          id: 'bal-1',
          request_id: 'req-1',
          project_id: 'proj-1',
          material_id: 'mat-1',
          material_name: 'Cemento Portland',
          unit_of_measure: 'bolsa',
          material_kind: 'consumable',
          quantity_delivered: 50,
          quantity_used_verified: 45,
          quantity_returned_good: 5,
          quantity_returned_damaged: 0,
          quantity_unjustified: 0
        },
        {
          id: 'bal-2',
          request_id: 'req-1',
          project_id: 'proj-1',
          material_id: 'mat-2',
          material_name: 'Taladro Percutor',
          unit_of_measure: 'unidad',
          material_kind: 'returnable',
          quantity_delivered: 2,
          quantity_returned: 0,
          quantity_unjustified: 2
        }
      ],
      audit_events: [
        {
          id: 'aud-1',
          created_at: '2026-10-10T14:30:00Z',
          action: 'purchase.verified',
          entity_type: 'material_purchase',
          entity_id: 'pur-1',
          actor_id: 'user-2',
          from_status: 'pending_verification',
          to_status: 'approved',
          reason: 'Comprobante y montos verificados conformes con Sunat'
        }
      ]
    };

    // 7.1 Reporte: Cronograma y atrasos
    const reportsSource = mockData as unknown as Record<string, import('../src/features/workspace/domain/types').Row[]>;
    const scheduleReport = buildReport('schedule_delays', reportsSource, new Date('2026-11-01T12:00:00-05:00'));
    assert.ok(scheduleReport.length > 0, 'Debe generar filas para schedule_delays');
    const delayedProject = scheduleReport.find(r => r.cells.Elemento === 'Edificio Central');
    assert.ok(delayedProject, 'Edificio Central debe figurar en el reporte de atrasos');
    assert.equal(delayedProject.cells.Situación, 'Proyecto atrasado');
    const overdueTask = scheduleReport.find(r => r.cells.Elemento === 'Excavación');
    assert.ok(overdueTask, 'Excavación debe figurar como tarea');
    assert.equal(overdueTask.cells.Situación, 'Vencida');

    // 7.2 Reporte: Carga por responsable
    const workloadReport = buildReport('workload_assignee', reportsSource, new Date('2026-11-01T12:00:00-05:00'));
    assert.equal(workloadReport.length, 2, 'Debe generar resumen por cada responsable con tareas');
    const carlos = workloadReport.find(r => String(r.cells.Responsable).includes('Carlos'));
    assert.ok(carlos);
    assert.equal(carlos.cells['Tareas abiertas'], 2);
    assert.equal(carlos.cells['Tareas vencidas'], 1);

    // 7.3 Reporte: Compras con comprobante
    const purchasesVoucherReport = buildReport('purchases_with_voucher', reportsSource);
    assert.equal(purchasesVoucherReport.length, 1);
    assert.equal(purchasesVoucherReport[0].cells.Proveedor, 'Aceros Arequipa');
    assert.equal(purchasesVoucherReport[0].cells.RUC, '20100070970');
    assert.equal(purchasesVoucherReport[0].cells.Comprobante, 'FACTURA F001-00045612');
    assert.equal(purchasesVoucherReport[0].cells.Estado, 'approved');

    // 7.4 Reporte: Compras sin comprobante (históricas)
    const purchasesLegacyReport = buildReport('purchases_legacy', reportsSource);
    assert.equal(purchasesLegacyReport.length, 1);
    assert.equal(purchasesLegacyReport[0].cells.Proveedor, 'Ferretería Antigua');
    assert.equal(purchasesLegacyReport[0].amount, 3200);

    // 7.5 Reporte: Conciliación de materiales
    const reconciliationReport = buildReport('material_reconciliation', reportsSource);
    assert.equal(reconciliationReport.length, 2);
    const cemento = reconciliationReport.find(r => r.cells.Material === 'Cemento Portland');
    assert.ok(cemento);
    assert.equal(cemento.cells.Entregado, 50);
    assert.equal(cemento.cells['Consumido verificado'], 45);
    assert.equal(cemento.cells['Devuelto buen estado'], 5);
    assert.equal(cemento.cells['Diferencia pendiente'], 0);
    assert.equal(cemento.cells['Estado conciliación'], 'Cuadrado');

    // 7.6 Reporte: Retornables pendientes
    const returnablesReport = buildReport('pending_returnables', reportsSource);
    assert.equal(returnablesReport.length, 1);
    assert.equal(returnablesReport[0].cells.Material, 'Taladro Percutor');
    assert.equal(returnablesReport[0].cells['Cantidad en uso'], 2);
    assert.ok(Number(returnablesReport[0].cells['Días de atraso']) > 0, 'Debe calcular días de atraso');
    assert.match(String(returnablesReport[0].cells.Situación), /Vencido/);

    // 7.7 Reporte: Auditoría de aprobaciones
    const auditReport = buildReport('audit_approvals', reportsSource);
    assert.equal(auditReport.length, 1);
    assert.equal(auditReport[0].cells.Operación, 'purchase.verified');
    assert.equal(auditReport[0].cells['Nuevo estado'], 'approved');
    assert.match(String(auditReport[0].cells['Motivo / Observación']), /conforme/);

    // -------------------------------------------------------------------------
    // TEST 8: Protección contra inyección de fórmulas en exportación CSV
    // -------------------------------------------------------------------------
    const maliciousRows: ReportRow[] = [
      {
        id: 'mal-1',
        projectId: 'proj-1',
        day: '2026-11-04',
        cells: {
          Titulo: '=SUM(1+1)',
          Descripcion: '@cmd /c calc',
          SignoMas: '+12345',
          SignoMenos: '-2+5',
          Tab: '\tmalicious_tab',
          Retorno: '\rmalicious_cr',
          Normal: 'Texto legítimo'
        }
      }
    ];

    const csvOutput = reportCsv(maliciousRows);
    assert.ok(csvOutput.startsWith('\uFEFF'), 'CSV debe comenzar con BOM UTF-8');
    assert.ok(csvOutput.includes('"\'=SUM(1+1)"'), 'Fórmulas con = deben ser neutralizadas con comilla simple');
    assert.ok(csvOutput.includes('"\'@cmd /c calc"'), 'Fórmulas con @ deben ser neutralizadas con comilla simple');
    assert.ok(csvOutput.includes('"\'+12345"'), 'Signo + debe ser neutralizado con comilla simple');
    assert.ok(csvOutput.includes('"\'-2+5"'), 'Signo - debe ser neutralizado con comilla simple');
    assert.ok(csvOutput.includes('"Texto legítimo"'), 'Texto normal no debe ser alterado innecesariamente');

    console.log('✅ Fase 9 probada exitosamente: Documentos con categoría y vencimiento, SoD, alertas y 7 reportes con CSV seguro.');
  } finally {
    await db.close();
  }
});

