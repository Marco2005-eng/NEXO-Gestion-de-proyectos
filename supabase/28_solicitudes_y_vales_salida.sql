-- =============================================================================
-- 28_solicitudes_y_vales_salida.sql
-- Fase 5: Solicitudes y vales de salida de materiales
--
-- Reglas implementadas:
-- 1. Estados de la solicitud: draft, pending, approved, correction_requested,
--    rejected, reserved, partially_delivered, delivered, received, in_use, closed, cancelled.
-- 2. Tarea vinculada obligatoria o "uso general del proyecto" con justificación >= 10 caracteres.
-- 3. Aprobación: aprobador != solicitante (SoD). Puede reducir cantidades (<= solicitada), nunca aumentar.
-- 4. Rechazo y corrección: motivo obligatorio (>= 10 caracteres).
-- 5. Reserva de stock: descuenta de disponible (on_hand - reserved) mediante movimientos 'reservation'.
-- 6. Vale de salida: secuencia por organización y año (VS-YYYY-NNNNNN) único.
-- 7. Código de confirmación: SHA-256 hash en base de datos, 72 h expiración, máx 5 intentos fallidos,
--    regeneración auditada que reinicia intentos y plazo.
-- 8. Retornables: exigen fecha límite de devolución (returnable_due_date >= hoy).
-- 9. Liberación de reservas vencidas con motivo auditado.
-- =============================================================================

begin;

-- 1. Estados de solicitud
insert into public.material_request_statuses (code, name, display_order, is_terminal, color)
values
  ('correction_requested', 'Requiere corrección', 30, false, 'orange'),
  ('received', 'Recibida', 75, false, 'blue'),
  ('in_use', 'En uso', 78, false, 'teal')
on conflict (code) do update set name = excluded.name;

insert into public.material_request_status_transitions (from_status, to_status, requires_comment)
values
  ('pending', 'correction_requested', true),
  ('correction_requested', 'pending', false),
  ('correction_requested', 'cancelled', true),
  ('delivered', 'received', false),
  ('partially_delivered', 'received', false),
  ('received', 'in_use', false),
  ('received', 'usage_reported', false),
  ('received', 'returned', false),
  ('received', 'closed', false),
  ('in_use', 'usage_reported', false),
  ('in_use', 'returned', false),
  ('in_use', 'closed', false),
  ('reserved', 'approved', true)
on conflict (from_status, to_status) do nothing;

-- 2. Columnas en material_requests
alter table public.material_requests
  add column if not exists is_general_usage boolean not null default false;

-- 3. Contador de vales de salida por organización y año
create table if not exists public.delivery_voucher_counters (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  year integer not null,
  last_number integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, year)
);

alter table public.delivery_voucher_counters enable row level security;

drop policy if exists delivery_voucher_counters_select on public.delivery_voucher_counters;
create policy delivery_voucher_counters_select on public.delivery_voucher_counters
  for select to authenticated
  using (private.is_org_member(organization_id));

-- Generador atómico de vales de salida
create or replace function private.nexo_next_delivery_voucher_number(p_organization_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from now())::integer;
  v_next integer;
begin
  insert into public.delivery_voucher_counters (organization_id, year, last_number)
  values (p_organization_id, v_year, 1)
  on conflict (organization_id, year)
  do update set
    last_number = public.delivery_voucher_counters.last_number + 1,
    updated_at = now()
  returning last_number into v_next;

  return 'VS-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$$;

-- 4. Columnas en material_deliveries
alter table public.material_deliveries
  add column if not exists voucher_number text,
  add column if not exists code_expires_at timestamptz not null default (now() + interval '72 hours'),
  add column if not exists code_attempts integer not null default 0 check (code_attempts >= 0 and code_attempts <= 5);

-- Migración de datos existentes: asegurar voucher_number
update public.material_deliveries
set voucher_number = delivery_number
where voucher_number is null;

create unique index if not exists uq_material_deliveries_voucher
  on public.material_deliveries (organization_id, voucher_number);

-- Columnas en material_delivery_items
alter table public.material_delivery_items
  add column if not exists returnable_due_date date;

-- Seguridad de columnas en material_deliveries:
-- Asegurar que confirmation_code_hash NUNCA sea accesible directamente por authenticated
revoke select on public.material_deliveries from authenticated;
grant select (
  id, organization_id, request_id, warehouse_id, delivered_by_member_id,
  received_by_member_id, delivery_number, voucher_number, delivered_at, notes, evidence_file_id,
  created_at, confirmed_at, confirmed_by_member_id, reception_evidence_file_id,
  requires_confirmation_code, code_expires_at, code_attempts
) on public.material_deliveries to authenticated;

grant select on public.delivery_voucher_counters to authenticated;
grant select, insert, update on public.material_delivery_items to authenticated;

