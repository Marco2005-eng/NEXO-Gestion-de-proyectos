-- Migración 26: Motor de Alertas Calculadas y Reconocimientos
begin;

-- 1. Tabla de reconocimientos y silenciamiento de alertas por usuario
create table if not exists public.alert_acknowledgements (
  id uuid primary key default extensions.gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  alert_key text not null,
  snoozed_until timestamptz,
  acknowledged_at timestamptz not null default now(),
  constraint uq_alert_user_key unique (user_id, alert_key)
);

create index if not exists idx_alert_ack_user_snooze
  on public.alert_acknowledgements(user_id, alert_key, snoozed_until);

alter table public.alert_acknowledgements enable row level security;

drop policy if exists alert_acknowledgements_all on public.alert_acknowledgements;
create policy alert_acknowledgements_all on public.alert_acknowledgements
  for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant select, insert, update, delete on public.alert_acknowledgements to authenticated;

-- 2. RPC para silenciar una alerta
create or replace function public.nexo_snooze_alert(
  p_alert_key text,
  p_hours integer default 24
)
returns boolean
language plpgsql
security definer
set search_path = public, private, auth
as $$
declare
  v_user_id uuid := auth.uid();
  v_hours integer := coalesce(p_hours, 24);
begin
  if v_user_id is null then
    raise exception 'Debes iniciar sesión para silenciar alertas.';
  end if;

  if p_alert_key is null or trim(p_alert_key) = '' then
    raise exception 'Clave de alerta inválida.';
  end if;

  insert into public.alert_acknowledgements (user_id, alert_key, snoozed_until, acknowledged_at)
  values (v_user_id, p_alert_key, now() + (v_hours || ' hours')::interval, now())
  on conflict (user_id, alert_key)
  do update set
    snoozed_until = excluded.snoozed_until,
    acknowledged_at = now();

  return true;
end;
$$;

grant execute on function public.nexo_snooze_alert to authenticated, service_role;

