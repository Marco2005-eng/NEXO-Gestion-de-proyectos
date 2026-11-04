import type { Grant } from './types';

const permissions: Record<string, string[]> = {
  proyectos: ['project.view'],
  tareas: ['task.view'],
  cronograma: ['project.view', 'task.view'],
  alertas: ['project.view', 'task.view', 'material.view'],
  materiales: ['material.view', 'material.manage_catalog', 'material.manage_stock'],
  compras: ['material.purchase', 'material.purchase_approve', 'material.manage_stock'],
  solicitudes: ['material.request', 'material.approve', 'material.manage_stock', 'audit.view'],
  devoluciones: ['material.return_verify', 'material.manage_stock'],
  ajustes: ['material.adjust', 'material.adjust_approve', 'material.manage_stock'],
  aprobaciones: ['approval.view', 'task.review', 'material.approve'],
  pendientes: ['task.view', 'project.view', 'task.review', 'material.approve', 'material.request'],
  documentos: ['document.view'],
  diagramas: ['diagram.view'],
  reportes: ['report.view'],
  administracion: ['user.manage', 'user.invite', 'access.manage', 'project.manage', 'organization.manage'],
};

export function canOpenModule(grants: Grant[], module: string, organizationId?: string) {
  if (module === 'resumen' || module === 'pendientes') return true;
  return grants.some(
    g =>
      (!organizationId || g.organizationId === organizationId) &&
      (permissions[module] ?? []).some(code => g.codes.includes(code))
  );
}