-- 5. Actualización de nexo_material_command (Crear, Actualizar, Enviar, Decidir, Reservar)
create or replace function public.nexo_material_command(p_command text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_member uuid;
  v_project public.projects%rowtype;
  v_request public.material_requests%rowtype;
  v_item record;
  v_entry jsonb;
  v_id uuid;
  v_instance uuid;
  v_flow uuid;
  v_step public.approval_flow_steps%rowtype;
  v_decision text;
  v_warehouse uuid;
  v_qty numeric;
  v_qty_approved numeric;
  v_task_id uuid;
  v_is_general boolean;
  v_justification text;
  v_comment text;
  v_count integer := 0;
  v_stock record;
  v_sku text;
begin
  if v_user is null then raise exception 'Debes iniciar sesión.'; end if;

  if p_command in ('request.create', 'request.update') then
    select * into v_project
    from public.projects
    where id = (p_payload->>'project_id')::uuid and deleted_at is null;
    if not found or not private.can_access_project(v_project.id)
       or not private.has_permission(v_project.organization_id, 'material.request', v_project.id, v_project.area_id) then
      raise exception 'No tienes permiso para solicitar en este proyecto.';
    end if;

    v_member := private.current_member_id(v_project.organization_id);
    if v_member is null then raise exception 'Debes ser miembro activo para solicitar materiales.'; end if;

    v_task_id := nullif(p_payload->>'task_id', '')::uuid;
    v_is_general := coalesce((p_payload->>'is_general_usage')::boolean, v_task_id is null);
    v_justification := trim(coalesce(p_payload->>'justification', ''));

    if v_task_id is not null then
      if not exists (
        select 1 from public.tasks t
        where t.id = v_task_id and t.project_id = v_project.id and t.deleted_at is null
          and (
            private.has_permission(v_project.organization_id, 'task.manage', v_project.id, v_project.area_id)
            or exists (
              select 1 from public.task_assignees a
              where a.task_id = t.id and a.member_id = v_member and a.assignment_type in ('responsible', 'collaborator')
            )
          )
      ) then
        raise exception 'Selecciona una tarea de tu proyecto que tengas asignada.';
      end if;
      v_is_general := false;
    else
      if not v_is_general or length(v_justification) < 10 then
        raise exception 'Debes asociar una tarea o marcar uso general del proyecto con justificación detallada (mínimo 10 caracteres).';
      end if;
    end if;

    if length(v_justification) = 0 then
      raise exception 'Ingresa una justificación.';
    end if;

    if jsonb_typeof(p_payload->'items') is distinct from 'array' then
      raise exception 'Agrega materiales.';
    end if;
    if jsonb_array_length(p_payload->'items') not between 1 and 30 then
      raise exception 'Agrega entre 1 y 30 materiales.';
    end if;
    if (select count(distinct x->>'warehouse_id') from jsonb_array_elements(p_payload->'items') x) > 1 then
      raise exception 'Usa un solo almacén por solicitud.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(p_payload->'items') x
      group by x->>'material_id', x->>'warehouse_id' having count(*) > 1
    ) then
      raise exception 'No repitas un material y almacén.';
    end if;

    if p_command = 'request.update' then
      select * into v_request
      from public.material_requests
      where id = (p_payload->>'id')::uuid and deleted_at is null
      for update;
      if not found or v_request.requested_by_member_id <> v_member or v_request.project_id <> v_project.id
         or v_request.status_code not in ('draft', 'needs_changes', 'correction_requested') then
        raise exception 'Solo puedes editar tus borradores o pedidos devueltos.';
      end if;
      delete from public.material_request_items where request_id = v_request.id;
      v_id := v_request.id;
      update public.material_requests
      set justification = v_justification,
          priority_code = coalesce(nullif(p_payload->>'priority_code', ''), 'medium'),
          needed_at = nullif(p_payload->>'needed_at', '')::timestamptz,
          task_id = v_task_id,
          is_general_usage = v_is_general,
          updated_at = now()
      where id = v_id;
    else
      insert into public.material_requests (
        organization_id, request_number, project_id, task_id, is_general_usage,
        requested_by_member_id, justification, priority_code, needed_at, created_by
      ) values (
        v_project.organization_id,
        'SOL-' || to_char(now(), 'YYYYMMDD') || '-' || left(extensions.gen_random_uuid()::text, 8),
        v_project.id, v_task_id, v_is_general,
        v_member, v_justification, coalesce(nullif(p_payload->>'priority_code', ''), 'medium'),
        nullif(p_payload->>'needed_at', '')::timestamptz, v_user
      ) returning id into v_id;
    end if;

    for v_entry in select * from jsonb_array_elements(p_payload->'items') loop
      v_qty := (v_entry->>'quantity')::numeric;
      if v_qty is null or v_qty <= 0 or v_qty > 1000000 then
        raise exception 'Cantidad inválida.';
      end if;
      if not exists (
        select 1 from public.materials
        where id = (v_entry->>'material_id')::uuid and organization_id = v_project.organization_id and deleted_at is null and is_active
      ) or not exists (
        select 1 from public.warehouses
        where id = (v_entry->>'warehouse_id')::uuid and organization_id = v_project.organization_id and is_active and (project_id is null or project_id = v_project.id)
      ) then
        raise exception 'Material o almacén inválido.';
      end if;

      insert into public.material_request_items (
        request_id, material_id, preferred_warehouse_id, quantity_requested, unit_cost
      )
      select
        v_id, id, (v_entry->>'warehouse_id')::uuid, v_qty,
        coalesce((select s.unit_cost from public.material_stock s where s.material_id = public.materials.id and s.warehouse_id = (v_entry->>'warehouse_id')::uuid), standard_cost, 0)
      from public.materials
      where id = (v_entry->>'material_id')::uuid;
    end loop;

    update public.material_requests
    set estimated_total = coalesce((select sum(quantity_requested * coalesce(unit_cost, 0)) from public.material_request_items where request_id = v_id), 0)
    where id = v_id;

    perform public.log_audit_event(
      v_project.organization_id, 'material_request', v_id,
      case when p_command = 'request.create' then 'create' else 'update' end,
      null, 'draft', null,
      jsonb_build_object('project_id', v_project.id, 'task_id', v_task_id, 'is_general_usage', v_is_general)
    );

    return v_id;
  end if;

  select * into v_request
  from public.material_requests
  where id = (p_payload->>'id')::uuid and deleted_at is null
  for update;
  if not found or not private.can_access_material_request(v_request.id) then
    raise exception 'Solicitud no disponible.';
  end if;

  select * into v_project
  from public.projects
  where id = v_request.project_id and deleted_at is null;
  if not found then raise exception 'Proyecto no disponible.'; end if;

  v_member := private.current_member_id(v_request.organization_id);
  if v_member is null then raise exception 'No eres miembro activo de esta organización.'; end if;

  if p_command = 'request.submit' then
    if v_request.requested_by_member_id <> v_member
       or not private.has_permission(v_request.organization_id, 'material.request', v_project.id, v_project.area_id) then
      raise exception 'Solo el solicitante autorizado puede enviar el borrador.';
    end if;
    if v_request.status_code not in ('draft', 'needs_changes', 'correction_requested') then
      raise exception 'La solicitud ya fue enviada.';
    end if;
    if not exists (select 1 from public.material_request_items where request_id = v_request.id) then
      raise exception 'Agrega materiales antes de enviar.';
    end if;

    select id into v_flow
    from public.approval_flows
    where organization_id = v_request.organization_id and subject_type = 'material_request' and is_active
    order by created_at limit 1;

    if v_flow is null then
      perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_request.organization_id::text, 16));
      select id into v_flow
      from public.approval_flows
      where organization_id = v_request.organization_id and subject_type = 'material_request' and is_active
      order by created_at limit 1;

      if v_flow is null then
        insert into public.approval_flows (organization_id, code, name, subject_type, is_active)
        values (v_request.organization_id, 'AUTO-MATERIALES', 'Materiales · jefe de proyecto', 'material_request', true)
        returning id into v_flow;

        insert into public.approval_flow_steps (flow_id, step_order, name, approver_type, role_id, minimum_approvals)
        select v_flow, 1, 'Revisión del jefe', 'role', id, 1
        from public.roles
        where organization_id = v_request.organization_id and code = 'project_manager';
      end if;
    end if;

    select count(*) into v_count from public.approval_flow_steps where flow_id = v_flow;
    select * into v_step from public.approval_flow_steps where flow_id = v_flow order by step_order limit 1;
    if v_count <> 1 or v_step.minimum_approvals <> 1 or v_step.approver_type not in ('role', 'member') then
      raise exception 'Esta versión admite un paso de aprobación por rol o miembro.';
    end if;

    insert into public.approval_instances (
      organization_id, flow_id, subject_type, subject_id, project_id, requested_by_member_id
    ) values (
      v_request.organization_id, v_flow, 'material_request', v_request.id, v_project.id, v_member
    ) returning id into v_instance;

    insert into public.approval_instance_steps (
      approval_instance_id, flow_step_id, step_order, assigned_role_id, assigned_member_id
    ) values (
      v_instance, v_step.id, v_step.step_order, v_step.role_id, v_step.member_id
    );

    update public.material_requests
    set status_code = 'pending', submitted_at = now(), updated_at = now()
    where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'submit',
      v_request.status_code, 'pending', null, jsonb_build_object('flow_id', v_flow)
    );

    return v_request.id;

  elsif p_command = 'request.decide' then
    if v_request.status_code <> 'pending' then
      raise exception 'La solicitud ya no está pendiente.';
    end if;

    -- Segregación de funciones (SoD): el solicitante nunca puede aprobar/decidir su propia solicitud
    if v_request.requested_by_member_id = v_member then
      raise exception 'El solicitante no puede decidir su propia solicitud.';
    end if;

    if not private.has_permission(v_request.organization_id, 'material.approve', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'approval.decide', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'project.manage', v_project.id, v_project.area_id) then
      raise exception 'No tienes permiso para aprobar materiales.';
    end if;

    select id into v_instance
    from public.approval_instances
    where subject_id = v_request.id and subject_type = 'material_request' and status_code = 'pending'
    order by created_at desc limit 1
    for update;

    v_decision := p_payload->>'decision';
    if v_decision not in ('approved', 'rejected', 'needs_changes', 'correction_requested') then
      raise exception 'Decisión inválida.';
    end if;

    -- Motivo obligatorio para rechazo o corrección
    v_comment := trim(coalesce(p_payload->>'comment', ''));
    if v_decision in ('rejected', 'needs_changes', 'correction_requested') and length(v_comment) < 10 then
      raise exception 'Ingresa el motivo detallado de la decisión (mínimo 10 caracteres).';
    end if;

    if v_instance is not null then
      update public.approval_instance_steps
      set status_code = case when v_decision in ('needs_changes', 'correction_requested') then 'needs_changes' else v_decision end,
          decided_by_member_id = v_member,
          decision_comment = nullif(v_comment, ''),
          decided_at = now()
      where approval_instance_id = v_instance and status_code = 'pending';

      update public.approval_instances
      set status_code = case when v_decision in ('needs_changes', 'correction_requested') then 'needs_changes' else v_decision end,
          completed_at = now()
      where id = v_instance;
    end if;

    if v_decision = 'approved' then
      -- El aprobador puede reducir cantidades, pero NUNCA aumentar
      if p_payload->'items' is not null and jsonb_typeof(p_payload->'items') = 'array' then
        for v_entry in select * from jsonb_array_elements(p_payload->'items') loop
          v_qty_approved := (v_entry->>'quantity_approved')::numeric;
          select * into v_item
          from public.material_request_items
          where id = (v_entry->>'id')::uuid and request_id = v_request.id;

          if found then
            if v_qty_approved is null or v_qty_approved < 0 then
              raise exception 'La cantidad aprobada no puede ser negativa.';
            end if;
            if v_qty_approved > v_item.quantity_requested then
              select sku into v_sku from public.materials where id = v_item.material_id;
              raise exception 'La cantidad aprobada no puede superar la solicitada para %.', coalesce(v_sku, 'el material');
            end if;
            update public.material_request_items
            set quantity_approved = v_qty_approved, updated_at = now()
            where id = v_item.id;
          end if;
        end loop;
      else
        update public.material_request_items
        set quantity_approved = quantity_requested, updated_at = now()
        where request_id = v_request.id;
      end if;

      update public.material_requests
      set status_code = 'approved', updated_at = now()
      where id = v_request.id;
    else
      update public.material_requests
      set status_code = v_decision, updated_at = now()
      where id = v_request.id;
    end if;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'decide_' || v_decision,
      'pending', v_decision, nullif(v_comment, ''),
      jsonb_build_object('comment', v_comment)
    );

    return v_request.id;

  elsif p_command = 'request.reserve' then
    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para gestionar existencias.';
    end if;
    if v_request.status_code <> 'approved' then
      raise exception 'Solo se puede reservar una solicitud aprobada.';
    end if;

    -- Concurrencia segura: bloquear stock y verificar disponibilidad
    for v_item in
      select * from public.material_request_items
      where request_id = v_request.id and coalesce(quantity_approved, 0) > 0
      order by material_id, preferred_warehouse_id
      for update
    loop
      v_qty := v_item.quantity_approved;
      if v_item.preferred_warehouse_id is null then
        raise exception 'Cada material debe tener un almacén asignado.';
      end if;

      -- Verificar stock disponible (on_hand - reserved)
      select on_hand, reserved into v_stock
      from public.material_stock
      where material_id = v_item.material_id and warehouse_id = v_item.preferred_warehouse_id
      for update;

      select sku into v_sku from public.materials where id = v_item.material_id;

      if not found or (coalesce(v_stock.on_hand, 0) - coalesce(v_stock.reserved, 0)) < v_qty then
        raise exception 'Stock disponible insuficiente para reservar el material % (disponible: %, solicitado: %).',
          coalesce(v_sku, 'solicitado'),
          coalesce(v_stock.on_hand, 0) - coalesce(v_stock.reserved, 0),
          v_qty;
      end if;

      insert into public.stock_movements (
        organization_id, material_id, warehouse_id, movement_type_code,
        quantity, quantity_delta, balance_after, reference_type, reference_id,
        project_id, request_id, recorded_by, reason
      ) values (
        v_request.organization_id, v_item.material_id, v_item.preferred_warehouse_id, 'reservation',
        v_qty, 0, 0, 'material_request', v_request.id,
        v_project.id, v_request.id, v_user, 'Reserva de stock para solicitud ' || v_request.request_number
      );

      update public.material_request_items
      set quantity_reserved = v_qty, updated_at = now()
      where id = v_item.id;
    end loop;

    update public.material_requests
    set status_code = 'reserved', updated_at = now()
    where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'reserve',
      'approved', 'reserved', null, null
    );

    return v_request.id;
  end if;

  raise exception 'Comando % no reconocido.', p_command;