-- 3. RPC principal: get_system_alerts
create or replace function public.get_system_alerts(
  p_organization_id uuid default null,
  p_task_due_soon_days integer default 3,
  p_review_stale_hours integer default 48,
  p_reservation_stale_days integer default 7,
  p_purchase_pending_hours integer default 48
)
returns table (
  alert_key text,
  rule_code text,
  severity text,
  title text,
  message text,
  entity_type text,
  entity_id uuid,
  project_id uuid,
  project_name text,
  link text,
  created_at timestamptz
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
    alerts.alert_key,
    alerts.rule_code,
    alerts.severity,
    alerts.title,
    alerts.message,
    alerts.entity_type,
    alerts.entity_id,
    alerts.project_id,
    alerts.project_name,
    alerts.link,
    alerts.created_at
  from (
    -- =========================================================================
    -- REGLA 1: task_due_soon (aviso: <= 3 días)
    -- Ve: responsable, jefe de proyecto
    -- =========================================================================
    select
      ('task_due_soon:' || t.id)::text as alert_key,
      'task_due_soon'::text as rule_code,
      'warning'::text as severity,
      ('Tarea próxima a vencer: ' || t.title)::text as title,
      ('Vence el ' || to_char(coalesce(t.due_date, t.due_at::date), 'DD/MM/YYYY') || ' y su avance actual es ' || t.progress || '%')::text as message,
      'task'::text as entity_type,
      t.id as entity_id,
      t.project_id,
      p.name::text as project_name,
      ('/tareas?id=' || t.id)::text as link,
      t.created_at
    from public.tasks t
    join public.projects p on p.id = t.project_id and p.deleted_at is null
    where t.deleted_at is null
      and t.status_code in ('pending', 'in_progress', 'needs_changes')
      and (p_organization_id is null or p.organization_id = p_organization_id)
      and coalesce(t.due_date, t.due_at::date) between current_date and current_date + p_task_due_soon_days
      and (
        -- Responsable
        exists (
          select 1 from public.organization_members om
          where om.user_id = v_user_id and om.status = 'active'
            and (om.id = t.responsible_id or exists (
              select 1 from public.task_assignees ta where ta.task_id = t.id and ta.member_id = om.id and ta.assignment_type = 'responsible'
            ))
        )
        -- Jefe
        or private.has_permission(p.organization_id, 'project.manage', p.id, t.area_id, v_user_id)
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 2: task_overdue (crítica: vencida)
    -- Ve: responsable, jefe, supervisor
    -- =========================================================================
    select
      ('task_overdue:' || t.id)::text as alert_key,
      'task_overdue'::text as rule_code,
      'critical'::text as severity,
      ('Tarea vencida: ' || t.title)::text as title,
      ('Venció el ' || to_char(coalesce(t.due_date, t.due_at::date), 'DD/MM/YYYY') || ' con un avance pendiente de ' || t.progress || '%')::text as message,
      'task'::text as entity_type,
      t.id as entity_id,
      t.project_id,
      p.name::text as project_name,
      ('/tareas?id=' || t.id)::text as link,
      t.created_at
    from public.tasks t
    join public.projects p on p.id = t.project_id and p.deleted_at is null
    where t.deleted_at is null
      and t.status_code in ('pending', 'in_progress', 'needs_changes', 'blocked')
      and (p_organization_id is null or p.organization_id = p_organization_id)
      and coalesce(t.due_date, t.due_at::date) < current_date
      and (
        -- Responsable
        exists (
          select 1 from public.organization_members om
          where om.user_id = v_user_id and om.status = 'active'
            and (om.id = t.responsible_id or exists (
              select 1 from public.task_assignees ta where ta.task_id = t.id and ta.member_id = om.id and ta.assignment_type = 'responsible'
            ))
        )
        -- Jefe
        or private.has_permission(p.organization_id, 'project.manage', p.id, t.area_id, v_user_id)
        -- Supervisor
        or private.has_permission(p.organization_id, 'task.review', p.id, t.area_id, v_user_id)
        or exists (
          select 1 from public.task_assignees ta
          join public.organization_members om on om.id = ta.member_id
          where ta.task_id = t.id and ta.assignment_type = 'reviewer' and om.user_id = v_user_id and om.status = 'active'
        )
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 3: task_in_review_stale (aviso: entrega > 48 h sin respuesta)
    -- Ve: jefe, supervisor
    -- =========================================================================
    select
      ('task_in_review_stale:' || s.id)::text as alert_key,
      'task_in_review_stale'::text as rule_code,
      'warning'::text as severity,
      ('Entrega sin revisar: ' || t.title)::text as title,
      ('La entrega espera revisión técnica desde hace más de ' || p_review_stale_hours || ' horas.')::text as message,
      'task_submission'::text as entity_type,
      s.id as entity_id,
      t.project_id,
      p.name::text as project_name,
      ('/tareas?revision=' || t.id)::text as link,
      s.submitted_at as created_at
    from public.task_submissions s
    join public.tasks t on t.id = s.task_id and t.deleted_at is null
    join public.projects p on p.id = t.project_id and p.deleted_at is null
    where s.status = 'pending'
      and t.status_code = 'in_review'
      and s.submitted_at < now() - (p_review_stale_hours || ' hours')::interval
      and (p_organization_id is null or p.organization_id = p_organization_id)
      -- SoD: el autor no revisa su propia entrega
      and s.submitted_by <> v_user_id
      and (
        private.has_permission(p.organization_id, 'task.review', p.id, t.area_id, v_user_id)
        or private.has_permission(p.organization_id, 'task.manage', p.id, t.area_id, v_user_id)
        or exists (
          select 1 from public.task_assignees ta
          join public.organization_members om on om.id = ta.member_id
          where ta.task_id = t.id and ta.assignment_type = 'reviewer' and om.user_id = v_user_id and om.status = 'active'
        )
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 4: budget_threshold (presupuesto ejecutado >= 80%, >= 90%, >= 100%)
    -- Ve: jefe, admin
    -- =========================================================================
    select
      ('budget_threshold:' || p.id)::text as alert_key,
      'budget_threshold'::text as rule_code,
      case when spent_calc.spent >= p.budget then 'critical' else 'warning' end as severity,
      case
        when spent_calc.spent >= p.budget then ('Presupuesto agotado al 100%: ' || p.name)
        when spent_calc.spent >= p.budget * 0.9 then ('Presupuesto al 90%: ' || p.name)
        else ('Presupuesto al 80%: ' || p.name)
      end::text as title,
      ('Ejecutado: S/ ' || round(spent_calc.spent, 2) || ' de S/ ' || round(p.budget, 2) || ' (' || round((spent_calc.spent / p.budget) * 100, 1) || '%)')::text as message,
      'project'::text as entity_type,
      p.id as entity_id,
      p.id as project_id,
      p.name::text as project_name,
      ('/materiales?proyecto=' || p.id)::text as link,
      p.created_at
    from public.projects p
    cross join lateral (
      select coalesce(sum(c.amount), 0) as spent
      from public.project_material_costs c
      where c.project_id = p.id
    ) spent_calc
    where p.deleted_at is null
      and p.budget is not null
      and p.budget > 0
      and spent_calc.spent >= p.budget * 0.8
      and (p_organization_id is null or p.organization_id = p_organization_id)
      and (
        private.has_permission(p.organization_id, 'project.manage', p.id, p.area_id, v_user_id)
        or private.has_permission(p.organization_id, 'project.manage_budget', p.id, p.area_id, v_user_id)
        or private.has_permission(p.organization_id, 'organization.manage', null, null, v_user_id)
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 5: stock_low (stock disponible < stock mínimo)
    -- Solo si materials_enabled = true. Ve: almacenero
    -- =========================================================================
    select
      ('stock_low:' || inv.material_id || ':' || inv.warehouse_id)::text as alert_key,
      'stock_low'::text as rule_code,
      'warning'::text as severity,
      ('Stock crítico: ' || inv.name)::text as title,
      ('Almacén ' || inv.warehouse_name || ': disponible ' || inv.available || ' ' || inv.unit_of_measure || ' (mínimo: ' || inv.minimum_stock || ')')::text as message,
      'material'::text as entity_type,
      inv.material_id as entity_id,
      inv.warehouse_project_id as project_id,
      coalesce(p.name, 'Inventario central')::text as project_name,
      '/materiales'::text as link,
      inv.updated_at as created_at
    from public.inventory_availability inv
    join public.organizations o on o.id = inv.organization_id and o.deleted_at is null
    left join public.projects p on p.id = inv.warehouse_project_id
    where o.materials_enabled = true
      and inv.minimum_stock > 0
      and inv.available < inv.minimum_stock
      and (p_organization_id is null or inv.organization_id = p_organization_id)
      and (
        private.has_permission(inv.organization_id, 'material.manage_stock', inv.warehouse_project_id, null, v_user_id)
        or private.has_permission(inv.organization_id, 'material.manage_catalog', inv.warehouse_project_id, null, v_user_id)
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 6: reservation_stale (reserva sin entregar > 7 días)
    -- Solo si materials_enabled = true. Ve: almacenero, solicitante
    -- =========================================================================
    select
      ('reservation_stale:' || r.id)::text as alert_key,
      'reservation_stale'::text as rule_code,
      'warning'::text as severity,
      ('Reserva de material sin entregar: ' || r.request_number)::text as title,
      ('Los materiales reservados llevan más de ' || p_reservation_stale_days || ' días sin ser despachados.')::text as message,
      'material_request'::text as entity_type,
      r.id as entity_id,
      r.project_id,
      coalesce(p.name, 'Uso general')::text as project_name,
      ('/solicitudes?id=' || r.id)::text as link,
      r.updated_at as created_at
    from public.material_requests r
    join public.organizations o on o.id = r.organization_id and o.deleted_at is null
    left join public.projects p on p.id = r.project_id
    where o.materials_enabled = true
      and r.deleted_at is null
      and r.status_code in ('reserved', 'partially_delivered')
      and r.updated_at < now() - (p_reservation_stale_days || ' days')::interval
      and (p_organization_id is null or r.organization_id = p_organization_id)
      and (
        -- Solicitante
        exists (
          select 1 from public.organization_members om
          where om.id = r.requested_by_member_id and om.user_id = v_user_id and om.status = 'active'
        )
        -- Almacenero
        or private.has_permission(r.organization_id, 'material.manage_stock', r.project_id, p.area_id, v_user_id)
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 7: returnable_overdue (retornable no devuelto pasada su fecha)
    -- Solo si materials_enabled = true. Ve: solicitante, almacenero, jefe
    -- =========================================================================
    select
      ('returnable_overdue:' || r.id || ':' || b.material_id)::text as alert_key,
      'returnable_overdue'::text as rule_code,
      'critical'::text as severity,
      ('Herramienta / Retornable no devuelto: ' || b.material_name)::text as title,
      ('Pendiente de reintegro a almacén en la solicitud ' || r.request_number || '.')::text as message,
      'material_request'::text as entity_type,
      r.id as entity_id,
      r.project_id,
      coalesce(p.name, 'Uso general')::text as project_name,
      ('/solicitudes?id=' || r.id)::text as link,
      r.created_at
    from public.material_request_item_balances b
    join public.material_requests r on r.id = b.request_id and r.deleted_at is null
    join public.organizations o on o.id = r.organization_id and o.deleted_at is null
    left join public.projects p on p.id = r.project_id
    where o.materials_enabled = true
      and b.material_kind = 'returnable'
      and (b.quantity_delivered - b.quantity_returned) > 0
      and (
        (r.needed_at is not null and r.needed_at < now())
        or (p.planned_end_date is not null and p.planned_end_date < current_date)
      )
      and (p_organization_id is null or r.organization_id = p_organization_id)
      and (
        -- Solicitante
        exists (
          select 1 from public.organization_members om
          where om.id = r.requested_by_member_id and om.user_id = v_user_id and om.status = 'active'
        )
        -- Almacenero
        or private.has_permission(r.organization_id, 'material.manage_stock', r.project_id, p.area_id, v_user_id)
        -- Jefe
        or private.has_permission(r.organization_id, 'project.manage', r.project_id, p.area_id, v_user_id)
        or private.is_platform_admin(v_user_id)
      )
  ) alerts
  where not exists (
    -- Descartar si el usuario silenció esta alerta activa y el tiempo no ha expirado
    select 1 from public.alert_acknowledgements ack
    where ack.user_id = v_user_id
      and ack.alert_key = alerts.alert_key
      and ack.snoozed_until > now()
  )
  order by
    case alerts.severity when 'critical' then 1 when 'warning' then 2 else 3 end,
    alerts.created_at desc;
end;
$$;

grant execute on function public.get_system_alerts to authenticated, service_role;

commit;
