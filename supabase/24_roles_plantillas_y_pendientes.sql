-- 24_roles_plantillas_y_pendientes.sql
-- Fase 1: Módulo de materiales opcional, permisos nuevos, plantillas de roles y Mis pendientes

-- 1. Flag para habilitar/deshabilitar módulo de materiales por organización
alter table public.organizations add column if not exists materials_enabled boolean not null default true;

-- 2. Permisos nuevos para el flujo ampliado de compras, devoluciones, ajustes y presupuestos
insert into public.permissions (code, module, name, description) values
  ('task.review', 'tasks', 'Revisar entregas', 'Revisa técnicamente entregas de tareas y avances reportados'),
  ('material.purchase', 'materials', 'Registrar compras', 'Registra compras e ingresos de materiales con comprobante'),
  ('material.purchase_approve', 'materials', 'Verificar compras', 'Verifica y aprueba o rechaza compras de materiales y comprobantes'),
  ('material.return_verify', 'materials', 'Verificar devoluciones', 'Verifica físicamente devoluciones de materiales en almacén'),
  ('material.adjust', 'materials', 'Registrar ajustes y traslados', 'Registra ajustes de inventario y traslados entre almacenes'),
  ('material.adjust_approve', 'materials', 'Aprobar ajustes y traslados', 'Aprueba o rechaza ajustes de inventario y traslados de almacén'),
  ('budget.request', 'projects', 'Solicitar ampliación presupuestal', 'Solicita ampliaciones de presupuesto para proyectos')
on conflict (code) do update set
  module = excluded.module,
  name = excluded.name,
  description = excluded.description;

-- 3. Plantillas de roles en organizaciones existentes
-- Asegurar que existan los 5 roles predefinidos en todas las organizaciones:
-- admin, project_manager, supervisor, member (colaborador), warehouse_manager (almacenero)

-- A) Rol Supervisor
insert into public.roles (organization_id, code, name, description, is_system)
select o.id, 'supervisor', 'Supervisor', 'Revisión técnica de entregas, inspecciones de calidad y consumos', true
from public.organizations o
where not exists (
  select 1 from public.roles r where r.organization_id = o.id and r.code = 'supervisor'
);

-- B) Rol Almacenero (warehouse_manager) si no existía material_manager
insert into public.roles (organization_id, code, name, description, is_system)
select o.id, 'warehouse_manager', 'Almacenero', 'Gestión de existencias, recepción de compras, reservas y entregas', true
from public.organizations o
where not exists (
  select 1 from public.roles r where r.organization_id = o.id and r.code in ('warehouse_manager', 'material_manager')
);

-- Asignar permisos a las plantillas:
-- Admin: todos los permisos
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
cross join public.permissions p
where r.code = 'admin'
on conflict do nothing;

-- Supervisor: task.view, task.review, report.view, document.view
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in ('task.view', 'task.review', 'report.view', 'document.view', 'diagram.view')
where r.code = 'supervisor'
on conflict do nothing;

-- Project Manager: gestión de proyecto, tareas, aprobación de compras/materiales y reportes
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'organization.view', 'area.view', 'project.view', 'project.manage', 'project.create',
  'task.view', 'task.create', 'task.manage', 'task.review',
  'material.view', 'material.request', 'material.approve', 'material.purchase_approve', 'budget.request',
  'document.view', 'document.manage', 'diagram.view', 'diagram.manage', 'report.view', 'report.export'
)
where r.code = 'project_manager'
on conflict do nothing;

-- Almacenero (warehouse_manager y material_manager):
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'material.view', 'material.manage_catalog', 'material.manage_stock',
  'material.purchase', 'material.return_verify', 'material.adjust',
  'report.view'
)
where r.code in ('warehouse_manager', 'material_manager')
on conflict do nothing;

-- Colaborador (member):
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code in (
  'organization.view', 'project.view', 'task.view', 'task.update_own',
  'material.view', 'material.request', 'document.view', 'diagram.view'
)
where r.code = 'member'
on conflict do nothing;

