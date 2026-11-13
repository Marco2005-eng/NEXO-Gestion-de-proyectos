'use server';
import {requireUser} from '@/features/auth/application/session';
import {loadShellContext} from '@/features/workspace/infrastructure/load-workspace';
import {hasGrant, type Row} from '@/features/workspace/domain/types';

async function fetchPagedTable(
  buildQuery: () => ReturnType<ReturnType<Awaited<ReturnType<typeof requireUser>>['client']['from']>['select']>,
  key: string
): Promise<Row[]> {
  const all: Row[] = [];
  for (let offset = 0; ; offset += 500) {
    const {data, error} = await buildQuery().range(offset, offset + 499);
    if (error && key === 'investment') {
      throw new Error('Ejecuta supabase/21_inversion_materiales_presupuesto.sql para habilitar el balance de inversión.');
    }
    if (error) {
      if (key === 'audit_events' || key === 'balances' || key === 'purchases') {
        break;
      }
      throw new Error('No se pudo cargar el reporte completo. Revisa tus permisos y vuelve a intentar.');
    }
    all.push(...((data ?? []) as unknown as Row[]));
    if (!data || data.length < 500) break;
  }
  return all;
}

export async function loadReport(organizationId: string) {
  const [{client}, workspace] = await Promise.all([requireUser(), loadShellContext()]);
  const projects = workspace.projects.filter(
    p =>
      p.organization_id === organizationId &&
      hasGrant(workspace.grants, 'report.view', organizationId, String(p.id), p.area_id as string | null)
  );

  const hasGlobalReportView = hasGrant(workspace.grants, 'report.view', organizationId);
  if (
    !hasGlobalReportView &&
    !workspace.grants.some(g => g.organizationId === organizationId && g.codes.includes('report.view'))
  ) {
    throw new Error('No tienes permiso para consultar estos reportes.');
  }

  const allowedProjectIds = projects.map(p => String(p.id));
  const allowedSet = new Set(allowedProjectIds);

  const [
    profilesRes,
    membersRes,
    projectsRows,
    investmentRows,
    movementsRows,
    materialsRows,
    inventoryRows,
    requestsRows,
    tasksRows,
    warehousesRows,
    purchasesRows,
    balancesRows,
    auditRows,
  ] = await Promise.all([
    client.from('profiles').select('id,display_name,first_name,last_name').limit(1000),
    client
      .from('organization_members')
      .select('id,organization_id,user_id,status,job_title')
      .eq('organization_id', organizationId)
      .limit(1000),
    fetchPagedTable(
      () => client.from('projects').select('*').eq('organization_id', organizationId).is('deleted_at', null).order('id'),
      'projects'
    ),
    fetchPagedTable(
      () => client.from('project_material_costs').select('*').eq('organization_id', organizationId).order('id'),
      'investment'
    ),
    fetchPagedTable(
      () => client.from('stock_movements').select('*').eq('organization_id', organizationId).order('id'),
      'movements'
    ),
    fetchPagedTable(
      () => client.from('materials').select('*').eq('organization_id', organizationId).is('deleted_at', null).order('id'),
      'materials'
    ),
    fetchPagedTable(
      () => client.from('inventory_availability').select('*').eq('organization_id', organizationId).order('material_id').order('warehouse_id'),
      'inventory'
    ),
    fetchPagedTable(
      () => client.from('material_requests').select('*').eq('organization_id', organizationId).is('deleted_at', null).order('id'),
      'requests'
    ),
    allowedProjectIds.length
      ? fetchPagedTable(
          () => client.from('tasks').select('*').in('project_id', allowedProjectIds).is('deleted_at', null).order('id'),
          'tasks'
        )
      : Promise.resolve([] as Row[]),
    fetchPagedTable(
      () => client.from('warehouses').select('*').eq('organization_id', organizationId).order('id'),
      'warehouses'
    ),
    fetchPagedTable(
      () => client.from('material_purchases').select('*').eq('organization_id', organizationId).order('id'),
      'purchases'
    ),
    allowedProjectIds.length
      ? fetchPagedTable(
          () => client.from('material_request_item_balances').select('*').in('project_id', allowedProjectIds).order('request_item_id'),
          'balances'
        )
      : Promise.resolve([] as Row[]),
    fetchPagedTable(
      () => client.from('audit_events').select('*').eq('organization_id', organizationId).order('created_at', {ascending: false}),
      'audit_events'
    ),
  ]);

  const requestIds = requestsRows.map(r => String(r.id));
  const itemsRows = requestIds.length
    ? await fetchPagedTable(
        () => client.from('material_request_items').select('*').in('request_id', requestIds).order('id'),
        'items'
      )
    : [];

  const filterByProject = (rows: Row[]) =>
    rows.filter(r => {
      const pId = r.project_id ?? r.warehouse_project_id;
      return pId ? allowedSet.has(String(pId)) : hasGlobalReportView;
    });

  return {
    profiles: (profilesRes.data ?? []) as Row[],
    members: (membersRes.data ?? []) as Row[],
    projects: projectsRows.filter(p =>
      hasGrant(workspace.grants, 'report.view', organizationId, String(p.id), p.area_id as string | null)
    ),
    investment: filterByProject(investmentRows),
    movements: filterByProject(movementsRows),
    materials: materialsRows,
    inventory: filterByProject(inventoryRows),
    requests: filterByProject(requestsRows),
    tasks: tasksRows,
    items: itemsRows,
    warehouses: warehousesRows,
    purchases: filterByProject(purchasesRows),
    balances: filterByProject(balancesRows),
    audit_events: auditRows,
  } satisfies Record<string, Row[]>;
}
