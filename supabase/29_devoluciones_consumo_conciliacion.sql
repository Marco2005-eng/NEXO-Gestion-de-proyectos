-- =============================================================================
-- FASE 6: DEVOLUCIONES, CONSUMO, CONCILIACIÓN Y CIERRE
-- Migración 29: Vales de devolución (VD-YYYY-NNNNNN), verificación en almacén,
-- separación de funciones (SoD), informe de consumo verificado,
-- conciliación en cero y cierre con justificación administrativa.
-- =============================================================================

begin;

-- 1. Contador correlativo para Vales de Devolución (VD-YYYY-NNNNNN)
create table if not exists public.return_voucher_counters (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  year integer not null check (year between 2000 and 2100),
  last_number integer not null default 0 check (last_number >= 0),
  created_at timestamptz not null default now(),
  primary key (organization_id, year)
);

alter table public.return_voucher_counters enable row level security;

drop policy if exists "return_voucher_counters_select" on public.return_voucher_counters;
create policy "return_voucher_counters_select" on public.return_voucher_counters
  for select to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = auth.uid() and status = 'active'
    )
  );

-- Función generadora atómica del correlativo VD-YYYY-NNNNNN
create or replace function private.nexo_next_return_voucher_number(p_org_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year integer := extract(year from now())::integer;
  v_next integer;
begin
  insert into public.return_voucher_counters (organization_id, year, last_number)
  values (p_org_id, v_year, 1)
  on conflict (organization_id, year)
  do update set last_number = public.return_voucher_counters.last_number + 1
  returning last_number into v_next;

  return 'VD-' || v_year::text || '-' || lpad(v_next::text, 6, '0');
end;
$$;

-- 2. Campos en material_returns
alter table public.material_returns
  add column if not exists voucher_number text unique,
  add column if not exists status text not null default 'registered' check (status in ('registered', 'verified', 'rejected')),
  add column if not exists verified_by_member_id uuid references public.organization_members(id),
  add column if not exists verified_at timestamptz,
  add column if not exists rejection_reason text;

update public.material_returns
set voucher_number = 'VD-HIST-' || id::text,
    status = 'verified'
where voucher_number is null;

-- 3. Campos en material_return_items
alter table public.material_return_items
  add column if not exists qty_declared numeric(18,4) not null default 0 check (qty_declared >= 0),
  add column if not exists qty_received_good numeric(18,4) not null default 0 check (qty_received_good >= 0),
  add column if not exists qty_received_damaged numeric(18,4) not null default 0 check (qty_received_damaged >= 0),
  add column if not exists qty_missing numeric(18,4) not null default 0 check (qty_missing >= 0),
  add column if not exists condition_notes text;

update public.material_return_items
set qty_declared = quantity
where qty_declared = 0 and quantity > 0;

update public.material_return_items
set qty_received_good = quantity
where condition = 'good' and qty_received_good = 0;

update public.material_return_items
set qty_received_damaged = quantity
where condition in ('damaged', 'in_repair') and qty_received_damaged = 0;

-- 4. Campos en material_usage_reports
alter table public.material_usage_reports
  add column if not exists status text not null default 'pending_verification' check (status in ('pending_verification', 'verified', 'rejected')),
  add column if not exists rejection_reason text,
  add column if not exists verified_by_member_id uuid references public.organization_members(id),
  add column if not exists verified_at timestamptz;

update public.material_usage_reports
set status = 'verified',
    verified_by_member_id = approved_by_member_id,
    verified_at = approved_at
where approved_at is not null and status = 'pending_verification';

-- 5. Transiciones permitidas adicionales para material_requests
insert into public.material_request_status_transitions (from_status, to_status, requires_comment)
values
  ('delivered', 'closed', false),
  ('delivered', 'returned', false),
  ('received', 'returned', false),
  ('in_use', 'returned', false),
  ('received', 'closed', false),
  ('in_use', 'closed', false),
  ('usage_reported', 'closed', false),
  ('returned', 'closed', false)
on conflict (from_status, to_status) do nothing;

-- 6. Vista actualizada de saldos de ítems de solicitud de materiales
create or replace view public.material_request_item_balances with (security_invoker = true) as
select
  i.id as request_item_id,
  i.request_id,
  r.project_id,
  i.material_id,
  m.sku,
  m.name as material_name,
  m.unit_of_measure,
  m.material_kind,
  m.requires_return,
  m.requires_usage_report,
  i.quantity_requested,
  coalesce(i.quantity_approved, 0) as quantity_approved,
  i.quantity_reserved,
  i.quantity_delivered,
  coalesce((
    select sum(di.quantity)
    from public.material_delivery_items di
    join public.material_deliveries d on d.id = di.delivery_id
    where di.request_item_id = i.id and d.confirmed_at is not null
  ), 0) as quantity_confirmed,
  coalesce((
    select sum(ri.quantity)
    from public.material_return_items ri
    join public.material_returns ret on ret.id = ri.return_id
    where ri.request_item_id = i.id and ret.status in ('verified', 'registered')
  ), 0) as quantity_returned,
  coalesce((
    select sum(coalesce(nullif(ri.qty_received_good, 0), case when ri.condition = 'good' then ri.quantity else 0 end))
    from public.material_return_items ri
    join public.material_returns ret on ret.id = ri.return_id
    where ri.request_item_id = i.id and ret.status = 'verified'
  ), 0) as quantity_returned_good,
  coalesce((
    select sum(ui.quantity_used)
    from public.material_usage_report_items ui
    join public.material_usage_reports u on u.id = ui.usage_report_id
    where ui.request_item_id = i.id and u.request_id = i.request_id
  ), 0) as quantity_used,
  coalesce((
    select sum(ui.quantity_remaining)
    from public.material_usage_report_items ui
    join public.material_usage_reports u on u.id = ui.usage_report_id
    where ui.request_item_id = i.id and u.request_id = i.request_id
  ), 0) as quantity_remaining,
  case when m.material_kind = 'returnable' then greatest(
    i.quantity_delivered - coalesce((
      select sum(ri.quantity)
      from public.material_return_items ri
      join public.material_returns ret on ret.id = ri.return_id
      where ri.request_item_id = i.id and ret.status in ('verified', 'registered')
    ), 0),
    0
  ) else 0 end as quantity_pending_return,
  greatest(
    i.quantity_delivered - coalesce((
      select sum(di.quantity)
      from public.material_delivery_items di
      join public.material_deliveries d on d.id = di.delivery_id
      where di.request_item_id = i.id and d.confirmed_at is not null
    ), 0),
    0
  ) as quantity_pending_confirmation,
  coalesce((
    select sum(coalesce(nullif(ri.qty_received_damaged, 0), case when ri.condition in ('damaged', 'in_repair') then ri.quantity else 0 end))
    from public.material_return_items ri
    join public.material_returns ret on ret.id = ri.return_id
    where ri.request_item_id = i.id and ret.status = 'verified'
  ), 0) as quantity_returned_damaged,
  coalesce((
    select sum(ui.quantity_used)
    from public.material_usage_report_items ui
    join public.material_usage_reports u on u.id = ui.usage_report_id
    where ui.request_item_id = i.id and u.request_id = i.request_id and u.status = 'verified'
  ), 0) as quantity_used_verified,
  greatest(
    i.quantity_delivered - (
      coalesce((
        select sum(ui.quantity_used)
        from public.material_usage_report_items ui
        join public.material_usage_reports u on u.id = ui.usage_report_id
        where ui.request_item_id = i.id and u.request_id = i.request_id and u.status = 'verified'
      ), 0)
      + coalesce((
        select sum(coalesce(nullif(ri.qty_received_good + ri.qty_received_damaged + ri.qty_missing, 0), ri.quantity))
        from public.material_return_items ri
        join public.material_returns ret on ret.id = ri.return_id
        where ri.request_item_id = i.id and ret.status = 'verified'
      ), 0)
    ),
    0
  ) as quantity_unjustified
from public.material_request_items i
join public.material_requests r on r.id = i.request_id
join public.materials m on m.id = i.material_id;

grant select on public.material_request_item_balances to authenticated;

-- 7. Actualización integral de nexo_material_flow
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
  v_return public.material_returns%rowtype;
  v_return_item public.material_return_items%rowtype;
  v_usage public.material_usage_reports%rowtype;
  v_entry jsonb;
  v_items jsonb;
  v_qty numeric;
  v_used numeric;
  v_remaining numeric;
  v_good numeric;
  v_damaged numeric;
  v_missing numeric;
  v_diff numeric;
  v_warehouse uuid;
  v_id uuid;
  v_return_id uuid;
  v_usage_id uuid;
  v_project_id uuid;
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
  v_comment text;
  v_justification text;
  v_reason text;
  v_decision text;
  v_already_reported numeric;
  v_max_available numeric;
begin
  if v_user is null then raise exception 'Debes iniciar sesión.'; end if;
  if p_payload is null or p_command not in (
    'deliver', 'receive', 'record_attempt', 'regenerate_code', 'cancel',
    'release_reservation', 'return', 'return_register', 'return_verify',
    'usage', 'usage_report', 'usage_verify', 'close'
  ) then
    raise exception 'Operación no disponible.';
  end if;

  -- ---------------------------------------------------------------------------
  -- Subflujos independientes de request_id directo: return_verify y usage_verify
  -- ---------------------------------------------------------------------------
  if p_command = 'return_verify' then
    v_return_id := nullif(p_payload->>'return_id', '')::uuid;
    if v_return_id is null then raise exception 'Identificador de devolución no proporcionado.'; end if;

    select * into v_return
    from public.material_returns
    where id = v_return_id
    for update;
    if not found then raise exception 'Devolución no encontrada.'; end if;

    v_member := private.current_member_id(v_return.organization_id);
    if v_member is null then raise exception 'No eres miembro activo de esta organización.'; end if;

    -- Separación estricta de funciones (SoD): el verificador != quien registró la devolución
    if v_return.returned_by_member_id = v_member and not private.is_platform_admin(v_user) then
      raise exception 'El verificador debe ser distinto de quien registró la devolución (SoD).';
    end if;

    -- Permiso de verificación de almacén
    select project_id into v_project_id from public.material_requests where id = v_return.request_id;
    if not private.has_permission(v_return.organization_id, 'material.manage_stock', v_project_id)
       and not private.has_permission(v_return.organization_id, 'material.return_verify', v_project_id)
       and not private.has_permission(v_return.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para verificar devoluciones en almacén.';
    end if;

    if v_return.status <> 'registered' then
      raise exception 'Esta devolución ya fue procesada (%s).', v_return.status;
    end if;

    v_decision := coalesce(nullif(trim(p_payload->>'decision'), ''), 'verified');
    if v_decision not in ('verified', 'rejected') then
      raise exception 'Decisión inválida. Debe ser verified o rejected.';
    end if;

    if v_decision = 'rejected' then
      v_reason := nullif(trim(p_payload->>'reason'), '');
      if v_reason is null or length(v_reason) < 10 then
        raise exception 'El motivo de rechazo debe tener al menos 10 caracteres.';
      end if;

      update public.material_returns
      set status = 'rejected',
          rejection_reason = v_reason,
          verified_by_member_id = v_member,
          verified_at = now()
      where id = v_return.id;

      perform public.log_audit_event(
        v_return.organization_id, 'material_return', v_return.id, 'return_rejected',
        'registered', 'rejected', v_reason,
        jsonb_build_object('return_id', v_return.id, 'request_id', v_return.request_id)
      );

      return jsonb_build_object('id', v_return.id, 'status', 'rejected');
    end if;

    -- Verificación positiva: procesar ítems y mover stock para buen estado
    if p_payload->'items' is not null and jsonb_typeof(p_payload->'items') = 'array' then
      for v_entry in select * from jsonb_array_elements(p_payload->'items') loop
        v_good := coalesce(nullif(v_entry->>'qty_received_good', '')::numeric, 0);
        v_damaged := coalesce(nullif(v_entry->>'qty_received_damaged', '')::numeric, 0);
        v_missing := coalesce(nullif(v_entry->>'qty_missing', '')::numeric, 0);
        if v_good < 0 or v_damaged < 0 or v_missing < 0 then
          raise exception 'Cantidades recibidas no pueden ser negativas.';
        end if;

        select * into v_return_item
        from public.material_return_items
        where return_id = v_return.id
          and (id = nullif(v_entry->>'item_id', '')::uuid or request_item_id = nullif(v_entry->>'request_item_id', '')::uuid)
        for update;
        if not found then raise exception 'Ítem de devolución no encontrado.'; end if;

        if (v_good + v_damaged + v_missing) > v_return_item.qty_declared then
          raise exception 'La suma verificada (%s) supera la cantidad declarada (%s).', (v_good + v_damaged + v_missing), v_return_item.qty_declared;
        end if;

        update public.material_return_items
        set qty_received_good = v_good,
            qty_received_damaged = v_damaged,
            qty_missing = v_missing,
            condition_notes = nullif(trim(v_entry->>'condition_notes'), ''),
            condition = case when v_damaged > 0 then 'damaged' when v_missing > 0 then 'lost' else 'good' end
        where id = v_return_item.id;

        -- Solo el material recibido en buen estado ingresa a stock disponible
        if v_good > 0 then
          insert into public.stock_movements (
            organization_id, material_id, warehouse_id, movement_type_code,
            quantity, quantity_delta, balance_after, reference_type, reference_id,
            project_id, request_id, recorded_by, reason
          ) values (
            v_return.organization_id, v_return_item.material_id, v_return.warehouse_id, 'return',
            v_good, 0, 0, 'material_return', v_return.id,
            (select project_id from public.material_requests where id = v_return.request_id),
            v_return.request_id, v_user, 'Devolución verificada en buen estado (' || v_return.voucher_number || ')'
          );
        end if;
      end loop;
    else
      -- Si no se envió desglose individual, verificar cantidades declaradas asumiendo buen estado
      for v_return_item in
        select * from public.material_return_items where return_id = v_return.id for update
      loop
        v_good := v_return_item.qty_declared;
        update public.material_return_items
        set qty_received_good = v_good,
            condition = 'good'
        where id = v_return_item.id;

        if v_good > 0 then
          insert into public.stock_movements (
            organization_id, material_id, warehouse_id, movement_type_code,
            quantity, quantity_delta, balance_after, reference_type, reference_id,
            project_id, request_id, recorded_by, reason
          ) values (
            v_return.organization_id, v_return_item.material_id, v_return.warehouse_id, 'return',
            v_good, 0, 0, 'material_return', v_return.id,
            (select project_id from public.material_requests where id = v_return.request_id),
            v_return.request_id, v_user, 'Devolución verificada en buen estado (' || v_return.voucher_number || ')'
          );
        end if;
      end loop;
    end if;

    update public.material_returns
    set status = 'verified',
        verified_by_member_id = v_member,
        verified_at = now()
    where id = v_return.id;

    perform public.log_audit_event(
      v_return.organization_id, 'material_return', v_return.id, 'return_verified',
      'registered', 'verified', null,
      jsonb_build_object('return_id', v_return.id, 'voucher_number', v_return.voucher_number, 'request_id', v_return.request_id)
    );

    return jsonb_build_object('id', v_return.id, 'status', 'verified', 'voucher_number', v_return.voucher_number);
  end if;

  if p_command = 'usage_verify' then
    v_usage_id := nullif(p_payload->>'usage_report_id', '')::uuid;
    if v_usage_id is null then raise exception 'Identificador de informe de consumo no proporcionado.'; end if;

    select * into v_usage
    from public.material_usage_reports
    where id = v_usage_id
    for update;
    if not found then raise exception 'Informe de consumo no encontrado.'; end if;

    v_member := private.current_member_id(v_usage.organization_id);
    if v_member is null then raise exception 'No eres miembro activo de esta organización.'; end if;

    -- Separación estricta de funciones (SoD): supervisor != quien reporta
    if v_usage.reported_by_member_id = v_member and not private.is_platform_admin(v_user) then
      raise exception 'El verificador debe ser distinto de quien reportó el consumo (SoD).';
    end if;

    -- Permiso de supervisor o administrador
    select project_id into v_project_id from public.material_requests where id = v_usage.request_id;
    if not private.has_permission(v_usage.organization_id, 'task.review', v_project_id)
       and not private.has_permission(v_usage.organization_id, 'material.approve', v_project_id)
       and not private.has_permission(v_usage.organization_id, 'project.manage', v_project_id)
       and not private.has_permission(v_usage.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para verificar informes de consumo.';
    end if;

    if v_usage.status <> 'pending_verification' then
      raise exception 'Este informe de consumo ya fue verificado o rechazado (%s).', v_usage.status;
    end if;

    v_decision := coalesce(nullif(trim(p_payload->>'decision'), ''), 'verified');
    if v_decision not in ('verified', 'rejected') then
      raise exception 'Decisión inválida. Debe ser verified o rejected.';
    end if;

    if v_decision = 'rejected' then
      v_reason := nullif(trim(p_payload->>'reason'), '');
      if v_reason is null or length(v_reason) < 10 then
        raise exception 'El motivo de rechazo debe tener al menos 10 caracteres.';
      end if;

      update public.material_usage_reports
      set status = 'rejected',
          rejection_reason = v_reason,
          verified_by_member_id = v_member,
          verified_at = now()
      where id = v_usage.id;

      perform public.log_audit_event(
        v_usage.organization_id, 'material_usage_report', v_usage.id, 'usage_rejected',
        'pending_verification', 'rejected', v_reason,
        jsonb_build_object('usage_report_id', v_usage.id, 'request_id', v_usage.request_id)
      );

      return jsonb_build_object('id', v_usage.id, 'status', 'rejected');
    end if;

    update public.material_usage_reports
    set status = 'verified',
        approved_by_member_id = v_member,
        approved_at = now(),
        verified_by_member_id = v_member,
        verified_at = now()
    where id = v_usage.id;

    perform public.log_audit_event(
      v_usage.organization_id, 'material_usage_report', v_usage.id, 'usage_verified',
      'pending_verification', 'verified', null,
      jsonb_build_object('usage_report_id', v_usage.id, 'request_id', v_usage.request_id)
    );

    return jsonb_build_object('id', v_usage.id, 'status', 'verified');
  end if;

  -- ---------------------------------------------------------------------------
  -- Operaciones dependientes de la solicitud de materiales
  -- ---------------------------------------------------------------------------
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

    v_voucher_number := private.nexo_next_delivery_voucher_number(v_request.organization_id);
    v_code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');

    insert into public.material_deliveries (
      organization_id, request_id, warehouse_id, delivered_by_member_id,
      received_by_member_id, delivery_number, voucher_number,
      confirmation_code_hash, notes, code_expires_at, code_attempts
    ) values (
      v_request.organization_id, v_request.id, v_warehouse, v_member,
      v_request.requested_by_member_id,
      v_voucher_number, v_voucher_number,
      encode(extensions.digest(v_code, 'sha256'), 'hex'),
      nullif(trim(p_payload->>'notes'), ''),
      now() + interval '72 hours',
      0
    ) returning id into v_id;

    for v_entry in select * from jsonb_array_elements(v_items) loop
      v_qty := nullif(v_entry->>'quantity', '')::numeric;
      if v_qty is null or v_qty <= 0 then raise exception 'Cantidad de entrega inválida.'; end if;

      select * into v_item
      from public.material_request_items
      where id = nullif(v_entry->>'request_item_id', '')::uuid and request_id = v_request.id
      for update;
      if not found then raise exception 'El material no pertenece a la solicitud.'; end if;
      if v_qty > v_item.quantity_reserved then
        raise exception 'La entrega supera la cantidad reservada para el material.';
      end if;

      select material_kind into v_kind from public.materials where id = v_item.material_id;
      v_due_date := nullif(v_entry->>'returnable_due_date', '')::date;
      if v_kind = 'returnable' then
        if v_due_date is null then
          raise exception 'Los materiales retornables y herramientas exigen una fecha límite de devolución.';
        end if;
        if v_due_date < current_date then
          raise exception 'La fecha límite de devolución no puede ser anterior a hoy.';
        end if;
      end if;

      insert into public.material_delivery_items (
        delivery_id, request_item_id, material_id, quantity, returnable_due_date
      ) values (
        v_id, v_item.id, v_item.material_id, v_qty, v_due_date
      );

      insert into public.stock_movements (
        organization_id, material_id, warehouse_id, movement_type_code,
        quantity, quantity_delta, balance_after, reference_type, reference_id,
        project_id, request_id, recorded_by, reason
      ) values (
        v_request.organization_id, v_item.material_id, v_warehouse, 'delivery',
        v_qty, 0, 0, 'material_delivery', v_id,
        v_project.id, v_request.id, v_user, 'Entrega de material con vale ' || v_voucher_number
      );

      update public.material_request_items
      set quantity_reserved = quantity_reserved - v_qty,
          quantity_delivered = quantity_delivered + v_qty
      where id = v_item.id;
    end loop;

    select coalesce(sum(quantity_reserved), 0) into v_pending
    from public.material_request_items where request_id = v_request.id;

    v_status := case when v_pending = 0 then 'delivered' else 'partially_delivered' end;
    update public.material_requests
    set status_code = v_status, updated_at = now()
    where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'deliver',
      v_request.status_code, v_status, null,
      jsonb_build_object('delivery_id', v_id, 'voucher_number', v_voucher_number, 'pending_reserved', v_pending)
    );

    return jsonb_build_object(
      'delivery_id', v_id,
      'code', v_code,
      'status', v_status,
      'voucher_number', v_voucher_number
    );

  -- ---------------------------------------------------------------------------
  -- RECORD_ATTEMPT: Registra intento fallido de confirmación
  -- ---------------------------------------------------------------------------
  elsif p_command = 'record_attempt' then
    v_id := nullif(p_payload->>'delivery_id', '')::uuid;
    if v_id is null then raise exception 'Identificador de entrega no proporcionado.'; end if;

    select * into v_delivery
    from public.material_deliveries
    where id = v_id and request_id = v_request.id
    for update;
    if not found then raise exception 'Entrega no encontrada.'; end if;

    v_count := coalesce(v_delivery.code_attempts, 0) + 1;
    if v_count > 5 then v_count := 5; end if;

    update public.material_deliveries
    set code_attempts = v_count
    where id = v_delivery.id;

    return jsonb_build_object('attempts', v_count, 'locked', (v_count >= 5));

  -- ---------------------------------------------------------------------------
  -- RECEIVE: Confirmación de recepción con código de seguridad
  -- ---------------------------------------------------------------------------
  elsif p_command = 'receive' then
    if v_request.requested_by_member_id <> v_member
       and not private.has_permission(v_request.organization_id, 'organization.manage')
       and not private.is_platform_admin(v_user) then
      raise exception 'Solo el solicitante o un administrador puede confirmar la recepción.';
    end if;

    v_id := nullif(p_payload->>'delivery_id', '')::uuid;
    if v_id is null then
      select id into v_id
      from public.material_deliveries
      where request_id = v_request.id and confirmed_at is null
      order by delivered_at desc limit 1;
    end if;
    if v_id is null then raise exception 'No hay entregas pendientes de confirmación.'; end if;

    select * into v_delivery
    from public.material_deliveries
    where id = v_id and request_id = v_request.id
    for update;
    if not found then raise exception 'Entrega no disponible.'; end if;
    if v_delivery.confirmed_at is not null then
      raise exception 'Esta entrega ya fue confirmada previamente.';
    end if;

    if coalesce(v_delivery.code_attempts, 0) >= 5 then
      raise exception 'El código ha superado el límite de 5 intentos fallidos y está bloqueado. Solicita al almacén la regeneración del código.';
    end if;

    if v_delivery.code_expires_at is not null and now() > v_delivery.code_expires_at then
      raise exception 'El código de confirmación ha caducado (plazo de 72 horas vencido). Solicita al almacén la regeneración del código.';
    end if;

    v_code := nullif(trim(p_payload->>'code'), '');
    if v_delivery.confirmation_code_hash is not null then
      if v_code is null or length(v_code) <> 6 then
        raise exception 'Ingresa el código de confirmación de 6 dígitos proporcionado por el almacén.';
      end if;
      if encode(extensions.digest(v_code, 'sha256'), 'hex') <> v_delivery.confirmation_code_hash then
        raise exception 'Código de confirmación incorrecto.';
      end if;
    end if;

    update public.material_deliveries
    set confirmed_at = now(),
        received_by_member_id = v_member
    where id = v_delivery.id;

    select count(*) into v_count
    from public.material_deliveries
    where request_id = v_request.id and confirmed_at is null;

    if v_count = 0 and v_request.status_code = 'delivered' then
      update public.material_requests
      set status_code = 'received', received_at = now(), updated_at = now()
      where id = v_request.id;
      v_status := 'received';
    else
      v_status := v_request.status_code;
    end if;

    perform public.log_audit_event(
      v_request.organization_id, 'material_delivery', v_delivery.id, 'receive',
      v_request.status_code, v_status, null,
      jsonb_build_object('delivery_id', v_delivery.id, 'all_confirmed', (v_count = 0))
    );

    return jsonb_build_object('id', v_delivery.id, 'received', (v_count = 0), 'status', v_status);

  -- ---------------------------------------------------------------------------
  -- REGENERATE_CODE: Almacén regenera código caducado o bloqueado
  -- ---------------------------------------------------------------------------
  elsif p_command = 'regenerate_code' then
    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage') then
      raise exception 'Solo el almacenero o administrador puede regenerar el código de confirmación.';
    end if;

    v_id := nullif(p_payload->>'delivery_id', '')::uuid;
    select * into v_delivery
    from public.material_deliveries
    where id = v_id and request_id = v_request.id
    for update;
    if not found then raise exception 'Entrega no encontrada.'; end if;
    if v_delivery.confirmed_at is not null then
      raise exception 'Esta entrega ya fue confirmada.';
    end if;

    v_new_code := lpad((floor(random() * 900000) + 100000)::int::text, 6, '0');

    update public.material_deliveries
    set confirmation_code_hash = encode(extensions.digest(v_new_code, 'sha256'), 'hex'),
        code_expires_at = now() + interval '72 hours',
        code_attempts = 0
    where id = v_delivery.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_delivery', v_delivery.id, 'regenerate_code',
      null, null, 'Regeneración autorizada por almacén tras caducidad o bloqueo',
      jsonb_build_object('delivery_id', v_delivery.id)
    );

    return jsonb_build_object(
      'delivery_id', v_delivery.id,
      'code', v_new_code,
      'expires_at', (now() + interval '72 hours')
    );

  -- ---------------------------------------------------------------------------
  -- CANCEL: Cancelación de solicitud y liberación de reservas
  -- ---------------------------------------------------------------------------
  elsif p_command = 'cancel' then
    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'material.approve', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage')
       and v_request.requested_by_member_id <> v_member then
      raise exception 'No tienes permiso para cancelar esta solicitud.';
    end if;

    v_comment := nullif(trim(p_payload->>'comment'), '');
    if v_comment is null or length(v_comment) < 10 then
      raise exception 'Para cancelar la solicitud se requiere un motivo escrito de al menos 10 caracteres.';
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
        v_item.quantity_reserved, 0, 0, 'material_request', v_request.id,
        v_project.id, v_request.id, v_user, 'Cancelación de solicitud: ' || v_comment
      );
      update public.material_request_items set quantity_reserved = 0 where id = v_item.id;
    end loop;

    update public.material_requests
    set status_code = 'cancelled', updated_at = now()
    where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'cancel',
      v_request.status_code, 'cancelled', v_comment, null
    );

    return jsonb_build_object('id', v_request.id, 'status', 'cancelled');

  -- ---------------------------------------------------------------------------
  -- RELEASE_RESERVATION: Liberación de reserva estancada sin cancelar solicitud
  -- ---------------------------------------------------------------------------
  elsif p_command = 'release_reservation' then
    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'material.approve', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage') then
      raise exception 'No tienes permiso para liberar reservas de stock.';
    end if;

    v_comment := nullif(trim(p_payload->>'comment'), '');
    if v_comment is null or length(v_comment) < 10 then
      raise exception 'Para liberar reservas se requiere un motivo de al menos 10 caracteres.';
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
        v_item.quantity_reserved, 0, 0, 'material_request', v_request.id,
        v_project.id, v_request.id, v_user, 'Liberación de reserva estancada: ' || v_comment
      );
      update public.material_request_items set quantity_reserved = 0 where id = v_item.id;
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
  -- RETURN / RETURN_REGISTER: Solicitante declara devolución -> emite VD-YYYY-NNNNNN
  -- (Si el almacenero registra directamente con confirmación física, verifica en un solo paso)
  -- ---------------------------------------------------------------------------
  elsif p_command in ('return', 'return_register') then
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

    v_voucher_number := private.nexo_next_return_voucher_number(v_request.organization_id);

    -- Determinar si es registro por solicitante (registered) o recepción directa por almacén
    v_status := 'registered';
    if p_command = 'return'
       and (private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
            or private.has_permission(v_request.organization_id, 'organization.manage'))
       and v_member <> v_request.requested_by_member_id then
      -- Almacenero recibiendo físicamente la devolución del solicitante (SoD verificado)
      v_status := 'verified';
    end if;

    insert into public.material_returns (
      organization_id, request_id, warehouse_id, returned_by_member_id,
      received_by_member_id, notes, voucher_number, status,
      verified_by_member_id, verified_at
    ) values (
      v_request.organization_id, v_request.id, v_warehouse, v_request.requested_by_member_id,
      v_member, nullif(trim(p_payload->>'notes'), ''), v_voucher_number, v_status,
      case when v_status = 'verified' then v_member else null end,
      case when v_status = 'verified' then now() else null end
    ) returning id into v_id;

    for v_entry in select * from jsonb_array_elements(p_payload->'items') loop
      v_qty := nullif(v_entry->>'quantity', '')::numeric;
      if v_qty is null or v_qty <= 0 then raise exception 'Cantidad de devolución inválida.'; end if;

      select * into v_item
      from public.material_request_items
      where id = nullif(v_entry->>'request_item_id', '')::uuid and request_id = v_request.id
      for update;
      if not found then raise exception 'El material no pertenece a la solicitud.'; end if;

      -- Validar límite de devolución: devolución <= entregado - ya devuelto
      select coalesce(sum(quantity), 0) into v_already_reported
      from public.material_return_items ri
      join public.material_returns r on r.id = ri.return_id
      where ri.request_item_id = v_item.id and r.status in ('registered', 'verified');

      if (v_qty + v_already_reported) > v_item.quantity_delivered then
        raise exception 'La cantidad a devolver (%s) supera lo pendiente de devolución.', v_qty;
      end if;

      v_condition := coalesce(nullif(trim(v_entry->>'condition'), ''), 'good');
      if v_condition not in ('good', 'damaged', 'lost', 'in_repair', 'maintenance_required') then
        raise exception 'Estado del material devuelto inválido.';
      end if;

      insert into public.material_return_items (
        return_id, request_item_id, material_id, quantity, condition,
        qty_declared,
        qty_received_good,
        qty_received_damaged
      ) values (
        v_id, v_item.id, v_item.material_id, v_qty, v_condition,
        v_qty,
        case when v_status = 'verified' and v_condition = 'good' then v_qty else 0 end,
        case when v_status = 'verified' and v_condition <> 'good' then v_qty else 0 end
      );

      -- Si es verificación directa en almacén, solo el buen estado vuelve a stock
      if v_status = 'verified' and v_condition = 'good' then
        insert into public.stock_movements (
          organization_id, material_id, warehouse_id, movement_type_code,
          quantity, quantity_delta, balance_after, reference_type, reference_id,
          project_id, request_id, recorded_by, reason
        ) values (
          v_request.organization_id, v_item.material_id, v_warehouse, 'return',
          v_qty, 0, 0, 'material_return', v_id,
          v_project.id, v_request.id, v_user, 'Devolución verificada en buen estado (' || v_voucher_number || ')'
        );
      end if;
    end loop;

    -- Actualizar estado de la solicitud si todo fue devuelto
    select coalesce(sum(quantity_pending_return), 0) into v_pending
    from public.material_request_item_balances
    where request_id = v_request.id;

    if v_pending = 0 and v_status = 'verified' then
      update public.material_requests set status_code = 'returned', updated_at = now() where id = v_request.id;
    end if;

    perform public.log_audit_event(
      v_request.organization_id, 'material_return', v_id,
      case when v_status = 'verified' then 'return_verified' else 'return_registered' end,
      v_request.status_code, v_status, null,
      jsonb_build_object('return_id', v_id, 'voucher_number', v_voucher_number, 'request_id', v_request.id)
    );

    return jsonb_build_object(
      'id', v_id,
      'status', v_status,
      'voucher_number', v_voucher_number,
      'pending_return', v_pending
    );

  -- ---------------------------------------------------------------------------
  -- USAGE / USAGE_REPORT: Reporte de consumo de materiales
  -- ---------------------------------------------------------------------------
  elsif p_command in ('usage', 'usage_report') then
    if v_request.requested_by_member_id <> v_member
       and not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage') then
      raise exception 'Solo el solicitante o almacenero autorizado puede reportar el consumo.';
    end if;

    if jsonb_typeof(p_payload->'items') <> 'array' or jsonb_array_length(p_payload->'items') = 0 then
      raise exception 'Ingresa el detalle de consumo por material.';
    end if;

    insert into public.material_usage_reports (
      organization_id, request_id, reported_by_member_id, summary, status
    ) values (
      v_request.organization_id, v_request.id, v_member, nullif(trim(p_payload->>'summary'), ''), 'pending_verification'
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

      -- Validar: consumo + ya reportado <= entregado - devuelto
      select coalesce(sum(ui.quantity_used), 0) into v_already_reported
      from public.material_usage_report_items ui
      join public.material_usage_reports ur on ur.id = ui.usage_report_id
      where ui.request_item_id = v_item.id and ur.status in ('pending_verification', 'verified');

      select coalesce(sum(ri.quantity), 0) into v_pending
      from public.material_return_items ri
      join public.material_returns r on r.id = ri.return_id
      where ri.request_item_id = v_item.id and r.status in ('registered', 'verified');

      v_max_available := v_item.quantity_delivered - v_pending;

      if (v_used + v_already_reported) > v_max_available then
        raise exception 'El consumo supera lo entregado menos devuelto.';
      end if;

      insert into public.material_usage_report_items (
        usage_report_id, request_item_id, quantity_used, quantity_remaining, notes
      ) values (
        v_id, v_item.id, v_used, v_remaining, nullif(trim(v_entry->>'notes'), '')
      );
    end loop;

    update public.material_requests
    set status_code = 'usage_reported', updated_at = now()
    where id = v_request.id and status_code in ('delivered', 'received', 'in_use');

    perform public.log_audit_event(
      v_request.organization_id, 'material_usage_report', v_id, 'usage_reported',
      v_request.status_code, 'usage_reported', null,
      jsonb_build_object('usage_report_id', v_id, 'request_id', v_request.id)
    );

    return jsonb_build_object('id', v_id, 'status', 'usage_reported');

  -- ---------------------------------------------------------------------------
  -- CLOSE: Cierre de solicitud con conciliación en cero o justificación de administrador
  -- ---------------------------------------------------------------------------
  elsif p_command = 'close' then
    if not private.has_permission(v_request.organization_id, 'material.manage_stock', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'material.approve', v_project.id, v_project.area_id)
       and not private.has_permission(v_request.organization_id, 'organization.manage')
       and v_request.requested_by_member_id <> v_member then
      raise exception 'No tienes permiso para cerrar esta solicitud.';
    end if;

    -- Calcular diferencia de conciliación para todos los ítems de la solicitud
    -- Diferencia = entregado - (consumido verificado + devuelto total verificado)
    select coalesce(sum(greatest(
      0,
      i.quantity_delivered - (
        coalesce((
          select sum(ui.quantity_used)
          from public.material_usage_report_items ui
          join public.material_usage_reports ur on ur.id = ui.usage_report_id
          where ui.request_item_id = i.id and ur.status in ('verified', 'pending_verification')
        ), 0)
        + coalesce((
          select sum(coalesce(nullif(ri.qty_received_good + ri.qty_received_damaged + ri.qty_missing, 0), ri.quantity))
          from public.material_return_items ri
          join public.material_returns mr on mr.id = ri.return_id
          where ri.request_item_id = i.id and mr.status in ('verified', 'registered')
        ), 0)
      )
    )), 0) into v_diff
    from public.material_request_items i
    where i.request_id = v_request.id;

    if v_diff > 0 then
      -- Cierre con diferencia: exige rol Administrador y justificación escrita >= 10 caracteres
      if not private.has_permission(v_request.organization_id, 'organization.manage')
         and not private.is_platform_admin(v_user) then
        raise exception 'La solicitud tiene diferencias pendientes de justificar (% unidades). Solo un administrador puede cerrar con justificación.', trim_scale(v_diff);
      end if;

      v_justification := nullif(trim(coalesce(p_payload->>'justification', p_payload->>'comment')), '');
      if v_justification is null or length(v_justification) < 10 then
        raise exception 'Para cerrar una solicitud con diferencias se requiere una justificación escrita de al menos 10 caracteres.';
      end if;

      update public.material_requests
      set status_code = 'closed', closed_at = now(), updated_at = now()
      where id = v_request.id;

      perform public.log_audit_event(
        v_request.organization_id, 'material_request', v_request.id, 'close_with_discrepancy',
        v_request.status_code, 'closed', v_justification,
        jsonb_build_object('unjustified_difference', v_diff)
      );

      return jsonb_build_object('id', v_request.id, 'status', 'closed', 'difference', v_diff);
    end if;

    -- Conciliación en cero: cierre directo
    update public.material_requests
    set status_code = 'closed', closed_at = now(), updated_at = now()
    where id = v_request.id;

    perform public.log_audit_event(
      v_request.organization_id, 'material_request', v_request.id, 'close',
      v_request.status_code, 'closed', null,
      jsonb_build_object('reconciliation', 'balanced')
    );

    return jsonb_build_object('id', v_request.id, 'status', 'closed', 'difference', 0);
  end if;

  raise exception 'Operación no soportada.';
end;
$$;

commit;
