-- =============================================================================
-- FASE 7: AJUSTES DE INVENTARIO Y TRASLADOS ENTRE ALMACENES
-- Migración 30: Ajustes con motivo y evidencia obligatoria para mermas/pérdidas,
-- aprobación con separación de funciones (SoD), stock nunca negativo,
-- y traslados con estado "en tránsito" y vales TR-YYYY-NNNNNN.
-- =============================================================================

begin;

-- 1. Contador correlativo para Ajustes de Inventario (AJ-YYYY-NNNNNN)
create table if not exists public.inventory_adjustment_counters (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  last_number integer not null default 0 check (last_number >= 0),
  created_at timestamptz not null default now(),
  primary key (organization_id, year)
);

alter table public.inventory_adjustment_counters enable row level security;

drop policy if exists "adjustment_counters_select" on public.inventory_adjustment_counters;
create policy "adjustment_counters_select" on public.inventory_adjustment_counters
  for select to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = auth.uid() and status = 'active'
    )
  );

create or replace function private.nexo_next_adjustment_number(p_org_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from now())::integer;
  v_next integer;
begin
  insert into public.inventory_adjustment_counters (organization_id, year, last_number)
  values (p_org_id, v_year, 1)
  on conflict (organization_id, year)
  do update set last_number = public.inventory_adjustment_counters.last_number + 1
  returning last_number into v_next;

  return 'AJ-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$$;

-- 2. Tabla de Ajustes de Inventario (inventory_adjustments)
create table if not exists public.inventory_adjustments (
  id uuid primary key default extensions.gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  adjustment_number text unique not null,
  reason text not null check (reason in ('physical_count', 'damage', 'loss', 'expiry', 'error_correction', 'return_damage')),
  notes text,
  evidence_file_path text,
  evidence_file_sha256 text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_by_member_id uuid not null references public.organization_members(id) on delete restrict,
  approved_by_member_id uuid references public.organization_members(id) on delete set null,
  approved_at timestamptz,
  rejection_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.inventory_adjustments enable row level security;

drop policy if exists "adjustments_org_access" on public.inventory_adjustments;
create policy "adjustments_org_access" on public.inventory_adjustments
  for all to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = auth.uid() and status = 'active'
    )
  );

-- 3. Detalle de Ajustes (inventory_adjustment_items)
create table if not exists public.inventory_adjustment_items (
  id uuid primary key default extensions.gen_random_uuid(),
  adjustment_id uuid not null references public.inventory_adjustments(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete restrict,
  qty_current numeric(18,4) not null default 0,
  qty_delta numeric(18,4) not null check (qty_delta <> 0),
  qty_resulting numeric(18,4) not null check (qty_resulting >= 0),
  unit_cost numeric(18,4) not null default 0,
  notes text,
  unique (adjustment_id, material_id)
);

alter table public.inventory_adjustment_items enable row level security;

drop policy if exists "adjustment_items_org_access" on public.inventory_adjustment_items;
create policy "adjustment_items_org_access" on public.inventory_adjustment_items
  for all to authenticated
  using (
    adjustment_id in (
      select id from public.inventory_adjustments
      where organization_id in (
        select organization_id from public.organization_members
        where user_id = auth.uid() and status = 'active'
      )
    )
  );

-- 4. Contador correlativo para Traslados (TR-YYYY-NNNNNN)
create table if not exists public.transfer_counters (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  last_number integer not null default 0 check (last_number >= 0),
  created_at timestamptz not null default now(),
  primary key (organization_id, year)
);

alter table public.transfer_counters enable row level security;

drop policy if exists "transfer_counters_select" on public.transfer_counters;
create policy "transfer_counters_select" on public.transfer_counters
  for select to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = auth.uid() and status = 'active'
    )
  );

create or replace function private.nexo_next_transfer_number(p_org_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from now())::integer;
  v_next integer;
begin
  insert into public.transfer_counters (organization_id, year, last_number)
  values (p_org_id, v_year, 1)
  on conflict (organization_id, year)
  do update set last_number = public.transfer_counters.last_number + 1
  returning last_number into v_next;

  return 'TR-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$$;

