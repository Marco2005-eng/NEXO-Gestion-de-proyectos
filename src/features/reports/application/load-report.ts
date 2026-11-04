'use server';
import {requireUser} from '@/features/auth/application/session';
import {loadWorkspace} from '@/features/workspace/infrastructure/load-workspace';
import {hasGrant, type Row} from '@/features/workspace/domain/types';

export async function loadReport(organizationId: string) {
  const {client} = await requireUser();
  const workspace = await loadWorkspace();
  const projects = workspace.projects.filter(p =>
    p.organization_id === organizationId &&
    hasGrant(workspace.grants, 'report.view', organizationId, String(p.id), p.area_id as string | null)
  );

  const hasGlobalReportView = hasGrant(workspace.grants, 'report.view', organizationId);
  if (!hasGlobalReportView && !workspace.grants.some(g => g.organizationId === organizationId && g.codes.includes('report.view'))) {
    throw new Error('No tienes permiso para consultar estos reportes.');
  }

  const definitions = {
    projects: 'projects',
    investment: 'project_material_costs',
    movements: 'stock_movements',
    materials: 'materials',
    inventory: 'inventory_availability',
    requests: 'material_requests',
    tasks: 'tasks',
    items: 'material_request_items',
    warehouses: 'warehouses',
    purchases: 'material_purchases',
    balances: 'material_request_item_balances',
    audit_events: 'audit_events'
  };

  const result: Record<string, Row[]> = {};
  result.profiles = workspace.profiles;
  result.members = workspace.members.filter(m => m.organization_id === organizationId);

  for (const [key, table] of Object.entries(definitions)) {
    const all: Row[] = [];
    let offset = 0;
    while (true) {
      let query = client.from(table).select('*');
      if (table === 'inventory_availability') {
        query = query.order('material_id').order('warehouse_id');
      } else if (table === 'material_request_item_balances') {
        query = query.order('request_item_id');
      } else if (table === 'audit_events') {
        query = query.order('created_at', {ascending: false});
      } else {
        query = query.order('id');
      }

      if (key === 'tasks') {
        const ids = (result.projects ?? projects).map(p => p.id);
        if (!ids.length) break;
        query = query.in('project_id', ids);
      } else if (key === 'items') {
        const ids = (result.requests ?? []).map(r => r.id);
        if (!ids.length) break;
        query = query.in('request_id', ids);
      } else if (key === 'balances') {
        const ids = (result.projects ?? projects).map(p => p.id);
        if (!ids.length) break;
        query = query.in('project_id', ids);
      } else {
        query = query.eq('organization_id', organizationId);
      }

      if (['projects', 'tasks', 'materials', 'material_requests'].includes(table)) {
        query = query.is('deleted_at', null);
      }

      const {data, error} = await query.range(offset, offset + 499);
      if (error && key === 'investment') {
        throw new Error('Ejecuta supabase/21_inversion_materiales_presupuesto.sql para habilitar el balance de inversión.');
      }
      if (error) {
        // En caso de que audit_events u otra tabla no permita acceso por RLS restringido, continuamos con arreglo vacío
        if (key === 'audit_events' || key === 'balances' || key === 'purchases') {
          break;
        }
        throw new Error('No se pudo cargar el reporte completo. Revisa tus permisos y vuelve a intentar.');
      }

      all.push(...((data ?? []) as unknown as Row[]));
      if (!data || data.length < 500) break;
      offset += 500;
    }

    const allowed = new Set((result.projects ?? projects).map(p => p.id));
    if (key === 'projects') {
      result[key] = all.filter(p => hasGrant(workspace.grants, 'report.view', organizationId, String(p.id), p.area_id as string | null));
    } else if (['investment', 'movements', 'requests', 'inventory', 'purchases', 'balances'].includes(key)) {
      result[key] = all.filter(r => {
        const pId = r.project_id ?? r.warehouse_project_id;
        return pId ? allowed.has(pId) : hasGlobalReportView;
      });
    } else {
      result[key] = all;
    }
  }

  return result;
}
