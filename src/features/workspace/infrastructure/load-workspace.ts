import 'server-only';
import { cache } from 'react';
import { requireUser } from '@/features/auth/application/session';
import { getSupabaseConfig } from '@/lib/supabase/config';
import { mergeLiveNotifications } from '../domain/notifications';
import type { WorkspaceData, Row, Grant } from '../domain/types';

function formatEmailToName(email?: string | null): string {
  if (!email) return 'Usuario';
  const local = email.split('@')[0] ?? '';
  const cleaned = local
    .replace(/[._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return 'Usuario';
  return cleaned
    .split(' ')
    .map(part => (part ? part.charAt(0).toUpperCase() + part.slice(1).toLowerCase() : ''))
    .join(' ');
}

function buildBestDisplayName(
  profile: Row | undefined,
  meta: Record<string, unknown> | undefined,
  email?: string | null
): string {
  const first = String(profile?.first_name ?? meta?.first_name ?? '').trim();
  const last = String(profile?.last_name ?? meta?.last_name ?? '').trim();
  const fullFromParts = [first, last].filter(Boolean).join(' ').trim();

  const rawDisplay = String(
    profile?.display_name ?? meta?.full_name ?? meta?.name ?? meta?.display_name ?? ''
  ).trim();

  const emailLocal = (email?.split('@')[0] ?? '').trim().toLowerCase();

  if (fullFromParts && (!rawDisplay || rawDisplay.toLowerCase() === emailLocal || !rawDisplay.includes(' '))) {
    return fullFromParts;
  }
  if (rawDisplay && rawDisplay.toLowerCase() !== emailLocal) {
    return rawDisplay;
  }
  if (fullFromParts) {
    return fullFromParts;
  }
  if (rawDisplay) {
    return formatEmailToName(rawDisplay);
  }
  return formatEmailToName(email);
}

function createEmptyWorkspace(): WorkspaceData {
  return {
    connected: false,
    userId: '',
    userName: 'Visitante',
    userEmail: '',
    grants: [],
    organizations: [],
    projects: [],
    tasks: [],
    materials: [],
    inventory: [],
    requests: [],
    requestItems: [],
    history: [],
    deliveries: [],
    deliveryItems: [],
    returns: [],
    returnItems: [],
    usageReports: [],
    usageReportItems: [],
    requestBalances: [],
    approvals: [],
    documents: [],
    diagrams: [],
    areas: [],
    warehouses: [],
    members: [],
    profiles: [],
    assignees: [],
    summaries: [],
    roles: [],
    notifications: [],
    errors: [],
    projectMembers: [],
    registeredUsers: [],
    registrationEnabled: Boolean(process.env.SUPABASE_SECRET_KEY),
    adjustments: [],
    adjustmentItems: [],
    transfers: [],
    transferItems: [],
  };
}

function computeUserGrants(params: {
  userId: string;
  platformAdmin: boolean;
  organizations: Row[];
  members: Row[];
  roles: Row[];
  assignments: Row[];
  rolePermissions: Row[];
  permissions: Row[];
}): Grant[] {
  const { userId, platformAdmin, organizations, members, roles, assignments, rolePermissions, permissions } = params;
  if (platformAdmin) {
    return organizations.map(o => ({
      organizationId: String(o.id),
      scope: 'organization',
      projectId: null,
      areaId: null,
      codes: permissions.map(p => String(p.code)),
    }));
  }

  const now = Date.now();
  return assignments
    .filter(a => {
      const member = members.find(
        m => m.id === a.member_id && m.user_id === userId && m.status === 'active'
      );
      return (
        member &&
        member.organization_id === a.organization_id &&
        new Date(String(a.valid_from)).getTime() <= now &&
        (!a.valid_until || new Date(String(a.valid_until)).getTime() > now) &&
        roles.some(r => r.id === a.role_id && r.is_active)
      );
    })
    .map(
      a =>
        ({
          organizationId: String(a.organization_id),
          scope: a.scope_type as Grant['scope'],
          projectId: (a.project_id as string | null) ?? null,
          areaId: (a.area_id as string | null) ?? null,
          codes: rolePermissions
            .filter(rp => rp.role_id === a.role_id)
            .map(rp => permissions.find(p => p.id === rp.permission_id)?.code)
            .filter((c): c is string => Boolean(c)),
        }) satisfies Grant
    );
}

async function fetchShellContext(): Promise<WorkspaceData> {
  const empty = createEmptyWorkspace();
  if (!getSupabaseConfig()) return empty;

  const { client, user } = await requireUser();
  const [
    platform,
    orgsRes,
    projectsRes,
    membersRes,
    profileRes,
    rolesRes,
    assignmentsRes,
    rolePermsRes,
    permsRes,
    notifRes,
    pendingRes,
    alertsRes,
  ] = await Promise.all([
    client.rpc('nexo_is_platform_admin'),
    client.from('organizations').select('id,name,currency_code,materials_enabled').limit(200),
    client.from('projects').select('id,organization_id,area_id,name').is('deleted_at', null).limit(500),
    client.from('organization_members').select('id,organization_id,user_id,status,job_title').eq('user_id', user.id).eq('status', 'active').limit(200),
    client.from('profiles').select('id,display_name,first_name,last_name').eq('id', user.id).limit(1),
    client.from('roles').select('id,organization_id,code,name,is_system,is_active').limit(500),
    client.from('member_role_assignments').select('organization_id,member_id,role_id,scope_type,project_id,area_id,valid_from,valid_until').limit(1000),
    client.from('role_permissions').select('role_id,permission_id').limit(2000),
    client.from('permissions').select('id,code').limit(500),
    client.from('notifications').select('id,organization_id,title,body,action_url,read_at,created_at').order('created_at', { ascending: false }).limit(100),
    client.rpc('get_my_pending_actions'),
    client.rpc('get_system_alerts'),
  ]);

  const organizations = (orgsRes.data ?? []) as Row[];
  const members = (membersRes.data ?? []) as Row[];
  const roles = (rolesRes.data ?? []) as Row[];
  const assignments = (assignmentsRes.data ?? []) as Row[];
  const rolePermissions = (rolePermsRes.data ?? []) as Row[];
  const permissions = (permsRes.data ?? []) as Row[];
  const profile = ((profileRes.data ?? []) as Row[])[0];
  const pendingActions = (pendingRes.data ?? []) as Row[];
  const systemAlerts = (alertsRes.data ?? []) as Row[];
  const platformAdmin = Boolean(platform.data);

  return {
    ...empty,
    connected: true,
    platformAdmin,
    userId: user.id,
    userEmail: user.email ?? '',
    userName: buildBestDisplayName(
      profile,
      user.user_metadata as Record<string, unknown> | undefined,
      user.email
    ),
    organizations,
    projects: (projectsRes.data ?? []) as Row[],
    members,
    profiles: profile ? [profile] : [],
    roles,
    roleAssignments: assignments,
    rolePermissions,
    permissions,
    pendingActions,
    systemAlerts,
    notifications: mergeLiveNotifications((notifRes.data ?? []) as Row[], pendingActions, systemAlerts),
    grants: computeUserGrants({
      userId: user.id,
      platformAdmin,
      organizations,
      members,
      roles,
      assignments,
      rolePermissions,
      permissions,
    }),
  };
}

async function fetchWorkspace(): Promise<WorkspaceData> {
  const empty = createEmptyWorkspace();

  if (!getSupabaseConfig()) return empty;
  const { client, user } = await requireUser();

  const queries = {
    organizations: ['organizations', 'id,name,currency_code,materials_enabled'],
    projects: [
      'projects',
      'id,organization_id,area_id,code,name,description,status_code,priority_code,planned_start_date,planned_end_date,budget,created_by',
    ],
    tasks: [
      'tasks',
      'id,project_id,area_id,title,description,status_code,priority_code,progress,planned_start_at,due_at,completed_at,created_by,acceptance_criteria,evidence_required,weight,responsible_id,start_date,due_date,requires_evidence',
    ],
    taskSubmissions: ['task_submissions', '*'],
    taskEvidence: ['task_evidence', '*'],
    materials: [
      'materials',
      'id,organization_id,sku,name,unit_of_measure,material_kind,minimum_stock,standard_cost',
    ],
    inventory: ['inventory_availability', '*'],
    requests: ['material_requests', '*'],
    requestItems: [
      'material_request_items',
      'id,request_id,material_id,preferred_warehouse_id,quantity_requested,quantity_approved,quantity_reserved,quantity_delivered,unit_cost',
    ],
    history: ['material_request_status_history', '*'],
    deliveries: [
      'material_deliveries',
      'id,organization_id,request_id,warehouse_id,delivered_by_member_id,received_by_member_id,delivery_number,voucher_number,delivered_at,notes,evidence_file_id,created_at,confirmed_at,confirmed_by_member_id,reception_evidence_file_id,requires_confirmation_code,code_expires_at,code_attempts',
    ],
    deliveryItems: ['material_delivery_items', '*'],
    returns: ['material_returns', '*'],
    returnItems: ['material_return_items', '*'],
    usageReports: ['material_usage_reports', '*'],
    usageReportItems: ['material_usage_report_items', '*'],
    requestBalances: ['material_request_item_balances', '*'],
    approvals: [
      'approval_instances',
      'id,organization_id,subject_id,subject_type,project_id,status_code,requested_by_member_id,created_at',
    ],
    documents: [
      'documents',
      'id,organization_id,project_id,file_id,title,document_type,version,created_at',
    ],
    diagrams: ['activity_diagrams', 'id,project_id,name,source,format,version,created_at'],
    areas: ['areas', 'id,organization_id,code,name,description'],
    warehouses: ['warehouses', '*'],
    members: ['organization_members', 'id,organization_id,user_id,status,job_title'],
    profiles: ['profiles', 'id,display_name,first_name,last_name'],
    assignees: ['task_assignees', 'task_id,member_id,assignment_type'],
    projectMembers: [
      'project_members',
      'id,project_id,member_id,project_title,is_project_manager,left_at',
    ],
    summaries: ['project_progress_summary', '*'],
    roles: ['roles', 'id,organization_id,code,name,description,is_system,is_active'],
    notifications: ['notifications', '*'],
    materialPurchases: ['material_purchases', '*'],
    materialPurchaseItems: ['material_purchase_items', '*'],
    adjustments: ['inventory_adjustments', '*'],
    adjustmentItems: ['inventory_adjustment_items', '*'],
    transfers: ['warehouse_transfers', '*'],
    transferItems: ['warehouse_transfer_items', '*'],
  } as const;

  const result: WorkspaceData = {
    ...empty,
    connected: true,
    userId: user.id,
    userEmail: user.email ?? '',
    userName: buildBestDisplayName(
      undefined,
      user.user_metadata as Record<string, unknown> | undefined,
      user.email
    ),
  };

  const [
    platform,
    reviewers,
    pending,
    alerts,
    assignments,
    rolePermissions,
    permissions,
  ] = await Promise.all([
    client.rpc('nexo_is_platform_admin'),
    client.rpc('nexo_task_reviewers'),
    client.rpc('get_my_pending_actions'),
    client.rpc('get_system_alerts'),
    client.from('member_role_assignments').select('*').limit(2000),
    client.from('role_permissions').select('role_id,permission_id').limit(2000),
    client.from('permissions').select('id,code,name,module,description').limit(500),
    ...Object.entries(queries).map(async ([key, [table, columns]]) => {
      let query = client.from(table).select(columns).limit(500);
      if (table === 'notifications')
        query = query.order('created_at', { ascending: false }).limit(100);
      if (table === 'material_purchases')
        query = query.order('created_at', { ascending: false }).limit(500);
      if (table === 'material_deliveries')
        query = query.order('delivered_at', { ascending: false }).limit(500);
      if (table === 'material_returns')
        query = query.order('returned_at', { ascending: false }).limit(500);
      if (table === 'material_usage_reports')
        query = query.order('reported_at', { ascending: false }).limit(500);
      if (table === 'inventory_adjustments')
        query = query.order('created_at', { ascending: false }).limit(500);
      if (table === 'warehouse_transfers')
        query = query.order('created_at', { ascending: false }).limit(500);
      if (
        [
          'projects',
          'tasks',
          'materials',
          'material_requests',
          'documents',
          'activity_diagrams',
          'areas',
        ].includes(table)
      ) {
        query = query.is('deleted_at', null);
      }

      const completeInventory = ['materials', 'inventory_availability', 'warehouses'].includes(
        table
      );
      if (completeInventory) {
        query =
          table === 'inventory_availability'
            ? query.order('material_id').order('warehouse_id')
            : query.order('id');
      }

      const response = await query;
      let data: unknown = response.data;
      let error = response.error;

      if (completeInventory && !error) {
        const all = [...((response.data ?? []) as unknown as Row[])];
        let offset = all.length;
        while (offset > 0 && offset % 500 === 0) {
          const page = await query.range(offset, offset + 499);
          if (page.error) {
            error = page.error;
            break;
          }
          all.push(...((page.data ?? []) as unknown as Row[]));
          if (!page.data?.length || page.data.length < 500) break;
          offset += page.data.length;
        }
        data = all;
      }

      if (table === 'tasks' && error?.code === '42703') {
        const fallback = await client
          .from('tasks')
          .select(columns.replace(',evidence_required', ''))
          .is('deleted_at', null)
          .limit(500);
        data = fallback.data;
        error = fallback.error;
      }
      if (table === 'profiles' && error?.code === '42703') {
        const fallback = await client.from('profiles').select('id,display_name').limit(500);
        data = fallback.data;
        error = fallback.error;
      }
      if (table === 'organizations' && error?.code === '42703') {
        const fallback = await client
          .from('organizations')
          .select('id,name,currency_code')
          .limit(500);
        data = fallback.data;
        error = fallback.error;
      }
      if (
        [
          'material_purchases',
          'material_purchase_items',
          'inventory_adjustments',
          'inventory_adjustment_items',
          'warehouse_transfers',
          'warehouse_transfer_items',
        ].includes(table) &&
        error?.code === '42P01'
      ) {
        data = [];
        error = null;
      }

      if (error) result.errors.push(key);
      else (result as unknown as Record<string, unknown>)[key] = data as unknown as Row[];
    }),
  ]);

  result.platformAdmin = Boolean(platform.data);
  result.taskReviewers = reviewers.data ?? [];
  result.pendingActions = (pending.data ?? []) as Row[];
  result.systemAlerts = (alerts.data ?? []) as Row[];

  // Enriquecer perfiles con nombre completo si tienen first_name + last_name
  result.profiles = result.profiles.map(p => {
    const full = [String(p.first_name ?? '').trim(), String(p.last_name ?? '').trim()]
      .filter(Boolean)
      .join(' ')
      .trim();
    const currentDisplay = String(p.display_name ?? '').trim();
    return {
      ...p,
      display_name: full && (!currentDisplay || !currentDisplay.includes(' ')) ? full : currentDisplay || full || 'Miembro',
    };
  });

  const profile = result.profiles.find(p => p.id === user.id);
  result.userName = buildBestDisplayName(
    profile,
    user.user_metadata as Record<string, unknown> | undefined,
    user.email
  );

  result.notifications = mergeLiveNotifications(
    result.notifications,
    result.pendingActions,
    result.systemAlerts
  );

  if (assignments.error || rolePermissions.error || permissions.error)
    result.errors.push('permissions');
  result.permissions = permissions.data ?? [];
  result.rolePermissions = rolePermissions.data ?? [];
  result.roleAssignments = assignments.data ?? [];

  result.grants = computeUserGrants({
    userId: user.id,
    platformAdmin: result.platformAdmin,
    organizations: result.organizations,
    members: result.members,
    roles: result.roles,
    assignments: result.roleAssignments,
    rolePermissions: result.rolePermissions,
    permissions: result.permissions,
  });

  await Promise.all(
    result.organizations.map(async organization => {
      const { data: members, error } = await client.rpc('nexo_list_members', {
        p_organization_id: organization.id,
      });
      if (!error && members) {
        result.registeredUsers.push(...(members as Row[]));
      } else {
        const orgProjects = result.projects.filter(p => p.organization_id === organization.id);
        const projectResponses = await Promise.all(
          orgProjects.map(project =>
            client.rpc('nexo_list_project_users', { p_project_id: project.id })
          )
        );
        for (const response of projectResponses) {
          if (!response.error && response.data) {
            for (const member of response.data as Row[]) {
              if (!result.registeredUsers.some(m => m.id === member.id)) {
                result.registeredUsers.push(member);
              }
            }
          }
        }
      }
    })
  );

  // Si en registeredUsers viene un display_name más completo para el usuario actual, aprovecharlo
  const selfRegistered = result.registeredUsers.find(u => u.user_id === user.id);
  if (
    selfRegistered?.display_name &&
    String(selfRegistered.display_name).includes(' ') &&
    !result.userName.includes(' ')
  ) {
    result.userName = String(selfRegistered.display_name);
  }

  return result;
}

async function fetchSystemContext(): Promise<WorkspaceData & { platformUsers: Array<{ id: string; display_name: string; email: string }> }> {
  const shell = await loadShellContext();
  if (!shell.connected || !shell.platformAdmin) {
    return { ...shell, platformUsers: [] };
  }
  const { client } = await requireUser();
  const [projectsRes, membersRes, profilesRes, projectMembersRes, usersRes] = await Promise.all([
    client
      .from('projects')
      .select('id,organization_id,area_id,code,name,status_code')
      .is('deleted_at', null)
      .limit(500),
    client
      .from('organization_members')
      .select('id,organization_id,user_id,status,job_title')
      .limit(1000),
    client.from('profiles').select('id,display_name,first_name,last_name').limit(1000),
    client
      .from('project_members')
      .select('id,project_id,member_id,project_title,is_project_manager,left_at')
      .limit(2000),
    client.rpc('nexo_platform_users'),
  ]);

  return {
    ...shell,
    projects: (projectsRes.data ?? shell.projects) as Row[],
    members: (membersRes.data ?? shell.members) as Row[],
    profiles: (profilesRes.data ?? shell.profiles) as Row[],
    projectMembers: (projectMembersRes.data ?? []) as Row[],
    platformUsers: (usersRes.data ?? []) as Array<{ id: string; display_name: string; email: string }>,
  };
}

async function fetchScheduleContext(): Promise<WorkspaceData> {
  const shell = await loadShellContext();
  if (!shell.connected) return shell;
  const { client } = await requireUser();
  const [projectsRes, tasksRes, membersRes, profilesRes] = await Promise.all([
    client
      .from('projects')
      .select('id,organization_id,area_id,code,name,status_code,planned_start_date,planned_end_date')
      .is('deleted_at', null)
      .limit(500),
    client
      .from('tasks')
      .select('id,project_id,area_id,title,description,status_code,priority_code,progress,planned_start_at,due_at,start_date,due_date,responsible_id,weight')
      .is('deleted_at', null)
      .limit(1000),
    client
      .from('organization_members')
      .select('id,organization_id,user_id,status,job_title')
      .limit(1000),
    client.from('profiles').select('id,display_name,first_name,last_name').limit(1000),
  ]);

  return {
    ...shell,
    projects: (projectsRes.data ?? shell.projects) as Row[],
    tasks: (tasksRes.data ?? []) as Row[],
    members: (membersRes.data ?? shell.members) as Row[],
    profiles: (profilesRes.data ?? shell.profiles) as Row[],
  };
}

async function fetchPurchasesContext(): Promise<WorkspaceData> {
  const shell = await loadShellContext();
  if (!shell.connected) return shell;
  const { client } = await requireUser();
  const [materialsRes, warehousesRes, purchasesRes, purchaseItemsRes] = await Promise.all([
    client.from('materials').select('id,organization_id,sku,name,unit_of_measure,material_kind,minimum_stock,standard_cost').is('deleted_at', null).order('id').limit(2000),
    client.from('warehouses').select('*').order('id').limit(500),
    client.from('material_purchases').select('*').order('created_at', { ascending: false }).limit(500),
    client.from('material_purchase_items').select('*').limit(1000),
  ]);

  return {
    ...shell,
    materials: (materialsRes.data ?? []) as Row[],
    warehouses: (warehousesRes.data ?? []) as Row[],
    materialPurchases: (purchasesRes.data ?? []) as Row[],
    materialPurchaseItems: (purchaseItemsRes.data ?? []) as Row[],
  };
}

async function fetchReturnsContext(): Promise<WorkspaceData> {
  const shell = await loadShellContext();
  if (!shell.connected) return shell;
  const { client } = await requireUser();
  const [materialsRes, warehousesRes, requestsRes, returnsRes, returnItemsRes, membersRes, profilesRes] = await Promise.all([
    client.from('materials').select('id,organization_id,sku,name,unit_of_measure,material_kind,minimum_stock,standard_cost').is('deleted_at', null).order('id').limit(2000),
    client.from('warehouses').select('*').order('id').limit(500),
    client.from('material_requests').select('id,organization_id,project_id,task_id,request_number,status_code').is('deleted_at', null).limit(500),
    client.from('material_returns').select('*').order('returned_at', { ascending: false }).limit(500),
    client.from('material_return_items').select('*').limit(1000),
    client.from('organization_members').select('id,organization_id,user_id,status,job_title').limit(1000),
    client.from('profiles').select('id,display_name,first_name,last_name').limit(1000),
  ]);

  return {
    ...shell,
    materials: (materialsRes.data ?? []) as Row[],
    warehouses: (warehousesRes.data ?? []) as Row[],
    requests: (requestsRes.data ?? []) as Row[],
    returns: (returnsRes.data ?? []) as Row[],
    returnItems: (returnItemsRes.data ?? []) as Row[],
    members: (membersRes.data ?? shell.members) as Row[],
    profiles: (profilesRes.data ?? shell.profiles) as Row[],
  };
}

async function fetchAdjustmentsContext(): Promise<WorkspaceData> {
  const shell = await loadShellContext();
  if (!shell.connected) return shell;
  const { client } = await requireUser();
  const [materialsRes, warehousesRes, inventoryRes, adjustmentsRes, adjustmentItemsRes, transfersRes, transferItemsRes, membersRes, profilesRes] = await Promise.all([
    client.from('materials').select('id,organization_id,sku,name,unit_of_measure,material_kind,minimum_stock,standard_cost').is('deleted_at', null).order('id').limit(2000),
    client.from('warehouses').select('*').order('id').limit(500),
    client.from('inventory_availability').select('*').order('material_id').order('warehouse_id').limit(2000),
    client.from('inventory_adjustments').select('*').order('created_at', { ascending: false }).limit(500),
    client.from('inventory_adjustment_items').select('*').limit(1000),
    client.from('warehouse_transfers').select('*').order('created_at', { ascending: false }).limit(500),
    client.from('warehouse_transfer_items').select('*').limit(1000),
    client.from('organization_members').select('id,organization_id,user_id,status,job_title').limit(1000),
    client.from('profiles').select('id,display_name,first_name,last_name').limit(1000),
  ]);

  return {
    ...shell,
    materials: (materialsRes.data ?? []) as Row[],
    warehouses: (warehousesRes.data ?? []) as Row[],
    inventory: (inventoryRes.data ?? []) as Row[],
    adjustments: (adjustmentsRes.data ?? []) as Row[],
    adjustmentItems: (adjustmentItemsRes.data ?? []) as Row[],
    transfers: (transfersRes.data ?? []) as Row[],
    transferItems: (transferItemsRes.data ?? []) as Row[],
    members: (membersRes.data ?? shell.members) as Row[],
    profiles: (profilesRes.data ?? shell.profiles) as Row[],
  };
}

export const loadShellContext = cache(fetchShellContext);
export const loadSystemContext = cache(fetchSystemContext);
export const loadScheduleContext = cache(fetchScheduleContext);
export const loadPurchasesContext = cache(fetchPurchasesContext);
export const loadReturnsContext = cache(fetchReturnsContext);
export const loadAdjustmentsContext = cache(fetchAdjustmentsContext);
export const loadWorkspace = cache(fetchWorkspace);