-- 4. Actualizar bootstrap_organization para incluir las 5 plantillas en organizaciones nuevas
create or replace function private.bootstrap_organization(p_name text, p_slug text, p_owner_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org_id uuid;
  v_member_id uuid;
  v_role record;
begin
  if p_owner_user_id is null or not exists (select 1 from public.profiles where id = p_owner_user_id) then
    raise exception 'El propietario debe existir en profiles';
  end if;

  insert into public.organizations(name, slug, created_by, materials_enabled)
  values (trim(p_name), lower(trim(p_slug)), p_owner_user_id, true)
  returning id into v_org_id;

  insert into public.organization_members(organization_id, user_id, status, joined_at)
  values (v_org_id, p_owner_user_id, 'active', now()) returning id into v_member_id;

  for v_role in select * from (values
    ('admin', 'Administrador', 'Control completo de la organización'),
    ('project_manager', 'Jefe de proyecto', 'Gestión de proyectos, tareas y aprobaciones'),
    ('supervisor', 'Supervisor', 'Revisión técnica de entregas, calidad e inspecciones'),
    ('member', 'Colaborador', 'Ejecución de tareas y solicitudes operativas'),
    ('warehouse_manager', 'Almacenero', 'Gestión de existencias, compras y almacenes'),
    ('area_manager', 'Jefe de área', 'Gestión dentro de su área'),
    ('auditor', 'Auditor', 'Consulta y auditoría sin edición')
  ) as x(code, name, description)
  loop
    insert into public.roles(organization_id, code, name, description, is_system)
    values (v_org_id, v_role.code, v_role.name, v_role.description, true);
  end loop;

  -- Permisos admin
  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r cross join public.permissions p
  where r.organization_id = v_org_id and r.code = 'admin'
  on conflict do nothing;

  -- Permisos jefe de proyecto
  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r join public.permissions p on p.code = any(array[
    'organization.view','area.view','project.view','project.manage','project.create',
    'task.view','task.create','task.manage','task.review',
    'material.view','material.request','material.approve','material.purchase_approve','budget.request',
    'approval.view','document.view','document.manage','diagram.view','diagram.manage','report.view','report.export'
  ]) where r.organization_id = v_org_id and r.code = 'project_manager'
  on conflict do nothing;

  -- Permisos supervisor
  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r join public.permissions p on p.code = any(array[
    'task.view','task.review','report.view','document.view','diagram.view'
  ]) where r.organization_id = v_org_id and r.code = 'supervisor'
  on conflict do nothing;

  -- Permisos colaborador
  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r join public.permissions p on p.code = any(array[
    'organization.view','project.view','task.view','task.update_own',
    'material.view','material.request','document.view','diagram.view'
  ]) where r.organization_id = v_org_id and r.code = 'member'
  on conflict do nothing;

  -- Permisos almacenero
  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r join public.permissions p on p.code = any(array[
    'material.view','material.manage_catalog','material.manage_stock',
    'material.purchase','material.return_verify','material.adjust','report.view'
  ]) where r.organization_id = v_org_id and r.code = 'warehouse_manager'
  on conflict do nothing;

  -- Permisos auditor
  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r join public.permissions p on p.code = any(array[
    'organization.view','project.view','task.view','material.view','report.view','audit.view','document.view'
  ]) where r.organization_id = v_org_id and r.code = 'auditor'
  on conflict do nothing;

  -- Asignar rol admin al propietario
  insert into public.member_role_assignments(organization_id, member_id, role_id, scope_type)
  select v_org_id, v_member_id, r.id, 'organization'
  from public.roles r where r.organization_id = v_org_id and r.code = 'admin';

  return v_org_id;
end;
$$;

-- 5. Helper RPC para alternar el módulo de materiales
create or replace function public.nexo_toggle_materials(p_organization_id uuid, p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = public, private, auth
as $$
begin
  if not (
    private.has_permission(p_organization_id, 'organization.manage', null, null, auth.uid())
    or private.is_platform_admin(auth.uid())
  ) then
    raise exception 'No tienes permiso para modificar la configuración de la organización.';
  end if;

  update public.organizations
  set materials_enabled = p_enabled, updated_at = now()
  where id = p_organization_id;

  return true;
end;
$$;

grant execute on function public.nexo_toggle_materials to authenticated, service_role;

-- 6. RPC Mis pendientes (get_my_pending_actions)
create or replace function public.get_my_pending_actions(p_organization_id uuid default null)
returns table (
  category text,
  entity_type text,
  entity_id uuid,
  title text,
  project_id uuid,
  project_name text,
  waiting_since timestamptz,
  due_at timestamptz,
  severity text,
  link text
)
language plpgsql
security definer
set search_path = public, private, auth
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    return;
  end if;

  return query
  select
    pending.category,
    pending.entity_type,
    pending.entity_id,
    pending.title,
    pending.project_id,
    pending.project_name,
    pending.waiting_since,
    pending.due_at,
    pending.severity,
    pending.link
  from (
  -- ---------------------------------------------------------------------------
  -- CATEGORÍA 1: POR REVISAR (Entregas de tareas en 'in_review')
  -- Solo para supervisores/jefes autorizados que NO sean el autor de la entrega
  -- ---------------------------------------------------------------------------
  select
    'review'::text as category,
    'task_submission'::text as entity_type,
    t.id as entity_id,
    ('Revisar entrega: ' || t.title)::text as title,
    t.project_id,
    p.name::text as project_name,
    s.submitted_at as waiting_since,
    t.due_at,
    case
      when s.submitted_at < now() - interval '5 days' then 'critical'
      when s.submitted_at < now() - interval '48 hours' then 'high'
      else 'medium'
    end::text as severity,
    ('/tareas?revision=' || t.id)::text as link
  from public.tasks t
  join public.projects p on p.id = t.project_id and p.deleted_at is null
  join public.organizations o on o.id = p.organization_id and o.deleted_at is null
  join public.task_submissions s on s.task_id = t.id and s.status = 'pending'
  where t.deleted_at is null
    and t.status_code = 'in_review'
    and (p_organization_id is null or p.organization_id = p_organization_id)
    -- Separación de funciones (SoD): el autor de la entrega no puede revisarse a sí mismo
    and s.submitted_by <> v_user_id
    -- El usuario debe tener permiso de revisión en el proyecto
    and (
      private.has_permission(p.organization_id, 'task.review', p.id, t.area_id, v_user_id)
      or private.has_permission(p.organization_id, 'task.manage', p.id, t.area_id, v_user_id)
      or exists (
        select 1 from public.task_assignees ta
        join public.organization_members om on om.id = ta.member_id
        where ta.task_id = t.id and ta.assignment_type = 'reviewer' and om.user_id = v_user_id and om.status = 'active'
      )
    )

  union all

  -- ---------------------------------------------------------------------------
  -- CATEGORÍA 2: POR APROBAR
  -- Solicitudes de materiales pendientes (SoD: no ser el solicitante)
  -- ---------------------------------------------------------------------------
  select
    'approve'::text as category,
    'material_request'::text as entity_type,
    r.id as entity_id,
    ('Aprobar solicitud: ' || r.request_number)::text as title,
    r.project_id,
    coalesce(p.name, 'Uso general')::text as project_name,
    r.created_at as waiting_since,
    r.needed_at::timestamptz as due_at,
    'high'::text as severity,
    ('/solicitudes?id=' || r.id)::text as link
  from public.material_requests r
  left join public.projects p on p.id = r.project_id
  join public.organizations o on o.id = r.organization_id and o.deleted_at is null
  where r.deleted_at is null
    and r.status_code = 'pending'
    and o.materials_enabled = true
    and (p_organization_id is null or r.organization_id = p_organization_id)
    -- SoD: El solicitante no aprueba su propia solicitud
    and not exists (
      select 1 from public.organization_members m
      where m.id = r.requested_by_member_id and m.user_id = v_user_id
    )
    and (
      private.has_permission(r.organization_id, 'material.approve', r.project_id, p.area_id, v_user_id)
      or private.is_platform_admin(v_user_id)
    )

  union all

  -- Solicitudes de presupuesto pendientes (SoD: no ser el solicitante)
  select
    'approve'::text as category,
    'budget_request'::text as entity_type,
    br.id as entity_id,
    ('Ampliación de presupuesto: ' || p.name)::text as title,
    br.project_id,
    p.name::text as project_name,
    br.created_at as waiting_since,
    null::timestamptz as due_at,
    'high'::text as severity,
    ('/materiales?proyecto=' || br.project_id)::text as link
  from public.project_budget_requests br
  join public.projects p on p.id = br.project_id and p.deleted_at is null
  join public.organizations o on o.id = br.organization_id and o.deleted_at is null
  where br.status = 'pending'
    and (p_organization_id is null or br.organization_id = p_organization_id)
    and br.requested_by <> v_user_id
    and (
      private.has_permission(br.organization_id, 'project.manage_budget', br.project_id, p.area_id, v_user_id)
      or private.is_platform_admin(v_user_id)
    )

  union all

  -- Documentos pendientes de revisión
  select
    'approve'::text as category,
    'document'::text as entity_type,
    d.id as entity_id,
    ('Revisar documento: ' || d.title)::text as title,
    d.project_id,
    p.name::text as project_name,
    d.created_at as waiting_since,
    null::timestamptz as due_at,
    'medium'::text as severity,
    ('/documentos?id=' || d.id)::text as link
  from public.document_library d
  join public.projects p on p.id = d.project_id and p.deleted_at is null
  where d.status = 'pending'
    and (p_organization_id is null or d.organization_id = p_organization_id)
    and d.created_by <> v_user_id
    and (
      private.has_permission(d.organization_id, 'document.manage', d.project_id, d.area_id, v_user_id)
      or private.is_platform_admin(v_user_id)
    )

  union all

  -- ---------------------------------------------------------------------------
  -- CATEGORÍA 3: POR HACER (Acciones operativas pendientes del usuario)
  -- Tareas asignadas vencidas o próximas a vencer (≤ 3 días)
  -- ---------------------------------------------------------------------------
  select
    'action'::text as category,
    'task'::text as entity_type,
    t.id as entity_id,
    t.title::text as title,
    t.project_id,
    p.name::text as project_name,
    t.created_at as waiting_since,
    t.due_at,
    case
      when t.due_at < now() then 'critical'
      when t.due_at <= now() + interval '3 days' then 'high'
      else 'medium'
    end::text as severity,
    ('/tareas?id=' || t.id)::text as link
  from public.tasks t
  join public.projects p on p.id = t.project_id and p.deleted_at is null
  join public.task_assignees ta on ta.task_id = t.id and ta.assignment_type = 'responsible'
  join public.organization_members om on om.id = ta.member_id and om.user_id = v_user_id and om.status = 'active'
  where t.deleted_at is null
    and t.status_code in ('pending', 'in_progress')
    and (p_organization_id is null or p.organization_id = p_organization_id)
    and (t.due_at is not null and t.due_at <= now() + interval '3 days')

  union all

  -- Entregas de materiales pendientes de confirmación con código por el solicitante
  select
    'action'::text as category,
    'material_delivery'::text as entity_type,
    d.id as entity_id,
    ('Confirmar recepción: ' || coalesce(d.delivery_number, 'Entrega en almacén'))::text as title,
    r.project_id,
    coalesce(p.name, 'Uso general')::text as project_name,
    d.delivered_at as waiting_since,
    (d.delivered_at + interval '72 hours') as due_at,
    'high'::text as severity,
    ('/solicitudes?id=' || r.id)::text as link
  from public.material_deliveries d
  join public.material_requests r on r.id = d.request_id and r.deleted_at is null
  left join public.projects p on p.id = r.project_id
  join public.organizations o on o.id = d.organization_id and o.deleted_at is null
  join public.organization_members om on om.id = r.requested_by_member_id and om.user_id = v_user_id and om.status = 'active'
  where d.confirmed_at is null
    and o.materials_enabled = true
    and (p_organization_id is null or d.organization_id = p_organization_id)

  union all

  -- ---------------------------------------------------------------------------
  -- CATEGORÍA 4: BLOQUEADAS / CON CORRECCIÓN (Esperan al creador para subsanar)
  -- ---------------------------------------------------------------------------
  -- Tareas con corrección solicitada
  select
    'correction'::text as category,
    'task'::text as entity_type,
    t.id as entity_id,
    ('Corregir entrega: ' || t.title)::text as title,
    t.project_id,
    p.name::text as project_name,
    t.updated_at as waiting_since,
    t.due_at,
    'high'::text as severity,
    ('/tareas?id=' || t.id)::text as link
  from public.tasks t
  join public.projects p on p.id = t.project_id and p.deleted_at is null
  join public.task_assignees ta on ta.task_id = t.id and ta.assignment_type = 'responsible'
  join public.organization_members om on om.id = ta.member_id and om.user_id = v_user_id and om.status = 'active'
  where t.deleted_at is null
    and t.status_code = 'needs_changes'
    and (p_organization_id is null or p.organization_id = p_organization_id)

  union all

  -- Solicitudes de materiales devueltas con corrección
  select
    'correction'::text as category,
    'material_request'::text as entity_type,
    r.id as entity_id,
    ('Subsanar pedido: ' || r.request_number)::text as title,
    r.project_id,
    coalesce(p.name, 'Uso general')::text as project_name,
    r.updated_at as waiting_since,
    null::timestamptz as due_at,
    'high'::text as severity,
    ('/solicitudes?id=' || r.id)::text as link
  from public.material_requests r
  left join public.projects p on p.id = r.project_id
  join public.organizations o on o.id = r.organization_id and o.deleted_at is null
  join public.organization_members om on om.id = r.requested_by_member_id and om.user_id = v_user_id and om.status = 'active'
  where r.deleted_at is null
    and r.status_code = 'needs_changes'
    and o.materials_enabled = true
    and (p_organization_id is null or r.organization_id = p_organization_id)
  ) pending
  order by
    case pending.severity
      when 'critical' then 1
      when 'high' then 2
      when 'medium' then 3
      else 4
    end,
    pending.waiting_since asc;
end;
$$;

grant execute on function public.get_my_pending_actions to authenticated, service_role;
