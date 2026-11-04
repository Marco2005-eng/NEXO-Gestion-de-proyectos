-- =============================================================================
-- FASE 8: PRESUPUESTO Y AMPLIACIONES
-- Migración 31: Historial append-only de cambios de presupuesto,
-- solicitudes de ampliación con documento de respaldo obligatorio (cotización/informe),
-- separación de funciones (SoD) en aprobación de ampliaciones,
-- reactivación automática de compras bloqueadas (blocked_budget -> pending_verification),
-- y definiciones consistentes (Autorizado, Ejecutado, Disponible, Comprometido, Entregado).
-- =============================================================================

begin;

-- 1. Tabla de Historial de Presupuesto (project_budget_history) - Append-Only
create table if not exists public.project_budget_history (
  id uuid primary key default extensions.gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  project_id uuid not null references public.projects(id) on delete cascade,
  previous_amount numeric(18,4) not null default 0,
  new_amount numeric(18,4) not null default 0,
  delta_amount numeric(18,4) not null default 0,
  reason text not null,
  budget_request_id uuid references public.project_budget_requests(id) on delete set null,
  changed_by uuid not null references public.profiles(id) on delete restrict,
  created_at timestamptz not null default now()
);

create index if not exists idx_project_budget_history_project
  on public.project_budget_history(project_id, created_at desc);

alter table public.project_budget_history enable row level security;

drop policy if exists "budget_history_select" on public.project_budget_history;
create policy "budget_history_select" on public.project_budget_history
  for select to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = auth.uid() and status = 'active'
    )
  );

-- 2. Columnas en project_budget_requests para respaldo y compra vinculada
alter table public.project_budget_requests
  add column if not exists support_document_path text,
  add column if not exists support_document_sha256 text,
  add column if not exists purchase_id uuid references public.material_purchases(id) on delete set null;

-- 3. Bucket de almacenamiento privado para documentos de respaldo de ampliación
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'budget-support-documents',
  'budget-support-documents',
  false,
  20971520, -- 20 MB
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
)
on conflict (id) do update set
  public = false,
  file_size_limit = 20971520,
  allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

drop policy if exists "budget_support_read" on storage.objects;
create policy "budget_support_read" on storage.objects
  for select to authenticated
  using (bucket_id = 'budget-support-documents');

drop policy if exists "budget_support_insert" on storage.objects;
create policy "budget_support_insert" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'budget-support-documents');