end;
$$;

-- 6. Actualización de nexo_material_flow (deliver, receive, record_attempt, regenerate_code, cancel, release_reservation, return, usage, close)
create or replace function public.nexo_material_flow(p_command text, p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_request public.material_requests%rowtype;
  v_project public.projects%rowtype;
  v_member uuid;
  v_item public.material_request_items%rowtype;
  v_delivery public.material_deliveries%rowtype;
  v_entry jsonb;
  v_items jsonb;
  v_qty numeric;
  v_used numeric;
  v_remaining numeric;
  v_warehouse uuid;
  v_id uuid;
  v_voucher_number text;
  v_code text;
  v_new_code text;
  v_status text;
  v_count integer;
  v_pending numeric;
  v_sku text;
  v_kind text;
  v_due_date date;
  v_condition text;
  v_file uuid;
  v_comment text;
begin
  if v_user is null then raise exception 'Debes iniciar sesión.'; end if;
  if p_payload is null or p_command not in (
    'deliver', 'receive', 'record_attempt', 'regenerate_code', 'cancel', 'release_reservation', 'return', 'usage', 'close'
  ) then
    raise exception 'Operación no disponible.';
  end if;

  v_request := private.nexo_material_request_for_update(nullif(p_payload->>'request_id', '')::uuid);
  select * into v_project
  from public.projects
  where id = v_request.project_id and deleted_at is null;
  if not found then raise exception 'Proyecto no disponible.'; end if;

  v_member := private.current_member_id(v_request.organization_id);
  if v_member is null then raise exception 'No eres miembro activo de esta organización.'; end if;

  -- ---------------------------------------------------------------------------
  -- DELIVER: Despacho de materiales y emisión de Vale de Salida (VS-YYYY-NNNNNN)
  -- ---------------------------------------------------------------------------
  if p_command = 'deliver' then
    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para gestionar existencias.';
    end if;
    if v_request.status_code not in ('reserved', 'partially_delivered') then
      raise exception 'Solo se puede entregar una solicitud reservada o con entrega parcial.';
    end if;

    select count(distinct preferred_warehouse_id) into v_count
    from public.material_request_items
    where request_id = v_request.id;
    select preferred_warehouse_id into v_warehouse
    from public.material_request_items
    where request_id = v_request.id
    limit 1;
    if v_count <> 1 or v_warehouse is null then
      raise exception 'Esta entrega admite un solo almacén. Divide la solicitud por almacén.';
    end if;

    if p_payload->'items' is null or jsonb_typeof(p_payload->'items') is null then
      select jsonb_agg(jsonb_build_object('request_item_id', id, 'quantity', quantity_reserved) order by material_id, id)
      into v_items
      from public.material_request_items
      where request_id = v_request.id and quantity_reserved > 0;
    else
      if jsonb_typeof(p_payload->'items') <> 'array' then
        raise exception 'El detalle de la entrega es inválido.';
      end if;
      v_items := p_payload->'items';
    end if;

    if v_items is null or jsonb_array_length(v_items) = 0 then
      raise exception 'No hay cantidades reservadas para entregar.';
    end if;
    if exists (
      select 1 from jsonb_array_elements(v_items) x
      group by x->>'request_item_id' having count(*) > 1
    ) then
      raise exception 'No repitas un material en la misma entrega.';
    end if;

    -- Generar Vale de Salida secuencial (VS-YYYY-NNNNNN)
    v_voucher_number := private.nexo_next_delivery_voucher_number(v_request.organization_id);

    -- Generar código de confirmación aleatorio de 6 dígitos
    v_code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');

    insert into public.material_deliveries (
      organization_id, request_id, warehouse_id, delivered_by_member_id,
      received_by_member_id, delivery_number, voucher_number,
      confirmation_code_hash, code_expires_at, code_attempts, notes
    ) values (
      v_request.organization_id, v_request.id, v_warehouse, v_member,
      v_request.requested_by_member_id,
      v_voucher_number, v_voucher_number,
      encode(extensions.digest(v_code, 'sha256'), 'hex'),
      now() + interval '72 hours',
      0,
      nullif(trim(p_payload->>'notes'), '')
    ) returning id into v_id;

    v_pending := 0;
    for v_entry in select * from jsonb_array_elements(v_items) loop
      v_qty := nullif(v_entry->>'quantity', '')::numeric;
      if v_qty is null or v_qty <= 0 then raise exception 'Cantidad de entrega inválida.'; end if;

      select * into v_item
      from public.material_request_items
      where id = nullif(v_entry->>'request_item_id', '')::uuid and request_id = v_request.id
      for update;
      if not found then raise exception 'El material no pertenece a la solicitud.'; end if;
      if v_item.preferred_warehouse_id is distinct from v_warehouse then
        raise exception 'La entrega debe usar el almacén de la solicitud.';
      end if;
      if v_qty > v_item.quantity_reserved then
        select sku into v_sku from public.materials where id = v_item.material_id;
        raise exception 'La cantidad supera lo reservado para %.', coalesce(v_sku, 'el material');
      end if;

      -- Verificar si el material es retornable: exige returnable_due_date >= hoy
      select material_kind, sku into v_kind, v_sku from public.materials where id = v_item.material_id;
      v_due_date := nullif(v_entry->>'returnable_due_date', '')::date;
      if v_kind = 'returnable' then
        if v_due_date is null or v_due_date < current_date then
          raise exception 'El material retornable % requiere una fecha límite de devolución válida.', coalesce(v_sku, 'solicitado');
        end if;
      end if;

      -- Movimiento de stock 'delivery': descuenta on_hand y reserved simultáneamente
      insert into public.stock_movements (
        organization_id, material_id, warehouse_id, movement_type_code,
        quantity, quantity_delta, balance_after, reference_type, reference_id,
        project_id, request_id, recorded_by, reason
      ) values (
        v_request.organization_id, v_item.material_id, v_warehouse, 'delivery',
        v_qty, 0, 0, 'material_delivery', v_id,
        v_project.id, v_request.id, v_user, 'Entrega según Vale ' || v_voucher_number
      );

      insert into public.material_delivery_items (
        delivery_id, request_item_id, material_id, quantity, returnable_due_date, condition_notes
      ) values (
        v_id, v_item.id, v_item.material_id, v_qty, v_due_date, nullif(trim(v_entry->>'notes'), '')
      );

      update public.material_request_items
      set quantity_reserved = quantity_reserved - v_qty,
          quantity_delivered = quantity_delivered + v_qty,
          updated_at = now()
      where id = v_item.id;
    end loop;

    select coalesce(sum(quantity_reserved), 0) into v_pending
    from public.material_request_items where request_id = v_request.id;

    v_status := case when v_pending = 0 then 'delivered' else 'partially_delivered' end;
    update public.material_requests set status_code = v_status, updated_at = now() where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_delivery', v_id, 'deliver',
      v_request.status_code, v_status, null,
      jsonb_build_object('voucher_number', v_voucher_number, 'request_id', v_request.id)
    );

    return jsonb_build_object(
      'id', v_id, 'delivery_id', v_id,
      'voucher_number', v_voucher_number, 'delivery_number', v_voucher_number,
      'code', v_code, 'status', v_status, 'pending_reserved', v_pending
    );

  -- ---------------------------------------------------------------------------
  -- RECORD_ATTEMPT: Registrar intento fallido de código de confirmación
  -- ---------------------------------------------------------------------------
  elsif p_command = 'record_attempt' then
    select * into v_delivery
    from public.material_deliveries
    where id = (p_payload->>'delivery_id')::uuid and request_id = v_request.id
    for update;

    if not found then raise exception 'Entrega no disponible.'; end if;
    if v_delivery.confirmed_at is not null then raise exception 'Esta entrega ya fue confirmada.'; end if;

    update public.material_deliveries
    set code_attempts = least(code_attempts + 1, 5)
    where id = v_delivery.id
    returning code_attempts into v_count;

    return jsonb_build_object(
      'delivery_id', v_delivery.id,
      'code_attempts', v_count,
      'locked', v_count >= 5
    );

  -- ---------------------------------------------------------------------------
  -- RECEIVE: Confirmación de recepción mediante código de 6 dígitos
  -- ---------------------------------------------------------------------------
  elsif p_command = 'receive' then
    if v_request.requested_by_member_id <> v_member
       and not private.has_permission(v_request.organization_id, 'organization.manage')
       and not private.has_permission(v_request.organization_id, 'project.manage', v_project.id, v_project.area_id) then
      raise exception 'Solo el solicitante o administrador autorizado puede confirmar la recepción.';
    end if;
    if v_request.status_code not in ('delivered', 'partially_delivered') then
      raise exception 'La solicitud no tiene entregas por confirmar.';
    end if;

    if nullif(p_payload->>'delivery_id', '') is not null then
      select * into v_delivery
      from public.material_deliveries
      where id = (p_payload->>'delivery_id')::uuid and request_id = v_request.id
      for update;
    else
      select * into v_delivery
      from public.material_deliveries
      where request_id = v_request.id and confirmed_at is null
      order by delivered_at desc, id desc
      limit 1
      for update;
    end if;

    if not found then raise exception 'No hay entregas pendientes de confirmación.'; end if;
    if v_delivery.confirmed_at is not null then raise exception 'Esta entrega ya fue confirmada.'; end if;

    -- Verificar bloqueo por exceso de intentos (máximo 5)
    if v_delivery.code_attempts >= 5 then
      raise exception 'Código bloqueado por exceso de intentos fallidos (5). Solicita al almacén la regeneración del código.';
    end if;

    -- Verificar vigencia temporal (72 horas)
    if now() > v_delivery.code_expires_at then
      raise exception 'El código de confirmación ha expirado (plazo máx. 72 h). Solicita al almacén la regeneración del código.';
    end if;

    if v_delivery.confirmation_code_hash is not null then
      v_code := trim(coalesce(p_payload->>'code', ''));
      if v_code !~ '^[0-9]{6}$'
         or encode(extensions.digest(v_code, 'sha256'), 'hex') <> v_delivery.confirmation_code_hash then
        raise exception 'Código de confirmación incorrecto.';
      end if;
    end if;

    v_file := nullif(p_payload->>'evidence_file_id', '')::uuid;
    perform private.nexo_validate_file(v_file, v_request.organization_id);

    update public.material_deliveries
    set confirmed_at = now(),
        confirmed_by_member_id = v_member,
        reception_evidence_file_id = v_file
    where id = v_delivery.id;

    if v_request.status_code = 'delivered' and not exists (
      select 1 from public.material_deliveries
      where request_id = v_request.id and confirmed_at is null
    ) then
      update public.material_requests
      set received_at = now(),
          received_by_member_id = v_member,
          received_evidence_file_id = v_file,
          status_code = 'received',
          updated_at = now()
      where id = v_request.id;
    end if;

    perform public.log_audit_event(
      v_request.organization_id, 'material_delivery', v_delivery.id, 'receive',
      null, 'confirmed', null,
      jsonb_build_object('voucher_number', v_delivery.voucher_number, 'request_id', v_request.id)
    );

    return jsonb_build_object(
      'id', v_delivery.id, 'delivery_id', v_delivery.id,
      'voucher_number', v_delivery.voucher_number,
      'status', v_request.status_code,
      'received', v_request.status_code in ('delivered', 'received')
    );

  -- ---------------------------------------------------------------------------
  -- REGENERATE_CODE: Regenerar código de confirmación por almacén o admin
  -- ---------------------------------------------------------------------------
  elsif p_command = 'regenerate_code' then
    select * into v_delivery
    from public.material_deliveries
    where id = (p_payload->>'delivery_id')::uuid and request_id = v_request.id
    for update;

    if not found then raise exception 'Entrega no disponible.'; end if;
    if v_delivery.confirmed_at is not null then raise exception 'Esta entrega ya fue confirmada.'; end if;

    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage')
       and v_delivery.delivered_by_member_id <> v_member then
      raise exception 'No tienes permiso para regenerar el código de esta entrega.';
    end if;

    v_new_code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');

    update public.material_deliveries
    set confirmation_code_hash = encode(extensions.digest(v_new_code, 'sha256'), 'hex'),
        code_attempts = 0,
        code_expires_at = now() + interval '72 hours'
    where id = v_delivery.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_delivery', v_delivery.id, 'regenerate_code',
      null, null, 'Regeneración de código de confirmación',
      jsonb_build_object('voucher_number', v_delivery.voucher_number, 'request_id', v_request.id)
    );

    return jsonb_build_object(
      'ok', true,
      'delivery_id', v_delivery.id,
      'voucher_number', v_delivery.voucher_number,
      'code', v_new_code
    );

  -- ---------------------------------------------------------------------------
  -- CANCEL: Cancelación de solicitud con liberación obligatoria de reservas
  -- ---------------------------------------------------------------------------
  elsif p_command = 'cancel' then
    v_comment := trim(coalesce(p_payload->>'comment', ''));
    if length(v_comment) < 10 then
      raise exception 'Ingresa el motivo detallado de la cancelación (mínimo 10 caracteres).';
    end if;

    if v_request.status_code in ('delivered', 'received', 'in_use', 'closed') then
      raise exception 'No se puede cancelar una solicitud que ya tiene entregas recibidas o está cerrada.';
    end if;

    -- Liberar reservas activas mediante stock_movement reservation_release
    for v_item in
      select * from public.material_request_items
      where request_id = v_request.id and quantity_reserved > 0
      for update
    loop
      insert into public.stock_movements (
        organization_id, material_id, warehouse_id, movement_type_code,
        quantity, quantity_delta, balance_after, reference_type, reference_id,
        project_id, request_id, recorded_by, reason
      ) values (
        v_request.organization_id, v_item.material_id, v_item.preferred_warehouse_id, 'reservation_release',
        v_item.quantity_reserved, 0, 0, 'material_request_cancellation', v_request.id,
        v_project.id, v_request.id, v_user, 'Liberación por cancelación: ' || v_comment
      );

      update public.material_request_items
      set quantity_reserved = 0, updated_at = now()
      where id = v_item.id;
    end loop;

    -- Cancelar aprobaciones pendientes si hubiere
    update public.approval_instances
    set status_code = 'cancelled', completed_at = now()
    where subject_id = v_request.id and subject_type = 'material_request' and status_code = 'pending';

    update public.material_requests
    set status_code = 'cancelled', cancelled_at = now(), updated_at = now()
    where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'cancel',
      v_request.status_code, 'cancelled', v_comment, null
    );

    return jsonb_build_object('id', v_request.id, 'status', 'cancelled');

  -- ---------------------------------------------------------------------------
  -- RELEASE_RESERVATION: Liberación de reserva vencida (stale reservation)
  -- ---------------------------------------------------------------------------
  elsif p_command = 'release_reservation' then
    v_comment := trim(coalesce(p_payload->>'comment', ''));
    if length(v_comment) < 10 then
      raise exception 'Ingresa el motivo detallado de la liberación (mínimo 10 caracteres).';
    end if;

    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'material.approve', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para liberar reservas de stock.';
    end if;

    for v_item in
      select * from public.material_request_items
      where request_id = v_request.id and quantity_reserved > 0
      for update
    loop
      insert into public.stock_movements (
        organization_id, material_id, warehouse_id, movement_type_code,
        quantity, quantity_delta, balance_after, reference_type, reference_id,
        project_id, request_id, recorded_by, reason
      ) values (
        v_request.organization_id, v_item.material_id, v_item.preferred_warehouse_id, 'reservation_release',
        v_item.quantity_reserved, 0, 0, 'material_request_release', v_request.id,
        v_project.id, v_request.id, v_user, 'Liberación de reserva vencida: ' || v_comment
      );

      update public.material_request_items
      set quantity_reserved = 0, updated_at = now()
      where id = v_item.id;
    end loop;

    update public.material_requests
    set status_code = 'approved', updated_at = now()
    where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'release_reservation',
      'reserved', 'approved', v_comment, null
    );

    return jsonb_build_object('id', v_request.id, 'status', 'approved');

  -- ---------------------------------------------------------------------------
  -- RETURN: Devolución de materiales retornables / no consumidos
  -- ---------------------------------------------------------------------------
  elsif p_command = 'return' then
    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para registrar devoluciones.';
    end if;

    select count(distinct preferred_warehouse_id) into v_count
    from public.material_request_items where request_id = v_request.id;
    select preferred_warehouse_id into v_warehouse
    from public.material_request_items where request_id = v_request.id limit 1;
    if v_count <> 1 or v_warehouse is null then
      raise exception 'Esta operación admite un solo almacén.';
    end if;

    if jsonb_typeof(p_payload->'items') <> 'array' or jsonb_array_length(p_payload->'items') = 0 then
      raise exception 'Ingresa al menos un material a devolver.';
    end if;

    insert into public.material_returns (
      organization_id, request_id, warehouse_id, returned_by_member_id,
      received_by_member_id, notes
    ) values (
      v_request.organization_id, v_request.id, v_warehouse, v_request.requested_by_member_id,
      v_member, nullif(trim(p_payload->>'notes'), '')
    ) returning id into v_id;

    for v_entry in select * from jsonb_array_elements(p_payload->'items') loop
      v_qty := nullif(v_entry->>'quantity', '')::numeric;
      if v_qty is null or v_qty <= 0 then raise exception 'Cantidad de devolución inválida.'; end if;

      select * into v_item
      from public.material_request_items
      where id = nullif(v_entry->>'request_item_id', '')::uuid and request_id = v_request.id
      for update;
      if not found then raise exception 'El material no pertenece a la solicitud.'; end if;

      v_condition := coalesce(nullif(trim(v_entry->>'condition'), ''), 'good');
      if v_condition not in ('good', 'damaged', 'lost', 'in_repair') then
        raise exception 'Estado del material devuelto inválido.';
      end if;

      insert into public.material_return_items (
        return_id, request_item_id, material_id, quantity, condition
      ) values (
        v_id, v_item.id, v_item.material_id, v_qty, v_condition
      );

      -- Solo los materiales en buen estado vuelven al stock disponible
      if v_condition = 'good' then
        insert into public.stock_movements (
          organization_id, material_id, warehouse_id, movement_type_code,
          quantity, quantity_delta, balance_after, reference_type, reference_id,
          project_id, request_id, recorded_by, reason
        ) values (
          v_request.organization_id, v_item.material_id, v_warehouse, 'return',
          v_qty, 0, 0, 'material_return', v_id,
          v_project.id, v_request.id, v_user, 'Devolución de materiales en buen estado'
        );
      end if;
    end loop;

    -- Verificar saldos pendientes de devolución
    select coalesce(sum(quantity_pending_return), 0) into v_pending
    from public.material_request_item_balances
    where request_id = v_request.id;

    v_status := case when v_pending = 0 then 'returned' else v_request.status_code end;
    if v_status <> v_request.status_code then
      update public.material_requests set status_code = v_status, updated_at = now() where id = v_request.id;
    end if;

    perform public.log_audit_event(
      v_request.organization_id, 'material_return', v_id, 'return',
      v_request.status_code, v_status, null,
      jsonb_build_object('return_id', v_id, 'request_id', v_request.id)
    );

    return jsonb_build_object('id', v_id, 'status', v_status, 'pending_return', v_pending);

  -- ---------------------------------------------------------------------------
  -- USAGE: Reporte de consumo de materiales
  -- ---------------------------------------------------------------------------
  elsif p_command = 'usage' then
    if v_request.requested_by_member_id <> v_member
       and not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage') then
      raise exception 'Solo el solicitante o almacenero autorizado puede reportar el consumo.';
    end if;

    if jsonb_typeof(p_payload->'items') <> 'array' or jsonb_array_length(p_payload->'items') = 0 then
      raise exception 'Ingresa el detalle de consumo por material.';
    end if;

    insert into public.material_usage_reports (
      organization_id, request_id, reported_by_member_id, summary
    ) values (
      v_request.organization_id, v_request.id, v_member, nullif(trim(p_payload->>'summary'), '')
    ) returning id into v_id;

    for v_entry in select * from jsonb_array_elements(p_payload->'items') loop
      v_used := coalesce(nullif(v_entry->>'quantity_used', '')::numeric, 0);
      v_remaining := coalesce(nullif(v_entry->>'quantity_remaining', '')::numeric, 0);
      if v_used < 0 or v_remaining < 0 or (v_used + v_remaining) <= 0 then
        raise exception 'Cantidades de consumo inválidas.';
      end if;

      select * into v_item
      from public.material_request_items
      where id = nullif(v_entry->>'request_item_id', '')::uuid and request_id = v_request.id
      for update;
      if not found then raise exception 'El material no pertenece a la solicitud.'; end if;

      insert into public.material_usage_report_items (
        report_id, request_item_id, material_id, quantity_used, quantity_remaining
      ) values (
        v_id, v_item.id, v_item.material_id, v_used, v_remaining
      );
    end loop;

    v_status := 'usage_reported';
    update public.material_requests set status_code = v_status, updated_at = now() where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_usage', v_id, 'usage',
      v_request.status_code, v_status, null,
      jsonb_build_object('report_id', v_id, 'request_id', v_request.id)
    );

    return jsonb_build_object('id', v_id, 'status', v_status);

  -- ---------------------------------------------------------------------------
  -- CLOSE: Cierre definitivo de la solicitud
  -- ---------------------------------------------------------------------------
  elsif p_command = 'close' then
    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'material.approve', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage')
       and v_request.requested_by_member_id <> v_member then
      raise exception 'No tienes permiso para cerrar esta solicitud.';
    end if;

    update public.material_requests
    set status_code = 'closed', closed_at = now(), updated_at = now()
    where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'close',
      v_request.status_code, 'closed', null, null
    );

    return jsonb_build_object('id', v_request.id, 'status', 'closed');
  end if;

  raise exception 'Operación no soportada.';
end;
$$;

commit;
