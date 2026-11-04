export type Row = Record<string, string | number | boolean | null>;
export type Grant = { organizationId: string; scope: string; projectId: string | null; areaId: string | null; codes: string[] };
export type PendingAction = {
  category: 'review' | 'approve' | 'action' | 'correction';
  entity_type: string;
  entity_id: string;
  title: string;
  project_id: string | null;
  project_name: string | null;
  waiting_since: string | null;
  due_at: string | null;
  severity: 'critical' | 'high' | 'medium' | 'low';
  link: string;
};
export type WorkspaceData = {
  connected: boolean; userId: string; userName: string; userEmail?: string; grants: Grant[];
  organizations: Row[]; projects: Row[]; tasks: Row[]; materials: Row[];
  inventory: Row[]; requests: Row[]; requestItems: Row[]; history: Row[];
  deliveries: Row[]; deliveryItems: Row[]; returns: Row[]; returnItems: Row[];
  usageReports: Row[]; usageReportItems: Row[]; requestBalances: Row[];
  approvals: Row[]; documents: Row[]; diagrams: Row[]; areas: Row[];
  warehouses: Row[]; members: Row[]; profiles: Row[]; assignees: Row[];
  summaries: Row[]; roles: Row[]; notifications: Row[]; errors: string[];
  projectMembers: Row[]; registeredUsers: Row[]; registrationEnabled: boolean;
  permissions?: Row[]; rolePermissions?: Row[]; roleAssignments?: Row[];
  platformAdmin?: boolean; taskSubmissions?: Row[]; taskEvidence?: Row[]; taskReviewers?: Row[];
  pendingActions?: Row[];
  systemAlerts?: Row[];
  materialPurchases?: Row[];
  materialPurchaseItems?: Row[];
  adjustments?: Row[];
  adjustmentItems?: Row[];
  transfers?: Row[];
  transferItems?: Row[];
};
export function hasGrant(grants: Grant[], code: string, organizationId: string, projectId?: string | null, areaId?: string | null) {
  return grants.some(g => g.organizationId === organizationId && g.codes.includes(code) &&
    (g.scope === 'organization' || (code === 'project.create' && g.scope === 'project') || (g.scope === 'project' && !!projectId && g.projectId === projectId) || (g.scope === 'area' && !!areaId && g.areaId === areaId)));
}