-- 5. Tabla de Traslados (warehouse_transfers)
create table if not exists public.warehouse_transfers (
  id uuid primary key default extensions.gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  transfer_number text unique not null,
  source_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  target_warehouse_id uuid not null references public.warehouses(id) on delete restrict,
  status text not null default 'requested' check (status in ('requested', 'approved', 'rejected', 'in_transit', 'received', 'with_discrepancy', 'closed')),
  requested_by_member_id uuid not null references public.organization_members(id) on delete restrict,
  approved_by_member_id uuid references public.organization_members(id) on delete set null,
  approved_at timestamptz,
  dispatched_by_member_id uuid references public.organization_members(id) on delete set null,
  dispatched_at timestamptz,
  received_by_member_id uuid references public.organization_members(id) on delete set null,
  received_at timestamptz,
  notes text,
  rejection_reason text,
  discrepancy_adjustment_id uuid references public.inventory_adjustments(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (source_warehouse_id <> target_warehouse_id)
);

alter table public.warehouse_transfers enable row level security;

drop policy if exists "transfers_org_access" on public.warehouse_transfers;
create policy "transfers_org_access" on public.warehouse_transfers
  for all to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = auth.uid() and status = 'active'
    )
  );

-- 6. Detalle de Traslados (warehouse_transfer_items)
create table if not exists public.warehouse_transfer_items (
  id uuid primary key default extensions.gen_random_uuid(),
  transfer_id uuid not null references public.warehouse_transfers(id) on delete cascade,
  material_id uuid not null references public.materials(id) on delete restrict,
  qty_requested numeric(18,4) not null check (qty_requested > 0),
  qty_dispatched numeric(18,4) not null default 0 check (qty_dispatched >= 0),
  qty_received numeric(18,4) not null default 0 check (qty_received >= 0),
  qty_discrepancy numeric(18,4) not null default 0,
  notes text,
  unique (transfer_id, material_id)
);

alter table public.warehouse_transfer_items enable row level security;

drop policy if exists "transfer_items_org_access" on public.warehouse_transfer_items;
create policy "transfer_items_org_access" on public.warehouse_transfer_items
  for all to authenticated
  using (
    transfer_id in (
      select id from public.warehouse_transfers
      where organization_id in (
        select organization_id from public.organization_members
        where user_id = auth.uid() and status = 'active'
      )
    )
  );

-- 7. Bucket de almacenamiento para evidencias de ajuste
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'adjustment-evidence',
  'adjustment-evidence',
  false,
  20971520, -- 20 MB
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

drop policy if exists "adjustment_evidence_read" on storage.objects;
create policy "adjustment_evidence_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'adjustment-evidence');

drop policy if exists "adjustment_evidence_insert" on storage.objects;
create policy "adjustment_evidence_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'adjustment-evidence');

-- Asignar permiso material.adjust_approve al rol project_manager en todas las organizaciones existentes
insert into public.role_permissions (role_id, permission_id)
select r.id, p.id
from public.roles r
join public.permissions p on p.code = 'material.adjust_approve'
where r.code in ('project_manager', 'admin')
on conflict do nothing;