-- 4. RPC Actualizado: nexo_budget_command
create or replace function public.nexo_budget_command(p_command text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid := auth.uid();
  v_project public.projects%rowtype;
  v_request public.project_budget_requests%rowtype;
  v_cost public.project_material_costs%rowtype;
  v_amount numeric;
  v_id uuid;
  v_doc_path text;
  v_doc_sha text;
  v_purchase_id uuid;
  v_reason text;
  v_note text;
  v_prev_budget numeric;
  v_new_budget numeric;
  v_delta numeric;
begin
  if v_user is null then raise exception 'Debes iniciar sesión.'; end if;
  if p_payload is null then raise exception 'Parámetros requeridos.'; end if;

  select * into v_project
  from public.projects
  where id = (p_payload->>'project_id')::uuid and deleted_at is null
  for update;
  if not found or not private.can_access_project(v_project.id) then
    raise exception 'Proyecto no disponible.';
  end if;

  -- ---------------------------------------------------------------------------
  -- budget.request: Solicitud de ampliación presupuestal
  -- Exige motivo (>= 10 caracteres) y DOCUMENTO DE RESPALDO OBLIGATORIO
  -- ---------------------------------------------------------------------------
  if p_command = 'budget.request' then
    if not private.has_permission(v_project.organization_id, 'project.manage', v_project.id, v_project.area_id)
       and not private.has_permission(v_project.organization_id, 'organization.manage') then
      raise exception 'No puedes solicitar ampliaciones.';
    end if;

    v_amount := (p_payload->>'amount')::numeric;
    if v_amount is null or v_amount <= 0 or v_amount > 1000000000 then
      raise exception 'Indica un importe válido mayor a cero.';
    end if;

    v_reason := nullif(trim(p_payload->>'reason'), '');
    if v_reason is null or length(v_reason) < 10 then
      raise exception 'La justificación de la ampliación es obligatoria y debe tener al menos 10 caracteres.';
    end if;

    v_doc_path := nullif(trim(p_payload->>'support_document_path'), '');
    if v_doc_path is null then
      raise exception 'El documento de respaldo (cotización o informe técnico) es obligatorio para solicitar una ampliación.';
    end if;

    v_doc_sha := nullif(trim(p_payload->>'support_document_sha256'), '');
    v_purchase_id := nullif(p_payload->>'purchase_id', '')::uuid;

    insert into public.project_budget_requests (
      organization_id, project_id, amount, reason,
      support_document_path, support_document_sha256, purchase_id,
      status, requested_by
    ) values (
      v_project.organization_id, v_project.id, v_amount, v_reason,
      v_doc_path, v_doc_sha, v_purchase_id,
      'pending', v_user
    ) returning id into v_id;

    perform public.log_audit_event(
      v_project.organization_id, 'budget_request', v_id, 'request_budget_extension',
      null, 'pending', v_reason,
      jsonb_build_object('project_id', v_project.id, 'amount', v_amount, 'purchase_id', v_purchase_id)
    );

  -- ---------------------------------------------------------------------------
  -- budget.decide: Aprobación / Rechazo de solicitud de ampliación con SoD
  -- ---------------------------------------------------------------------------
  elsif p_command = 'budget.decide' then
    if not private.has_permission(v_project.organization_id, 'project.manage_budget', v_project.id, v_project.area_id)
       and not private.has_permission(v_project.organization_id, 'organization.manage') then
      raise exception 'Solo el administrador autorizado puede realizar esta operación.';
    end if;

    select * into v_request
    from public.project_budget_requests
    where id = (p_payload->>'id')::uuid and project_id = v_project.id
    for update;
    if not found or v_request.status <> 'pending' then
      raise exception 'La ampliación no está pendiente.';
    end if;

    -- Separación estricta de funciones (SoD): el aprobador != solicitante
    if v_request.requested_by = v_user and not private.is_platform_admin(v_user) then
      raise exception 'El aprobador debe ser distinto del solicitante (SoD).';
    end if;

    if p_payload->>'decision' not in ('approved', 'rejected') or p_payload->>'decision' is null then
      raise exception 'Decisión inválida.';
    end if;

    v_note := nullif(trim(p_payload->>'note'), '');

    if p_payload->>'decision' = 'rejected' then
      if v_note is null or length(v_note) < 10 then
        raise exception 'Indica el motivo del rechazo (mínimo 10 caracteres).';
      end if;

      update public.project_budget_requests
      set status = 'rejected',
          decided_by = v_user,
          decided_at = now(),
          decision_note = v_note
      where id = v_request.id;

      perform public.log_audit_event(
        v_project.organization_id, 'budget_request', v_request.id, 'reject_budget_extension',
        'pending', 'rejected', v_note,
        jsonb_build_object('project_id', v_project.id, 'amount', v_request.amount)
      );

      return v_request.id;
    end if;

    -- Aprobación de ampliación
    v_prev_budget := coalesce(v_project.budget, 0);
    v_new_budget := v_prev_budget + v_request.amount;

    update public.projects
    set budget = v_new_budget
    where id = v_project.id;

    -- Registrar historial inmutable
    insert into public.project_budget_history (
      organization_id, project_id, previous_amount, new_amount, delta_amount,
      reason, budget_request_id, changed_by
    ) values (
      v_project.organization_id, v_project.id, v_prev_budget, v_new_budget, v_request.amount,
      'Ampliación autorizada: ' || v_request.reason, v_request.id, v_user
    );

    update public.project_budget_requests
    set status = 'approved',
        decided_by = v_user,
        decided_at = now(),
        decision_note = v_note
    where id = v_request.id;

    -- REGLA CLAVE: Si la ampliación nació de una compra bloqueada (blocked_budget), reactivarla
    if v_request.purchase_id is not null then
      update public.material_purchases
      set status = 'pending_verification',
          updated_at = now()
      where id = v_request.purchase_id
        and status = 'blocked_budget';

      perform public.log_audit_event(
        v_project.organization_id, 'material_purchase', v_request.purchase_id, 'unblock_after_budget_extension',
        'blocked_budget', 'pending_verification', 'Compra desbloqueada automáticamente por ampliación presupuestal aprobada',
        jsonb_build_object('budget_request_id', v_request.id, 'project_id', v_project.id)
      );
    end if;

    perform public.log_audit_event(
      v_project.organization_id, 'budget_request', v_request.id, 'approve_budget_extension',
      'pending', 'approved', v_note,
      jsonb_build_object('project_id', v_project.id, 'previous_budget', v_prev_budget, 'new_budget', v_new_budget, 'amount', v_request.amount)
    );

    v_id := v_request.id;

  -- ---------------------------------------------------------------------------
  -- budget.set: Modificación directa de presupuesto por administrador
  -- Deja constancia inmutable en project_budget_history con motivo obligatorio
  -- ---------------------------------------------------------------------------
  elsif p_command = 'budget.set' then
    if not private.has_permission(v_project.organization_id, 'project.manage_budget', v_project.id, v_project.area_id)
       and not private.has_permission(v_project.organization_id, 'organization.manage') then
      raise exception 'Solo el administrador autorizado puede realizar esta operación.';
    end if;

    v_amount := (p_payload->>'amount')::numeric;
    if v_amount is null or v_amount < 0 or v_amount > 1000000000 then
      raise exception 'Presupuesto inválido.';
    end if;

    v_reason := nullif(trim(p_payload->>'reason'), '');
    if v_reason is null or length(v_reason) < 10 then
      raise exception 'Indica el motivo del cambio de presupuesto (mínimo 10 caracteres).';
    end if;

    v_prev_budget := coalesce(v_project.budget, 0);
    v_new_budget := v_amount;
    v_delta := v_new_budget - v_prev_budget;

    update public.projects
    set budget = v_new_budget
    where id = v_project.id;

    insert into public.project_budget_history (
      organization_id, project_id, previous_amount, new_amount, delta_amount,
      reason, changed_by
    ) values (
      v_project.organization_id, v_project.id, v_prev_budget, v_new_budget, v_delta,
      v_reason, v_user
    );

    perform public.log_audit_event(
      v_project.organization_id, 'project', v_project.id, 'set_budget',
      v_prev_budget::text, v_new_budget::text, v_reason,
      jsonb_build_object('previous_budget', v_prev_budget, 'new_budget', v_new_budget, 'delta', v_delta)
    );

    v_id := v_project.id;

  -- ---------------------------------------------------------------------------
  -- budget.value: Valorización histórica de costos antiguos
  -- ---------------------------------------------------------------------------
  elsif p_command = 'budget.value' then
    if not private.has_permission(v_project.organization_id, 'project.manage_budget', v_project.id, v_project.area_id)
       and not private.has_permission(v_project.organization_id, 'organization.manage') then
      raise exception 'Solo el administrador autorizado puede realizar esta operación.';
    end if;

    select * into v_cost
    from public.project_material_costs
    where id = (p_payload->>'id')::uuid and project_id = v_project.id and unit_cost is null
    for update;
    if not found then
      raise exception 'El ingreso ya fue valorizado o no pertenece a este proyecto.';
    end if;

    v_amount := (p_payload->>'unit_cost')::numeric;
    if v_amount is null or v_amount < 0 or v_amount > 1000000 or nullif(trim(p_payload->>'note'),'') is null then
      raise exception 'Indica precio histórico y sustento.';
    end if;

    update public.project_material_costs
    set unit_cost = v_amount,
        valued_by = v_user,
        valued_at = now(),
        valuation_note = p_payload->>'note'
    where id = v_cost.id;

    v_id := v_cost.id;

  else
    raise exception 'Operación inválida.';
  end if;

  return v_id;
end;
$$;

-- 5. RPC Actualizado: nexo_project_balance con métricas completas y consistentes
create or replace function public.nexo_project_balance(p_project_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project public.projects%rowtype;
  v_costs jsonb;
  v_requests jsonb;
  v_history jsonb;
  v_spent numeric;
  v_missing integer;
  v_committed numeric := 0;
  v_delivered numeric := 0;
  v_remaining numeric;
begin
  select * into v_project
  from public.projects
  where id = p_project_id and deleted_at is null;

  if auth.uid() is null or not found or not private.can_access_project(p_project_id) or not (
    private.has_permission(v_project.organization_id, 'report.view', p_project_id, v_project.area_id)
    or private.has_permission(v_project.organization_id, 'project.manage', p_project_id, v_project.area_id)
    or private.has_permission(v_project.organization_id, 'material.manage_stock', p_project_id, v_project.area_id)
    or private.has_permission(v_project.organization_id, 'project.manage_budget', p_project_id, v_project.area_id)
    or private.has_permission(v_project.organization_id, 'organization.manage')
  ) then
    raise exception 'No puedes consultar el balance de este proyecto.';
  end if;

  -- 1. Ejecutado: suma de compras aprobadas (imputadas a project_material_costs)
  select coalesce(sum(amount), 0), count(*) filter (where unit_cost is null)
  into v_spent, v_missing
  from public.project_material_costs
  where project_id = p_project_id;

  -- 2. Comprometido: valor de ítems aprobados pendientes de entregar
  select coalesce(sum(
    coalesce(i.quantity_approved, i.quantity_requested) *
    coalesce(i.unit_cost, (select standard_cost from public.materials where id = i.material_id), 0)
  ), 0) into v_committed
  from public.material_request_items i
  join public.material_requests r on r.id = i.request_id
  where r.project_id = p_project_id
    and r.status_code in ('approved', 'reserved', 'partial');

  -- 3. Entregado a obra: valor de materiales entregados (no suma al ejecutado)
  select coalesce(sum(
    coalesce(i.quantity_delivered, 0) *
    coalesce(i.unit_cost, (select standard_cost from public.materials where id = i.material_id), 0)
  ), 0) into v_delivered
  from public.material_request_items i
  join public.material_requests r on r.id = i.request_id
  where r.project_id = p_project_id;

  -- 4. Disponible (remaining)
  v_remaining := case
    when v_missing = 0 and v_project.budget is not null then v_project.budget - v_spent
    else null
  end;

  -- 5. Detalle de costos
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', c.id,
      'material', m.name,
      'sku', m.sku,
      'quantity', c.quantity,
      'unit', m.unit_of_measure,
      'unit_cost', c.unit_cost,
      'amount', c.amount,
      'date', c.recorded_at,
      'type', s.movement_type_code,
      'warehouse', w.name,
      'note', c.valuation_note
    ) order by c.recorded_at desc, c.id
  ), '[]'::jsonb) into v_costs
  from public.project_material_costs c
  join public.stock_movements s on s.id = c.movement_id
  join public.materials m on m.id = s.material_id
  join public.warehouses w on w.id = s.warehouse_id
  where c.project_id = p_project_id;

  -- 6. Solicitudes de ampliación
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', r.id,
      'project_id', r.project_id,
      'amount', r.amount,
      'reason', r.reason,
      'status', r.status,
      'support_document_path', r.support_document_path,
      'purchase_id', r.purchase_id,
      'requested_by', r.requested_by,
      'created_at', r.created_at,
      'decided_by', r.decided_by,
      'decided_at', r.decided_at,
      'decision_note', r.decision_note
    ) order by r.created_at desc, r.id
  ), '[]'::jsonb) into v_requests
  from public.project_budget_requests r
  where r.project_id = p_project_id;

  -- 7. Historial append-only de modificaciones de presupuesto
  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', h.id,
      'previous_amount', h.previous_amount,
      'new_amount', h.new_amount,
      'delta_amount', h.delta_amount,
      'reason', h.reason,
      'budget_request_id', h.budget_request_id,
      'changed_by', p.display_name,
      'created_at', h.created_at
    ) order by h.created_at desc, h.id
  ), '[]'::jsonb) into v_history
  from public.project_budget_history h
  join public.profiles p on p.id = h.changed_by
  where h.project_id = p_project_id;

  return jsonb_build_object(
    'project_id', v_project.id,
    'name', v_project.name,
    'budget', v_project.budget,
    'spent', v_spent,
    'missing', v_missing,
    'remaining', v_remaining,
    'committed', v_committed,
    'delivered_to_site', v_delivered,
    'costs', v_costs,
    'requests', v_requests,
    'history', v_history
  );
end;
$$;

-- 6. Grants
grant select on public.project_budget_history to authenticated;
grant select on public.project_budget_requests to authenticated;
grant execute on function public.nexo_budget_command(text, jsonb) to authenticated;
grant execute on function public.nexo_project_balance(uuid) to authenticated;

commit;
