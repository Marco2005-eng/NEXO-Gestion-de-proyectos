-- ============================================================================
-- FASE 4: COMPRAS CON COMPROBANTE Y VERIFICACIÓN EN DOS PASOS
-- ============================================================================
-- 1. Cabecera y detalle de compras de materiales
-- 2. Anti-duplicados por comprobante y hash de archivo
-- 3. Bucket de storage para comprobantes
-- 4. Movimiento de anulación (purchase_reversal) y ajuste de costos
-- 5. RPCs: nexo_save_purchase, nexo_submit_purchase, nexo_verify_purchase, nexo_cancel_purchase
-- 6. Integración con get_my_pending_actions (SoD) y get_system_alerts
-- 7. Migración de compras históricas con legacy_without_voucher = true
-- ============================================================================

begin;

-- Tipo de movimiento para anulación de compras (on_hand -1)
insert into public.stock_movement_types (code, name, on_hand_direction, reserved_direction, requires_reference)
values ('purchase_reversal', 'Anulación de compra', -1, 0, true)
on conflict (code) do update
set on_hand_direction = -1, reserved_direction = 0, requires_reference = true;

-- Ajustar constraint en project_material_costs para permitir reversiones negativas (-item.quantity)
alter table public.project_material_costs drop constraint if exists project_material_costs_quantity_check;
alter table public.project_material_costs add constraint project_material_costs_quantity_check check (quantity <> 0);