-- Actualizar bootstrap_organization para incluir material.adjust_approve en project_manager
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

  -- Permisos jefe de proyecto (incluye material.adjust_approve)
  insert into public.role_permissions(role_id, permission_id)
  select r.id, p.id
  from public.roles r join public.permissions p on p.code = any(array[
    'organization.view','area.view','project.view','project.manage','project.create',
    'task.view','task.create','task.manage','task.review',
    'material.view','material.request','material.approve','material.purchase_approve','material.adjust_approve','budget.request',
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

-- 8. RPC: nexo_create_adjustment
create or replace function public.nexo_create_adjustment(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_org_id uuid;
  v_warehouse_id uuid;
  v_warehouse public.warehouses%rowtype;
  v_member uuid;
  v_reason text;
  v_notes text;
  v_file_path text;
  v_file_hash text;
  v_adj_num text;
  v_adj_id uuid;
  v_entry jsonb;
  v_mat_id uuid;
  v_delta numeric;
  v_curr numeric;
  v_res numeric;
  v_cost numeric;
begin
  if v_user is null then raise exception 'Debes iniciar sesión.'; end if;
  if p_payload is null then raise exception 'Datos del ajuste requeridos.'; end if;

  v_org_id := nullif(p_payload->>'organization_id', '')::uuid;
  v_warehouse_id := nullif(p_payload->>'warehouse_id', '')::uuid;
  if v_org_id is null or v_warehouse_id is null then
    raise exception 'Organización y almacén son obligatorios.';
  end if;

  select * into v_warehouse
  from public.warehouses
  where id = v_warehouse_id and organization_id = v_org_id;
  if not found then raise exception 'Almacén no encontrado.'; end if;

  v_member := private.current_member_id(v_org_id);
  if v_member is null then raise exception 'No eres miembro activo de esta organización.'; end if;

  if not private.has_permission(v_org_id, 'material.adjust', v_warehouse.project_id)
     and not private.has_permission(v_org_id, 'material.manage_stock', v_warehouse.project_id)
     and not private.has_permission(v_org_id, 'organization.manage') then
    raise exception 'No tienes permiso para registrar ajustes de inventario.';
  end if;

  v_reason := nullif(trim(p_payload->>'reason'), '');
  if v_reason is null or v_reason not in ('physical_count', 'damage', 'loss', 'expiry', 'error_correction', 'return_damage') then
    raise exception 'Motivo de ajuste inválido.';
  end if;

  v_file_path := nullif(trim(p_payload->>'evidence_file_path'), '');
  v_file_hash := nullif(trim(p_payload->>'evidence_file_sha256'), '');

  -- Regla crítica: para damage, loss y expiry, la evidencia fotográfica/documental es obligatoria
  if v_reason in ('damage', 'loss', 'expiry') and v_file_path is null then
    raise exception 'Para mermas, pérdidas o vencimientos es obligatorio adjuntar un archivo de evidencia.';
  end if;

  if p_payload->'items' is null or jsonb_typeof(p_payload->'items') <> 'array' or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'Ingresa al menos un material a ajustar.';
  end if;

  v_adj_num := private.nexo_next_adjustment_number(v_org_id);
  v_notes := nullif(trim(p_payload->>'notes'), '');

  insert into public.inventory_adjustments (
    organization_id, warehouse_id, adjustment_number, reason, notes,
    evidence_file_path, evidence_file_sha256, status, created_by_member_id
  ) values (
    v_org_id, v_warehouse_id, v_adj_num, v_reason, v_notes,
    v_file_path, v_file_hash, 'pending', v_member
  ) returning id into v_adj_id;

  for v_entry in select * from jsonb_array_elements(p_payload->'items') loop
    v_mat_id := nullif(v_entry->>'material_id', '')::uuid;
    v_delta := coalesce(nullif(v_entry->>'qty_delta', '')::numeric, 0);

    if v_mat_id is null or v_delta = 0 then
      raise exception 'Cada ítem debe indicar el material y una variación distinta de cero.';
    end if;

    -- Obtener stock actual
    select coalesce(on_hand, 0) into v_curr
    from public.material_stock
    where material_id = v_mat_id and warehouse_id = v_warehouse_id;
    if v_curr is null then v_curr := 0; end if;

    v_res := v_curr + v_delta;
    -- Regla de integridad: el stock nunca puede ser negativo
    if v_res < 0 then
      raise exception 'El ajuste de variación % dejaría el stock en negativo (stock actual: %, resultante: %).', v_delta, v_curr, v_res;
    end if;

    select coalesce(standard_cost, 0) into v_cost
    from public.materials
    where id = v_mat_id;

    insert into public.inventory_adjustment_items (
      adjustment_id, material_id, qty_current, qty_delta, qty_resulting, unit_cost, notes
    ) values (
      v_adj_id, v_mat_id, v_curr, v_delta, v_res, coalesce(v_cost, 0), nullif(trim(v_entry->>'notes'), '')
    );
  end loop;

  perform public.log_audit_event(
    v_org_id, 'inventory_adjustment', v_adj_id, 'create_adjustment',
    null, 'pending', null,
    jsonb_build_object('adjustment_number', v_adj_num, 'reason', v_reason, 'warehouse_id', v_warehouse_id)
  );

  return jsonb_build_object(
    'id', v_adj_id,
    'adjustment_number', v_adj_num,
    'status', 'pending'
  );
end;
$$;

-- 9. RPC: nexo_decide_adjustment
create or replace function public.nexo_decide_adjustment(
  p_adjustment_id uuid,
  p_decision text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_adj public.inventory_adjustments%rowtype;
  v_warehouse public.warehouses%rowtype;
  v_member uuid;
  v_item public.inventory_adjustment_items%rowtype;
  v_curr numeric;
  v_res numeric;
  v_reason text;
  v_mov_code text;
begin
  if v_user is null then raise exception 'Debes iniciar sesión.'; end if;
  if p_adjustment_id is null then raise exception 'Identificador de ajuste requerido.'; end if;

  select * into v_adj
  from public.inventory_adjustments
  where id = p_adjustment_id
  for update;
  if not found then raise exception 'Ajuste de inventario no encontrado.'; end if;

  if v_adj.status <> 'pending' then
    raise exception 'Este ajuste ya fue procesado (%s).', v_adj.status;
  end if;

  select * into v_warehouse
  from public.warehouses
  where id = v_adj.warehouse_id;

  v_member := private.current_member_id(v_adj.organization_id);
  if v_member is null then raise exception 'No eres miembro activo de esta organización.'; end if;

  -- Separación estricta de funciones (SoD): el aprobador != quien registra el ajuste
  if v_adj.created_by_member_id = v_member and not private.is_platform_admin(v_user) then
    raise exception 'El aprobador debe ser distinto de quien registró el ajuste (SoD).';
  end if;

  if not private.has_permission(v_adj.organization_id, 'material.adjust_approve', v_warehouse.project_id)
     and not private.has_permission(v_adj.organization_id, 'organization.manage') then
    raise exception 'No tienes permiso para aprobar ajustes de inventario.';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decisión inválida. Debe ser approved o rejected.';
  end if;

  if p_decision = 'rejected' then
    v_reason := nullif(trim(p_reason), '');
    if v_reason is null or length(v_reason) < 10 then
      raise exception 'El motivo de rechazo del ajuste debe tener al menos 10 caracteres.';
    end if;

    update public.inventory_adjustments
    set status = 'rejected',
        rejection_reason = v_reason,
        approved_by_member_id = v_member,
        approved_at = now(),
        updated_at = now()
    where id = v_adj.id;

    perform public.log_audit_event(
      v_adj.organization_id, 'inventory_adjustment', v_adj.id, 'reject_adjustment',
      'pending', 'rejected', v_reason,
      jsonb_build_object('adjustment_number', v_adj.adjustment_number)
    );

    return jsonb_build_object('id', v_adj.id, 'status', 'rejected');
  end if;

  -- Aprobación: verificar stock actual y registrar movimientos formales
  for v_item in
    select * from public.inventory_adjustment_items
    where adjustment_id = v_adj.id
  loop
    select coalesce(on_hand, 0) into v_curr
    from public.material_stock
    where material_id = v_item.material_id and warehouse_id = v_adj.warehouse_id
    for update;
    if v_curr is null then v_curr := 0; end if;

    v_res := v_curr + v_item.qty_delta;
    if v_res < 0 then
      raise exception 'El stock actual (%s) no permite aplicar la reducción (%s). Quedaría en negativo.', v_curr, v_item.qty_delta;
    end if;

    v_mov_code := case when v_item.qty_delta > 0 then 'positive_adjustment' else 'negative_adjustment' end;

    insert into public.stock_movements (
      organization_id, material_id, warehouse_id, movement_type_code,
      quantity, quantity_delta, balance_after, reference_type, reference_id,
      project_id, recorded_by, reason
    ) values (
      v_adj.organization_id, v_item.material_id, v_adj.warehouse_id, v_mov_code,
      abs(v_item.qty_delta), 0, 0, 'inventory_adjustment', v_adj.id,
      v_warehouse.project_id, v_user, 'Ajuste de inventario ' || v_adj.adjustment_number || ' (' || v_adj.reason || ')'
    );
  end loop;

  update public.inventory_adjustments
  set status = 'approved',
      approved_by_member_id = v_member,
      approved_at = now(),
      updated_at = now()
  where id = v_adj.id;

  perform public.log_audit_event(
    v_adj.organization_id, 'inventory_adjustment', v_adj.id, 'approve_adjustment',
    'pending', 'approved', null,
    jsonb_build_object('adjustment_number', v_adj.adjustment_number, 'warehouse_id', v_adj.warehouse_id)
  );

  return jsonb_build_object('id', v_adj.id, 'status', 'approved');
end;
$$;

-- 10. RPC: nexo_transfer_flow
create or replace function public.nexo_transfer_flow(p_command text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_transfer public.warehouse_transfers%rowtype;
  v_item public.warehouse_transfer_items%rowtype;
  v_source public.warehouses%rowtype;
  v_target public.warehouses%rowtype;
  v_member uuid;
  v_org_id uuid;
  v_source_wh uuid;
  v_target_wh uuid;
  v_tr_num text;
  v_tr_id uuid;
  v_entry jsonb;
  v_mat_id uuid;
  v_qty numeric;
  v_rec numeric;
  v_curr numeric;
  v_avail numeric;
  v_res numeric;
  v_reason text;
  v_has_diff boolean := false;
  v_discrepancy_adj_id uuid := null;
  v_adj_num text;
begin
  if v_user is null then raise exception 'Debes iniciar sesión.'; end if;
  if p_payload is null or p_command not in ('request', 'decide', 'dispatch', 'receive') then
    raise exception 'Comando de traslado inválido.';
  end if;

  -- ---------------------------------------------------------------------------
  -- REQUEST: Solicitud de traslado entre almacenes
  -- ---------------------------------------------------------------------------
  if p_command = 'request' then
    v_org_id := nullif(p_payload->>'organization_id', '')::uuid;
    v_source_wh := nullif(p_payload->>'source_warehouse_id', '')::uuid;
    v_target_wh := nullif(p_payload->>'target_warehouse_id', '')::uuid;

    if v_org_id is null or v_source_wh is null or v_target_wh is null then
      raise exception 'Organización, almacén origen y almacén destino son obligatorios.';
    end if;

    if v_source_wh = v_target_wh then
      raise exception 'El almacén de origen y destino no pueden ser el mismo.';
    end if;

    select * into v_source from public.warehouses where id = v_source_wh and organization_id = v_org_id;
    select * into v_target from public.warehouses where id = v_target_wh and organization_id = v_org_id;
    if v_source.id is null or v_target.id is null then
      raise exception 'Almacén de origen o destino no encontrado.';
    end if;

    v_member := private.current_member_id(v_org_id);
    if v_member is null then raise exception 'No eres miembro activo de esta organización.'; end if;

    if not private.has_permission(v_org_id, 'material.manage_stock', v_source.project_id)
       and not private.has_permission(v_org_id, 'material.manage_stock', v_target.project_id)
       and not private.has_permission(v_org_id, 'organization.manage') then
      raise exception 'No tienes permiso para solicitar traslados de almacén.';
    end if;

    if p_payload->'items' is null or jsonb_typeof(p_payload->'items') <> 'array' or jsonb_array_length(p_payload->'items') = 0 then
      raise exception 'Ingresa al menos un material a trasladar.';
    end if;

    v_tr_num := private.nexo_next_transfer_number(v_org_id);

    insert into public.warehouse_transfers (
      organization_id, transfer_number, source_warehouse_id, target_warehouse_id,
      status, requested_by_member_id, notes
    ) values (
      v_org_id, v_tr_num, v_source_wh, v_target_wh,
      'requested', v_member, nullif(trim(p_payload->>'notes'), '')
    ) returning id into v_tr_id;

    for v_entry in select * from jsonb_array_elements(p_payload->'items') loop
      v_mat_id := nullif(v_entry->>'material_id', '')::uuid;
      v_qty := coalesce(nullif(v_entry->>'qty_requested', '')::numeric, 0);
      if v_mat_id is null or v_qty <= 0 then
        raise exception 'Cada ítem debe indicar el material y una cantidad mayor a cero.';
      end if;

      insert into public.warehouse_transfer_items (
        transfer_id, material_id, qty_requested, notes
      ) values (
        v_tr_id, v_mat_id, v_qty, nullif(trim(v_entry->>'notes'), '')
      );
    end loop;

    perform public.log_audit_event(
      v_org_id, 'warehouse_transfer', v_tr_id, 'request_transfer',
      null, 'requested', null,
      jsonb_build_object('transfer_number', v_tr_num, 'source_warehouse_id', v_source_wh, 'target_warehouse_id', v_target_wh)
    );

    return jsonb_build_object('id', v_tr_id, 'transfer_number', v_tr_num, 'status', 'requested');
  end if;

  -- ---------------------------------------------------------------------------
  -- Subcomandos sobre un traslado existente
  -- ---------------------------------------------------------------------------
  v_tr_id := nullif(p_payload->>'transfer_id', '')::uuid;
  if v_tr_id is null then raise exception 'Identificador de traslado requerido.'; end if;

  select * into v_transfer
  from public.warehouse_transfers
  where id = v_tr_id
  for update;
  if not found then raise exception 'Traslado no encontrado.'; end if;

  select * into v_source from public.warehouses where id = v_transfer.source_warehouse_id;
  select * into v_target from public.warehouses where id = v_transfer.target_warehouse_id;

  v_member := private.current_member_id(v_transfer.organization_id);
  if v_member is null then raise exception 'No eres miembro activo de esta organización.'; end if;

  -- ---------------------------------------------------------------------------
  -- DECIDE: Aprobación o rechazo con separación de funciones (SoD)
  -- ---------------------------------------------------------------------------
  if p_command = 'decide' then
    if v_transfer.status <> 'requested' then
      raise exception 'Este traslado ya no está en estado solicitado (%s).', v_transfer.status;
    end if;

    -- SoD: El aprobador no puede ser el solicitante
    if v_transfer.requested_by_member_id = v_member and not private.is_platform_admin(v_user) then
      raise exception 'El aprobador debe ser distinto de quien solicitó el traslado (SoD).';
    end if;

    if not private.has_permission(v_transfer.organization_id, 'material.manage_stock', v_source.project_id)
       and not private.has_permission(v_transfer.organization_id, 'material.manage_stock', v_target.project_id)
       and not private.has_permission(v_transfer.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para aprobar traslados.';
    end if;

    if p_payload->>'decision' not in ('approved', 'rejected') then
      raise exception 'Decisión inválida. Debe ser approved o rejected.';
    end if;

    if p_payload->>'decision' = 'rejected' then
      v_reason := nullif(trim(p_payload->>'reason'), '');
      if v_reason is null or length(v_reason) < 10 then
        raise exception 'El motivo de rechazo del traslado debe tener al menos 10 caracteres.';
      end if;

      update public.warehouse_transfers
      set status = 'rejected',
          rejection_reason = v_reason,
          approved_by_member_id = v_member,
          approved_at = now(),
          updated_at = now()
      where id = v_transfer.id;

      perform public.log_audit_event(
        v_transfer.organization_id, 'warehouse_transfer', v_transfer.id, 'reject_transfer',
        'requested', 'rejected', v_reason,
        jsonb_build_object('transfer_number', v_transfer.transfer_number)
      );

      return jsonb_build_object('id', v_transfer.id, 'status', 'rejected');
    end if;

    update public.warehouse_transfers
    set status = 'approved',
        approved_by_member_id = v_member,
        approved_at = now(),
        updated_at = now()
    where id = v_transfer.id;

    perform public.log_audit_event(
      v_transfer.organization_id, 'warehouse_transfer', v_transfer.id, 'approve_transfer',
      'requested', 'approved', null,
      jsonb_build_object('transfer_number', v_transfer.transfer_number)
    );

    return jsonb_build_object('id', v_transfer.id, 'status', 'approved');

  -- ---------------------------------------------------------------------------
  -- DISPATCH: Almacén de origen despacha y el stock entra a "EN TRÁNSITO"
  -- Descuenta del almacén de origen pero NO entra al almacén de destino todavía
  -- ---------------------------------------------------------------------------
  elsif p_command = 'dispatch' then
    if v_transfer.status <> 'approved' then
      raise exception 'Solo se puede despachar un traslado aprobado (estado actual: %s).', v_transfer.status;
    end if;

    if not private.has_permission(v_transfer.organization_id, 'material.manage_stock', v_source.project_id)
       and not private.has_permission(v_transfer.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para despachar desde el almacén de origen.';
    end if;

    for v_item in
      select * from public.warehouse_transfer_items
      where transfer_id = v_transfer.id
      for update
    loop
      v_qty := v_item.qty_requested;

      -- Verificar stock disponible en origen
      select coalesce(on_hand, 0) - coalesce(reserved, 0) into v_avail
      from public.material_stock
      where material_id = v_item.material_id and warehouse_id = v_transfer.source_warehouse_id
      for update;
      if v_avail is null or v_avail < v_qty then
        raise exception 'Stock insuficiente en el almacén de origen para despachar % unidades.', v_qty;
      end if;

      update public.warehouse_transfer_items
      set qty_dispatched = v_qty
      where id = v_item.id;

      -- Movimiento transfer_out: descuenta de origen
      insert into public.stock_movements (
        organization_id, material_id, warehouse_id, movement_type_code,
        quantity, quantity_delta, balance_after, reference_type, reference_id,
        project_id, recorded_by, reason
      ) values (
        v_transfer.organization_id, v_item.material_id, v_transfer.source_warehouse_id, 'transfer_out',
        v_qty, 0, 0, 'warehouse_transfer', v_transfer.id,
        v_source.project_id, v_user, 'Despacho de traslado ' || v_transfer.transfer_number || ' hacia ' || v_target.name
      );
    end loop;

    update public.warehouse_transfers
    set status = 'in_transit',
        dispatched_by_member_id = v_member,
        dispatched_at = now(),
        updated_at = now()
    where id = v_transfer.id;

    perform public.log_audit_event(
      v_transfer.organization_id, 'warehouse_transfer', v_transfer.id, 'dispatch_transfer',
      'approved', 'in_transit', null,
      jsonb_build_object('transfer_number', v_transfer.transfer_number, 'source_warehouse_id', v_transfer.source_warehouse_id)
    );

    return jsonb_build_object('id', v_transfer.id, 'status', 'in_transit');

  -- ---------------------------------------------------------------------------
  -- RECEIVE: Almacén de destino confirma recepción física
  -- Incrementa el stock en destino y detecta discrepancias si difieren
  -- ---------------------------------------------------------------------------
  elsif p_command = 'receive' then
    if v_transfer.status <> 'in_transit' then
      raise exception 'Solo se puede recibir un traslado en tránsito (estado actual: %s).', v_transfer.status;
    end if;

    if not private.has_permission(v_transfer.organization_id, 'material.manage_stock', v_target.project_id)
       and not private.has_permission(v_transfer.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para recibir en el almacén de destino.';
    end if;

    for v_item in
      select * from public.warehouse_transfer_items
      where transfer_id = v_transfer.id
      for update
    loop
      -- Leer cantidad recibida si viene especificada en payload
      if p_payload->'items' is not null and jsonb_typeof(p_payload->'items') = 'array' then
        select coalesce(nullif(x->>'qty_received', '')::numeric, v_item.qty_dispatched) into v_rec
        from jsonb_array_elements(p_payload->'items') x
        where (x->>'item_id')::uuid = v_item.id or (x->>'material_id')::uuid = v_item.material_id
        limit 1;
        if v_rec is null then v_rec := v_item.qty_dispatched; end if;
      else
        v_rec := v_item.qty_dispatched;
      end if;

      if v_rec < 0 then raise exception 'Cantidad recibida no puede ser negativa.'; end if;

      update public.warehouse_transfer_items
      set qty_received = v_rec,
          qty_discrepancy = (v_item.qty_dispatched - v_rec)
      where id = v_item.id;

      if v_rec <> v_item.qty_dispatched then
        v_has_diff := true;
      end if;

      -- Movimiento transfer_in: suma al almacén de destino por lo efectivamente recibido
      if v_rec > 0 then
        insert into public.stock_movements (
          organization_id, material_id, warehouse_id, movement_type_code,
          quantity, quantity_delta, balance_after, reference_type, reference_id,
          project_id, recorded_by, reason
        ) values (
          v_transfer.organization_id, v_item.material_id, v_transfer.target_warehouse_id, 'transfer_in',
          v_rec, 0, 0, 'warehouse_transfer', v_transfer.id,
          v_target.project_id, v_user, 'Recepción de traslado ' || v_transfer.transfer_number || ' desde ' || v_source.name
        );
      end if;
    end loop;

    -- Si hubo discrepancia, crear ajuste automático pendiente de aprobación
    if v_has_diff then
      v_adj_num := private.nexo_next_adjustment_number(v_transfer.organization_id);

      insert into public.inventory_adjustments (
        organization_id, warehouse_id, adjustment_number, reason, notes,
        status, created_by_member_id
      ) values (
        v_transfer.organization_id, v_transfer.target_warehouse_id, v_adj_num, 'loss',
        'Discrepancia detectada en recepción de traslado ' || v_transfer.transfer_number,
        'pending', v_member
      ) returning id into v_discrepancy_adj_id;

      for v_item in
        select * from public.warehouse_transfer_items
        where transfer_id = v_transfer.id and qty_discrepancy <> 0
      loop
        insert into public.inventory_adjustment_items (
          adjustment_id, material_id, qty_current, qty_delta, qty_resulting, unit_cost, notes
        ) values (
          v_discrepancy_adj_id, v_item.material_id, v_item.qty_received, -abs(v_item.qty_discrepancy),
          greatest(0, v_item.qty_received - abs(v_item.qty_discrepancy)), 0,
          'Faltante en traslado ' || v_transfer.transfer_number
        );
      end loop;

      update public.warehouse_transfers
      set status = 'with_discrepancy',
          discrepancy_adjustment_id = v_discrepancy_adj_id,
          received_by_member_id = v_member,
          received_at = now(),
          updated_at = now()
      where id = v_transfer.id;

      perform public.log_audit_event(
        v_transfer.organization_id, 'warehouse_transfer', v_transfer.id, 'receive_with_discrepancy',
        'in_transit', 'with_discrepancy', 'Discrepancia registrada con ajuste ' || v_adj_num,
        jsonb_build_object('transfer_number', v_transfer.transfer_number, 'adjustment_id', v_discrepancy_adj_id)
      );

      return jsonb_build_object(
        'id', v_transfer.id,
        'status', 'with_discrepancy',
        'discrepancy_adjustment_id', v_discrepancy_adj_id
      );
    end if;

    -- Sin discrepancia: traslado cerrado limpiamente
    update public.warehouse_transfers
    set status = 'closed',
        received_by_member_id = v_member,
        received_at = now(),
        updated_at = now()
    where id = v_transfer.id;

    perform public.log_audit_event(
      v_transfer.organization_id, 'warehouse_transfer', v_transfer.id, 'receive_transfer',
      'in_transit', 'closed', null,
      jsonb_build_object('transfer_number', v_transfer.transfer_number, 'target_warehouse_id', v_transfer.target_warehouse_id)
    );

    return jsonb_build_object('id', v_transfer.id, 'status', 'closed');
  end if;

  raise exception 'Operación no soportada.';
end;
$$;

-- 11. Permisos y grants para authenticated
grant select on public.inventory_adjustments to authenticated;
grant select on public.inventory_adjustment_items to authenticated;
grant select on public.warehouse_transfers to authenticated;
grant select on public.warehouse_transfer_items to authenticated;
grant execute on function public.nexo_create_adjustment(jsonb) to authenticated;
grant execute on function public.nexo_decide_adjustment(uuid, text, text) to authenticated;
grant execute on function public.nexo_transfer_flow(text, jsonb) to authenticated;

commit;
