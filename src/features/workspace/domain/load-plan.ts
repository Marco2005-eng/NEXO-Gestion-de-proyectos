export type WorkspaceModule = 'resumen' | 'proyectos' | 'tareas' | 'materiales' | 'solicitudes' | 'aprobaciones' | 'documentos' | 'diagramas' | 'reportes' | 'administracion' | 'all';

// Include data used by details, editors and permission checks, not just the list.
const taskTeam = ['tasks', 'members', 'profiles', 'assignees', 'projectMembers'];
const requests = ['tasks', 'materials', 'inventory', 'requests', 'requestItems', 'history', 'deliveries', 'deliveryItems', 'returns', 'returnItems', 'usageReports', 'usageReportItems', 'requestBalances', 'warehouses', 'members', 'profiles', 'assignees', 'projectMembers'];
const plans: Record<Exclude<WorkspaceModule, 'all'>, readonly string[]> = {
  resumen: [...taskTeam, 'taskSubmissions', 'requests', 'inventory', 'summaries', 'areas'],
  proyectos: ['tasks', 'summaries', 'areas'],
  tareas: [...taskTeam, 'taskSubmissions', 'taskEvidence', 'areas'],
  materiales: [...taskTeam, 'materials', 'inventory', 'warehouses', 'materialPurchases'],
  solicitudes: requests,
  aprobaciones: requests,
  documentos: ['documents', 'tasks', 'members', 'profiles', 'areas', 'projectMembers'],
  diagramas: ['diagrams'],
  reportes: [],
  administracion: [...taskTeam, 'areas', 'taskSubmissions'],
};

export function workspaceQueryKeys(module: WorkspaceModule, allKeys: readonly string[]): string[] {
  const shared = new Set(['organizations', 'projects', 'roles']);
  return [...new Set(module === 'all' ? allKeys : plans[module])].filter(key => !shared.has(key));
}