-- Tabla principal de compras con comprobante
create table if not exists public.material_purchases (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  warehouse_id uuid not null references public.warehouses(id),
  project_id uuid references public.projects(id),
  status text not null default 'draft' check (status in ('draft', 'pending_verification', 'approved', 'correction_requested', 'rejected', 'blocked_budget', 'cancelled')),
  voucher_type text not null check (voucher_type in ('factura', 'boleta', 'guia_remision', 'recibo', 'otro')),
  voucher_series text not null,
  voucher_number text not null,
  issue_date date not null check (issue_date <= current_date),
  supplier_name text not null,
  supplier_tax_id text not null check (supplier_tax_id ~ '^[0-9]{11}$'),
  currency text not null default 'PEN',
  subtotal numeric(12,2) not null check (subtotal >= 0),
  tax_amount numeric(12,2) not null default 0 check (tax_amount >= 0),
  total numeric(12,2) not null check (total >= 0 and total = round(subtotal + tax_amount, 2)),
  voucher_file_path text,
  voucher_file_sha256 text,
  client_token text,
  created_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  submitted_at timestamptz,
  verified_by uuid references public.profiles(id),
  verified_at timestamptz,
  rejection_reason text,
  cancellation_reason text,
  cancelled_by uuid references public.profiles(id),
  cancelled_at timestamptz,
  legacy_without_voucher boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Índices de búsqueda y anti-duplicados
create index if not exists material_purchases_org_idx on public.material_purchases(organization_id, status);
create index if not exists material_purchases_project_idx on public.material_purchases(project_id) where project_id is not null;

create unique index if not exists uq_purchase_voucher
  on public.material_purchases (organization_id, supplier_tax_id, voucher_type, voucher_series, voucher_number)
  where status not in ('rejected', 'cancelled');

create unique index if not exists uq_purchase_file_hash
  on public.material_purchases (organization_id, voucher_file_sha256)
  where status not in ('rejected', 'cancelled') and voucher_file_sha256 is not null;

create unique index if not exists uq_purchase_client_token
  on public.material_purchases (created_by, client_token)
  where client_token is not null;

-- Tabla de ítems de compra
create table if not exists public.material_purchase_items (
  id uuid primary key default gen_random_uuid(),
  purchase_id uuid not null references public.material_purchases(id) on delete cascade,
  material_id uuid not null references public.materials(id),
  quantity numeric(14,4) not null check (quantity > 0),
  unit_cost numeric(14,4) not null check (unit_cost > 0),
  line_total numeric(14,2) generated always as (round(quantity * unit_cost, 2)) stored,
  created_at timestamptz not null default now()
);

create index if not exists material_purchase_items_purchase_idx on public.material_purchase_items(purchase_id);
create index if not exists material_purchase_items_material_idx on public.material_purchase_items(material_id);

-- Habilitar RLS
alter table public.material_purchases enable row level security;
alter table public.material_purchase_items enable row level security;

drop policy if exists material_purchases_select on public.material_purchases;
create policy material_purchases_select on public.material_purchases for select to authenticated
  using (
    private.is_platform_admin()
    or exists (
      select 1 from public.organization_members m
      where m.organization_id = material_purchases.organization_id
        and m.user_id = auth.uid()
        and m.status = 'active'
    )
  );

drop policy if exists material_purchase_items_select on public.material_purchase_items;
create policy material_purchase_items_select on public.material_purchase_items for select to authenticated
  using (
    exists (
      select 1 from public.material_purchases p
      where p.id = material_purchase_items.purchase_id
        and (
          private.is_platform_admin()
          or exists (
            select 1 from public.organization_members m
            where m.organization_id = p.organization_id
              and m.user_id = auth.uid()
              and m.status = 'active'
          )
        )
    )
  );

grant select on public.material_purchases to authenticated;
grant select on public.material_purchase_items to authenticated;
revoke insert, update, delete on public.material_purchases from authenticated, anon;
revoke insert, update, delete on public.material_purchase_items from authenticated, anon;

-- Storage Bucket para comprobantes
insert into storage.buckets (id, name, public, file_size_limit)
values ('material-vouchers', 'material-vouchers', false, 20971520)
on conflict (id) do update set public = false, file_size_limit = 20971520;

do $$
begin
  if not exists (select 1 from pg_policies where policyname = 'material_vouchers_select_policy' and tablename = 'objects') then
    create policy material_vouchers_select_policy on storage.objects for select to authenticated
      using (bucket_id = 'material-vouchers');
  end if;

  if not exists (select 1 from pg_policies where policyname = 'material_vouchers_insert_policy' and tablename = 'objects') then
    create policy material_vouchers_insert_policy on storage.objects for insert to authenticated
      with check (bucket_id = 'material-vouchers');
  end if;

  if not exists (select 1 from pg_policies where policyname = 'material_vouchers_update_policy' and tablename = 'objects') then
    create policy material_vouchers_update_policy on storage.objects for update to authenticated
      using (bucket_id = 'material-vouchers');
  end if;
end $$;

-- ----------------------------------------------------------------------------
-- RPC 1: Crear o actualizar compra en borrador / enviar a verificación
-- ----------------------------------------------------------------------------
create or replace function public.nexo_save_purchase(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_purchase_id uuid;
  v_org_id uuid;
  v_warehouse_id uuid;
  v_project_id uuid;
  v_voucher_type text;
  v_voucher_series text;
  v_voucher_number text;
  v_issue_date date;
  v_supplier_name text;
  v_supplier_tax_id text;
  v_currency text;
  v_subtotal numeric(12,2);
  v_tax_amount numeric(12,2);
  v_total numeric(12,2);
  v_file_path text;
  v_file_hash text;
  v_client_token text;
  v_submit boolean;
  v_existing public.material_purchases;
  v_item record;
  v_item_count integer := 0;
  v_status text := 'draft';
  v_budget numeric;
  v_spent numeric;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para registrar compras.';
  end if;

  v_purchase_id := nullif(p_payload->>'id', '')::uuid;
  v_org_id := (p_payload->>'organization_id')::uuid;
  v_warehouse_id := (p_payload->>'warehouse_id')::uuid;
  v_project_id := nullif(p_payload->>'project_id', '')::uuid;
  v_voucher_type := trim(coalesce(p_payload->>'voucher_type', ''));
  v_voucher_series := upper(trim(coalesce(p_payload->>'voucher_series', '')));
  v_voucher_number := upper(trim(coalesce(p_payload->>'voucher_number', '')));
  v_issue_date := (p_payload->>'issue_date')::date;
  v_supplier_name := trim(coalesce(p_payload->>'supplier_name', ''));
  v_supplier_tax_id := trim(coalesce(p_payload->>'supplier_tax_id', ''));
  v_currency := coalesce(nullif(trim(p_payload->>'currency'), ''), 'PEN');
  v_subtotal := (p_payload->>'subtotal')::numeric;
  v_tax_amount := coalesce((p_payload->>'tax_amount')::numeric, 0);
  v_total := (p_payload->>'total')::numeric;
  v_file_path := nullif(trim(coalesce(p_payload->>'voucher_file_path', '')), '');
  v_file_hash := nullif(lower(trim(coalesce(p_payload->>'voucher_file_sha256', ''))), '');
  v_client_token := nullif(trim(coalesce(p_payload->>'client_token', '')), '');
  v_submit := coalesce((p_payload->>'submit')::boolean, false);

  -- Validaciones de organización y permisos
  if not private.is_platform_admin() and not (
    private.has_permission(v_org_id, 'material.purchase', v_project_id)
    or private.has_permission(v_org_id, 'material.manage_stock', v_project_id)
    or private.has_permission(v_org_id, 'organization.manage')
  ) then
    raise exception 'No tienes permiso para registrar compras en esta organización.';
  end if;

  -- Comprobar que almacén pertenece a la org
  if not exists (select 1 from public.warehouses where id = v_warehouse_id and organization_id = v_org_id and is_active = true) then
    raise exception 'El almacén seleccionado no pertenece a la organización o está inactivo.';
  end if;

  -- Comprobar proyecto si aplica
  if v_project_id is not null and not exists (select 1 from public.projects where id = v_project_id and organization_id = v_org_id and deleted_at is null) then
    raise exception 'El proyecto seleccionado no existe o no pertenece a la organización.';
  end if;

  -- Validaciones tributarias y formato
  if v_voucher_type not in ('factura', 'boleta', 'guia_remision', 'recibo', 'otro') then
    raise exception 'Tipo de comprobante inválido.';
  end if;

  if length(v_voucher_series) = 0 or length(v_voucher_number) = 0 then
    raise exception 'Indica serie y número de comprobante.';
  end if;

  if v_issue_date is null or v_issue_date > current_date then
    raise exception 'La fecha de emisión no puede ser futura.';
  end if;

  if length(v_supplier_name) = 0 then
    raise exception 'Indica la razón social del proveedor.';
  end if;

  if v_supplier_tax_id !~ '^[0-9]{11}$' then
    raise exception 'El RUC del proveedor debe tener exactamente 11 dígitos numéricos.';
  end if;

  if v_subtotal is null or v_subtotal < 0 or v_tax_amount < 0 or v_total is null or v_total <= 0 then
    raise exception 'Importes de compra inválidos.';
  end if;

  if round(v_subtotal + v_tax_amount, 2) <> round(v_total, 2) then
    raise exception 'El total (S/ %) no coincide con la suma de subtotal + impuestos (S/ %).', v_total, round(v_subtotal + v_tax_amount, 2);
  end if;

  -- Idempotencia por client_token
  if v_client_token is not null then
    select id into v_existing from public.material_purchases where created_by = v_user_id and client_token = v_client_token;
    if v_existing.id is not null then
      return v_existing.id;
    end if;
  end if;

  -- Si es edición, validar que esté en draft o correction_requested
  if v_purchase_id is not null then
    select * into v_existing from public.material_purchases where id = v_purchase_id for update;
    if not found then
      raise exception 'La compra solicitada no existe.';
    end if;
    if v_existing.status not in ('draft', 'correction_requested') then
      raise exception 'Solo se pueden modificar compras en borrador o con corrección solicitada.';
    end if;
    if v_existing.created_by <> v_user_id and not private.is_platform_admin() and not private.has_permission(v_org_id, 'organization.manage') then
      raise exception 'Solo el creador de la compra o un administrador puede editarla.';
    end if;
  end if;

  -- Comprobar ítems
  if p_payload->'items' is null or jsonb_array_length(p_payload->'items') = 0 then
    raise exception 'Debes registrar al menos un material en la compra.';
  end if;

  -- Si se envía a verificación:
  if v_submit then
    if v_file_path is null or v_file_hash is null then
      raise exception 'Para enviar la compra a verificación es obligatorio adjuntar el archivo del comprobante.';
    end if;

    v_status := 'pending_verification';

    -- Evaluar presupuesto si afecta proyecto
    if v_project_id is not null then
      select budget into v_budget from public.projects where id = v_project_id for update;
      if v_budget is not null then
        select coalesce(sum(amount), 0) into v_spent from public.project_material_costs where project_id = v_project_id;
        if v_spent + v_total > v_budget then
          v_status := 'blocked_budget';
        end if;
      end if;
    end if;
  else
    v_status := 'draft';
  end if;

  if v_purchase_id is null then
    insert into public.material_purchases (
      organization_id, warehouse_id, project_id, status, voucher_type, voucher_series,
      voucher_number, issue_date, supplier_name, supplier_tax_id, currency,
      subtotal, tax_amount, total, voucher_file_path, voucher_file_sha256,
      client_token, created_by, submitted_at
    ) values (
      v_org_id, v_warehouse_id, v_project_id, v_status, v_voucher_type, v_voucher_series,
      v_voucher_number, v_issue_date, v_supplier_name, v_supplier_tax_id, v_currency,
      v_subtotal, v_tax_amount, v_total, v_file_path, v_file_hash,
      v_client_token, v_user_id, case when v_submit then now() else null end
    ) returning id into v_purchase_id;

    perform public.log_audit_event(
      p_organization_id => v_org_id,
      p_entity_type => 'material_purchase',
      p_entity_id => v_purchase_id,
      p_action => case when v_submit then 'submit' else 'create' end,
      p_from_status => null,
      p_to_status => v_status,
      p_reason => null,
      p_metadata => jsonb_build_object('total', v_total, 'voucher', v_voucher_series || '-' || v_voucher_number, 'status', v_status, 'project_id', v_project_id)
    );
  else
    update public.material_purchases
    set warehouse_id = v_warehouse_id,
        project_id = v_project_id,
        status = v_status,
        voucher_type = v_voucher_type,
        voucher_series = v_voucher_series,
        voucher_number = v_voucher_number,
        issue_date = v_issue_date,
        supplier_name = v_supplier_name,
        supplier_tax_id = v_supplier_tax_id,
        currency = v_currency,
        subtotal = v_subtotal,
        tax_amount = v_tax_amount,
        total = v_total,
        voucher_file_path = coalesce(v_file_path, voucher_file_path),
        voucher_file_sha256 = coalesce(v_file_hash, voucher_file_sha256),
        submitted_at = case when v_submit then now() else submitted_at end,
        rejection_reason = case when v_submit then null else rejection_reason end,
        updated_at = now()
    where id = v_purchase_id;

    delete from public.material_purchase_items where purchase_id = v_purchase_id;

    perform public.log_audit_event(
      p_organization_id => v_org_id,
      p_entity_type => 'material_purchase',
      p_entity_id => v_purchase_id,
      p_action => case when v_submit then 'submit' else 'update' end,
      p_from_status => v_existing.status,
      p_to_status => v_status,
      p_reason => null,
      p_metadata => jsonb_build_object('total', v_total, 'voucher', v_voucher_series || '-' || v_voucher_number, 'status', v_status, 'project_id', v_project_id)
    );
  end if;

  -- Insertar items
  for v_item in select * from jsonb_to_recordset(p_payload->'items') as x(material_id uuid, quantity numeric, unit_cost numeric) loop
    if not exists (select 1 from public.materials where id = v_item.material_id and organization_id = v_org_id and deleted_at is null) then
      raise exception 'Uno de los materiales no pertenece a la organización o fue eliminado.';
    end if;
    if v_item.quantity is null or v_item.quantity <= 0 or v_item.unit_cost is null or v_item.unit_cost <= 0 then
      raise exception 'Cada material debe tener cantidad y costo unitario positivos.';
    end if;

    insert into public.material_purchase_items (purchase_id, material_id, quantity, unit_cost)
    values (v_purchase_id, v_item.material_id, v_item.quantity, v_item.unit_cost);
  end loop;

  return v_purchase_id;
end;
$$;

revoke all on function public.nexo_save_purchase(jsonb) from public, anon;
grant execute on function public.nexo_save_purchase(jsonb) to authenticated;

-- ----------------------------------------------------------------------------
-- RPC 2: Enviar compra existente a verificación
-- ----------------------------------------------------------------------------
create or replace function public.nexo_submit_purchase(p_purchase_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_p public.material_purchases;
  v_budget numeric;
  v_spent numeric;
  v_new_status text := 'pending_verification';
begin
  v_user_id := auth.uid();
  if v_user_id is null then raise exception 'Debes iniciar sesión.'; end if;

  select * into v_p from public.material_purchases where id = p_purchase_id for update;
  if not found then raise exception 'Compra no encontrada.'; end if;

  if v_p.status not in ('draft', 'correction_requested', 'blocked_budget') then
    raise exception 'La compra ya fue enviada o finalizada.';
  end if;

  if v_p.created_by <> v_user_id and not private.is_platform_admin() and not private.has_permission(v_p.organization_id, 'organization.manage') then
    raise exception 'Solo el creador puede enviar esta compra a verificación.';
  end if;

  if v_p.voucher_file_path is null or v_p.voucher_file_sha256 is null then
    raise exception 'No se puede enviar a verificación sin el archivo del comprobante adjunto.';
  end if;

  if not exists (select 1 from public.material_purchase_items where purchase_id = v_p.id) then
    raise exception 'La compra debe tener al menos un ítem.';
  end if;

  -- Comprobar presupuesto
  if v_p.project_id is not null then
    select budget into v_budget from public.projects where id = v_p.project_id for update;
    if v_budget is not null then
      select coalesce(sum(amount), 0) into v_spent from public.project_material_costs where project_id = v_p.project_id;
      if v_spent + v_p.total > v_budget then
        v_new_status := 'blocked_budget';
      end if;
    end if;
  end if;

  update public.material_purchases
  set status = v_new_status,
      submitted_at = now(),
      rejection_reason = case when v_new_status = 'pending_verification' then null else rejection_reason end,
      updated_at = now()
  where id = v_p.id;

  perform public.log_audit_event(
    p_organization_id => v_p.organization_id,
    p_entity_type => 'material_purchase',
    p_entity_id => v_p.id,
    p_action => 'submit',
    p_from_status => v_p.status,
    p_to_status => v_new_status,
    p_reason => null,
    p_metadata => jsonb_build_object('total', v_p.total, 'status', v_new_status, 'project_id', v_p.project_id)
  );

  return jsonb_build_object('ok', true, 'status', v_new_status);
end;
$$;

revoke all on function public.nexo_submit_purchase(uuid) from public, anon;
grant execute on function public.nexo_submit_purchase(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- RPC 3: Verificar compra (Aprobar, Pedir Corrección, Rechazar)
-- ----------------------------------------------------------------------------
create or replace function public.nexo_verify_purchase(
  p_purchase_id uuid,
  p_decision text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_p public.material_purchases;
  v_item record;
  v_budget numeric;
  v_spent numeric;
begin
  v_user_id := auth.uid();
  if v_user_id is null then raise exception 'Debes iniciar sesión.'; end if;

  select * into v_p from public.material_purchases where id = p_purchase_id for update;
  if not found then raise exception 'Compra no encontrada.'; end if;

  if v_p.status not in ('pending_verification', 'blocked_budget') then
    raise exception 'La compra no se encuentra pendiente de verificación (estado actual: %).', v_p.status;
  end if;

  -- 1. Permiso de aprobación
  if not private.is_platform_admin() and not (
    private.has_permission(v_p.organization_id, 'material.purchase_approve', v_p.project_id)
    or private.has_permission(v_p.organization_id, 'material.manage_stock', v_p.project_id)
    or private.has_permission(v_p.organization_id, 'organization.manage')
  ) then
    raise exception 'No tienes permiso para verificar o aprobar compras.';
  end if;

  -- 2. Separación de funciones (SoD): el registrante NO puede aprobarse a sí mismo
  if v_p.created_by = v_user_id and not private.is_platform_admin() then
    raise exception 'Separación de funciones (SoD): quien registró la compra no puede verificarla ni aprobarla.';
  end if;

  if p_decision = 'request_correction' then
    if length(trim(coalesce(p_reason, ''))) < 10 then
      raise exception 'Indica un motivo claro de observación (mínimo 10 caracteres).';
    end if;

    update public.material_purchases
    set status = 'correction_requested',
        rejection_reason = trim(p_reason),
        updated_at = now()
    where id = v_p.id;

    perform public.log_audit_event(
      p_organization_id => v_p.organization_id,
      p_entity_type => 'material_purchase',
      p_entity_id => v_p.id,
      p_action => 'request_correction',
      p_from_status => v_p.status,
      p_to_status => 'correction_requested',
      p_reason => trim(p_reason),
      p_metadata => jsonb_build_object('total', v_p.total, 'project_id', v_p.project_id)
    );

    return jsonb_build_object('ok', true, 'status', 'correction_requested');

  elsif p_decision = 'reject' then
    if length(trim(coalesce(p_reason, ''))) < 10 then
      raise exception 'Indica un motivo claro del rechazo (mínimo 10 caracteres).';
    end if;

    update public.material_purchases
    set status = 'rejected',
        verified_by = v_user_id,
        verified_at = now(),
        rejection_reason = trim(p_reason),
        updated_at = now()
    where id = v_p.id;

    perform public.log_audit_event(
      p_organization_id => v_p.organization_id,
      p_entity_type => 'material_purchase',
      p_entity_id => v_p.id,
      p_action => 'reject',
      p_from_status => v_p.status,
      p_to_status => 'rejected',
      p_reason => trim(p_reason),
      p_metadata => jsonb_build_object('total', v_p.total, 'project_id', v_p.project_id)
    );

    return jsonb_build_object('ok', true, 'status', 'rejected');

  elsif p_decision = 'approve' then
    -- Bloqueo por presupuesto insuficiente si afecta proyecto
    if v_p.project_id is not null then
      select budget into v_budget from public.projects where id = v_p.project_id for update;
      if v_budget is not null then
        select coalesce(sum(amount), 0) into v_spent from public.project_material_costs where project_id = v_p.project_id;
        if v_spent + v_p.total > v_budget then
          update public.material_purchases set status = 'blocked_budget', updated_at = now() where id = v_p.id;
          raise exception 'Presupuesto insuficiente. Disponible: S/ %. Compra: S/ %. Se requiere ampliación presupuestal.', round(v_budget - v_spent, 2), v_p.total;
        end if;
      end if;
    end if;

    -- Aprobar compra
    update public.material_purchases
    set status = 'approved',
        verified_by = v_user_id,
        verified_at = now(),
        rejection_reason = null,
        updated_at = now()
    where id = v_p.id;

    -- Ejecutar ingresos de inventario y actualizar costo unitario en almacén
    for v_item in select * from public.material_purchase_items where purchase_id = v_p.id loop
      -- Actualizar precio unitario de referencia en stock
      insert into public.material_stock(material_id, warehouse_id, on_hand, reserved, unit_cost)
      values (v_item.material_id, v_p.warehouse_id, 0, 0, v_item.unit_cost)
      on conflict (material_id, warehouse_id)
      do update set unit_cost = excluded.unit_cost, updated_at = now();

      -- Insertar movimiento de inventario (trigger apply_stock_movement_before_insert aumenta on_hand)
      -- Si v_p.project_id no es nulo, el trigger nexo_material_investment registra el costo en project_material_costs
      insert into public.stock_movements (
        organization_id, warehouse_id, material_id, movement_type_code,
        quantity, reference_type, reference_id,
        recorded_by, project_id, reason
      ) values (
        v_p.organization_id, v_p.warehouse_id, v_item.material_id, 'purchase',
        v_item.quantity, 'material_purchase', v_p.id,
        v_user_id, v_p.project_id,
        'Compra ' || v_p.voucher_type || ' ' || v_p.voucher_series || '-' || v_p.voucher_number
      );
    end loop;

    perform public.log_audit_event(
      p_organization_id => v_p.organization_id,
      p_entity_type => 'material_purchase',
      p_entity_id => v_p.id,
      p_action => 'approve',
      p_from_status => v_p.status,
      p_to_status => 'approved',
      p_reason => null,
      p_metadata => jsonb_build_object('total', v_p.total, 'voucher', v_p.voucher_series || '-' || v_p.voucher_number, 'project_id', v_p.project_id)
    );

    return jsonb_build_object('ok', true, 'status', 'approved');
  else
    raise exception 'Decisión inválida: %', p_decision;
  end if;
end;
$$;

revoke all on function public.nexo_verify_purchase(uuid, text, text) from public, anon;
grant execute on function public.nexo_verify_purchase(uuid, text, text) to authenticated;

-- ----------------------------------------------------------------------------
-- RPC 4: Anular compra aprobada (con contra-movimiento de stock y reversión de costo)
-- ----------------------------------------------------------------------------
create or replace function public.nexo_cancel_purchase(
  p_purchase_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
  v_p public.material_purchases;
  v_item record;
  v_current_stock numeric;
  v_rev_movement_id uuid;
begin
  v_user_id := auth.uid();
  if v_user_id is null then raise exception 'Debes iniciar sesión.'; end if;

  if length(trim(coalesce(p_reason, ''))) < 10 then
    raise exception 'Indica un motivo detallado de anulación (mínimo 10 caracteres).';
  end if;

  select * into v_p from public.material_purchases where id = p_purchase_id for update;
  if not found then raise exception 'Compra no encontrada.'; end if;

  if v_p.status <> 'approved' then
    raise exception 'Solo se pueden anular compras aprobadas (estado actual: %).', v_p.status;
  end if;

  -- Permiso de anulación
  if not private.is_platform_admin() and not (
    private.has_permission(v_p.organization_id, 'material.purchase_approve', v_p.project_id)
    or private.has_permission(v_p.organization_id, 'organization.manage')
  ) then
    raise exception 'No tienes permiso para anular compras aprobadas.';
  end if;

  -- Comprobar que anular no deje el stock en negativo
  for v_item in select * from public.material_purchase_items where purchase_id = v_p.id loop
    select on_hand into v_current_stock
    from public.material_stock
    where material_id = v_item.material_id and warehouse_id = v_p.warehouse_id
    for update;

    if v_current_stock is null or v_current_stock < v_item.quantity then
      raise exception 'No se puede anular la compra: el stock actual sería negativo para el material %.', v_item.material_id;
    end if;
  end loop;

  -- Generar contra-movimientos de stock (purchase_reversal) y compensación de costos
  for v_item in select * from public.material_purchase_items where purchase_id = v_p.id loop
    insert into public.stock_movements (
      organization_id, warehouse_id, material_id, movement_type_code,
      quantity, reference_type, reference_id,
      recorded_by, project_id, reason
    ) values (
      v_p.organization_id, v_p.warehouse_id, v_item.material_id, 'purchase_reversal',
      v_item.quantity, 'material_purchase_cancel', v_p.id,
      v_user_id, v_p.project_id,
      'Anulación de compra: ' || trim(p_reason)
    ) returning id into v_rev_movement_id;

    -- Compensar costo en el proyecto si aplica
    if v_p.project_id is not null then
      insert into public.project_material_costs (
        movement_id, organization_id, project_id,
        quantity, unit_cost, recorded_at,
        valued_by, valued_at, valuation_note
      ) values (
        v_rev_movement_id, v_p.organization_id, v_p.project_id,
        -v_item.quantity, v_item.unit_cost, now(),
        v_user_id, now(), 'Reversión por anulación de compra: ' || trim(p_reason)
      );
    end if;
  end loop;

  update public.material_purchases
  set status = 'cancelled',
      cancelled_by = v_user_id,
      cancelled_at = now(),
      cancellation_reason = trim(p_reason),
      updated_at = now()
  where id = v_p.id;

  perform public.log_audit_event(
    p_organization_id => v_p.organization_id,
    p_entity_type => 'material_purchase',
    p_entity_id => v_p.id,
    p_action => 'cancel',
    p_from_status => v_p.status,
    p_to_status => 'cancelled',
    p_reason => trim(p_reason),
    p_metadata => jsonb_build_object('reason', trim(p_reason), 'total', v_p.total, 'project_id', v_p.project_id)
  );

  return jsonb_build_object('ok', true, 'status', 'cancelled');
end;
$$;

revoke all on function public.nexo_cancel_purchase(uuid, text) from public, anon;
grant execute on function public.nexo_cancel_purchase(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Actualizar get_my_pending_actions con compras con comprobante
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

  union all

  -- Compras pendientes de verificación (Fase 4: Solo verificadores distintos al creador)
  select
    'approve'::text as category,
    'material_purchase'::text as entity_type,
    mp.id as entity_id,
    ('Compra ' || mp.voucher_series || '-' || mp.voucher_number || ' (' || mp.supplier_name || ' · S/ ' || mp.total::text || ')') as title,
    mp.project_id as project_id,
    coalesce(proj.name, 'Uso general')::text as project_name,
    mp.submitted_at as waiting_since,
    null::timestamptz as due_at,
    case
      when mp.submitted_at < now() - interval '48 hours' then 'critical'::text
      else 'high'::text
    end as severity,
    ('/materiales/compras?id=' || mp.id::text) as link
  from public.material_purchases mp
  join public.organizations o on o.id = mp.organization_id and o.deleted_at is null
  left join public.projects proj on proj.id = mp.project_id
  where mp.status in ('pending_verification', 'blocked_budget')
    and coalesce(o.materials_enabled, true) = true
    and (p_organization_id is null or mp.organization_id = p_organization_id)
    and mp.created_by <> v_user_id
    and (
      private.has_permission(mp.organization_id, 'material.purchase_approve', mp.project_id, proj.area_id, v_user_id)
      or private.has_permission(mp.organization_id, 'material.manage_stock', mp.project_id, proj.area_id, v_user_id)
      or private.has_permission(mp.organization_id, 'organization.manage', null, null, v_user_id)
      or private.is_platform_admin(v_user_id)
    )

  union all

  -- Compras con corrección solicitada (para el creador)
  select
    'correction'::text as category,
    'material_purchase'::text as entity_type,
    mp.id as entity_id,
    ('Corregir compra ' || mp.voucher_series || '-' || mp.voucher_number || ': ' || coalesce(mp.rejection_reason, 'Observada')) as title,
    mp.project_id as project_id,
    coalesce(proj.name, 'Uso general')::text as project_name,
    mp.updated_at as waiting_since,
    null::timestamptz as due_at,
    'high'::text as severity,
    ('/materiales/compras?id=' || mp.id::text) as link
  from public.material_purchases mp
  join public.organizations o on o.id = mp.organization_id and o.deleted_at is null
  left join public.projects proj on proj.id = mp.project_id
  where mp.status = 'correction_requested'
    and coalesce(o.materials_enabled, true) = true
    and (p_organization_id is null or mp.organization_id = p_organization_id)
    and mp.created_by = v_user_id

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

-- ----------------------------------------------------------------------------
-- Migración de compras históricas con legacy_without_voucher = true
-- ----------------------------------------------------------------------------
insert into public.material_purchases (
  id, organization_id, warehouse_id, project_id,
  status, voucher_type, voucher_series, voucher_number,
  issue_date, supplier_name, supplier_tax_id,
  currency, subtotal, tax_amount, total,
  created_by, legacy_without_voucher, created_at, verified_at
)
select
  sm.id, sm.organization_id, sm.warehouse_id, sm.project_id,
  'approved', 'otro', 'HIST', left(sm.id::text, 8),
  coalesce(sm.occurred_at::date, current_date), 'Proveedor Histórico', '00000000000',
  'PEN',
  coalesce(round(sm.quantity * coalesce((select s.unit_cost from public.material_stock s where s.material_id = sm.material_id and s.warehouse_id = sm.warehouse_id), 0), 2), 0),
  0,
  coalesce(round(sm.quantity * coalesce((select s.unit_cost from public.material_stock s where s.material_id = sm.material_id and s.warehouse_id = sm.warehouse_id), 0), 2), 0),
  sm.recorded_by, true, sm.occurred_at, sm.occurred_at
from public.stock_movements sm
where sm.movement_type_code = 'purchase'
  and not exists (select 1 from public.material_purchases mp where mp.id = sm.id)
on conflict do nothing;

commit;
