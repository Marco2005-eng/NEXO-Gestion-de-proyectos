-- 32_documentos_y_alertas_vencimiento.sql
-- Fase 9: Documentos con categoría, tarea, vencimiento y alerta document_expiring
begin;

-- 1. Modificar document_library para agregar category, task_id y expires_at
alter table public.document_library
  add column if not exists category text not null default 'otro'
    check (category in ('contrato', 'plano', 'informe', 'acta', 'cotizacion', 'otro')),
  add column if not exists task_id uuid references public.tasks(id) on delete set null,
  add column if not exists expires_at timestamptz;

create index if not exists idx_document_library_category on public.document_library(category);
create index if not exists idx_document_library_task on public.document_library(task_id);
create index if not exists idx_document_library_expires on public.document_library(expires_at) where expires_at is not null;

-- 2. Actualizar nexo_document_command con SoD, motivo obligatorio en corrección y nuevos campos
create or replace function public.nexo_document_command(p_command text, p_payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid := coalesce((p_payload->>'id')::uuid, extensions.gen_random_uuid());
  d public.document_library;
  p public.projects;
  v_ids uuid[];
  v_area uuid;
  v_category text;
  v_task_id uuid;
  v_expires_at timestamptz;
  v_path text;
  v_version integer;
  v_object storage.objects;
  v_size bigint;
  v_mime text;
  v_latest_uploader uuid;
  v_status text;
  v_note text;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;

  if p_command = 'create' then
    select * into p from public.projects where id = (p_payload->>'project_id')::uuid and deleted_at is null;
    if p.id is null or not private.can_access_project(p.id) or not private.has_permission(p.organization_id, 'document.manage', p.id) then
      raise exception 'No puedes cargar documentos en este proyecto';
    end if;

    if length(btrim(coalesce(p_payload->>'title', ''))) = 0 then
      raise exception 'Escribe el título';
    end if;

    select coalesce(array_agg(x::uuid), '{}'::uuid[]) into v_ids
    from jsonb_array_elements_text(coalesce(p_payload->'recipient_ids', '[]')) x;

    v_area := nullif(p_payload->>'area_id', '')::uuid;
    if exists(
      select 1 from unnest(v_ids) i
      where not exists(
        select 1 from public.organization_members m
        where m.id = i and m.organization_id = p.organization_id and m.status = 'active' and private.can_access_project(p.id, m.user_id)
      )
    ) then
      raise exception 'Los destinatarios deben tener acceso al proyecto';
    end if;

    if v_area is not null and not exists(
      select 1 from public.areas where id = v_area and organization_id = p.organization_id and deleted_at is null
    ) then
      raise exception 'Área inválida';
    end if;

    -- Validaciones de categoría, tarea y vencimiento (Fase 9)
    v_category := coalesce(nullif(btrim(p_payload->>'category'), ''), 'otro');
    if v_category not in ('contrato', 'plano', 'informe', 'acta', 'cotizacion', 'otro') then
      raise exception 'Categoría de documento inválida: %', v_category;
    end if;

    v_task_id := nullif(p_payload->>'task_id', '')::uuid;
    if v_task_id is not null and not exists(
      select 1 from public.tasks t where t.id = v_task_id and t.project_id = p.id and t.deleted_at is null
    ) then
      raise exception 'La tarea indicada no existe en este proyecto';
    end if;

    v_expires_at := nullif(p_payload->>'expires_at', '')::timestamptz;

    insert into public.document_library (
      id, organization_id, project_id, title, description, created_by,
      recipient_ids, area_id, material_approvers, corrections_enabled,
      category, task_id, expires_at
    ) values (
      v_id, p.organization_id, p.id, btrim(p_payload->>'title'), coalesce(p_payload->>'description', ''), auth.uid(),
      v_ids, v_area, coalesce((p_payload->>'material_approvers')::boolean, false), coalesce((p_payload->>'corrections_enabled')::boolean, false),
      v_category, v_task_id, v_expires_at
    );

    perform public.log_audit_event(
      p.organization_id,
      'document',
      v_id,
      'document.created',
      null,
      'pending',
      null,
      jsonb_build_object('title', p_payload->>'title', 'category', v_category, 'project_id', p.id, 'task_id', v_task_id)
    );

  elsif p_command = 'version' then
    if not private.document_upload(v_id) then
      raise exception 'La carga de correcciones no está habilitada para tu cuenta';
    end if;

  elsif p_command in ('review', 'enable') then
    select * into d from public.document_library where id = v_id for update;
    if d.id is null then raise exception 'Documento no encontrado'; end if;
    if not private.document_review(v_id) then
      raise exception 'No puedes revisar este documento';
    end if;

    if p_command = 'enable' then
      if not private.document_manage(v_id) then
        raise exception 'Solo el responsable puede habilitar nuevas versiones';
      end if;
      update public.document_library set corrections_enabled = (p_payload->>'enabled')::boolean where id = v_id;
    else
      v_status := p_payload->>'status';
      v_note := coalesce(p_payload->>'note', '');

      if v_status not in ('approved', 'needs_changes') then
        raise exception 'Decisión inválida';
      end if;

      -- SoD: El revisor no puede ser quien subió la versión actual a revisar
      select uploaded_by into v_latest_uploader
      from public.document_versions
      where document_id = v_id
      order by version desc
      limit 1;

      if v_latest_uploader = auth.uid() then
        raise exception 'No puedes revisar tu propio documento (separación de funciones)';
      end if;

      -- Rechazo o pedido de cambios exige motivo de al menos 10 caracteres
      if v_status = 'needs_changes' and length(btrim(v_note)) < 10 then
        raise exception 'Explica qué debe corregirse con al menos 10 caracteres';
      end if;

      if (p_payload->>'version')::integer is distinct from (select max(version) from public.document_versions where document_id = v_id) then
        raise exception 'Hay una nueva versión. Actualiza antes de revisar';
      end if;

      update public.document_library
      set status = v_status,
          review_note = v_note,
          reviewed_by = auth.uid(),
          reviewed_at = now(),
          corrections_enabled = (v_status = 'needs_changes')
      where id = v_id;

      perform public.log_audit_event(
        d.organization_id,
        'document',
        v_id,
        case when v_status = 'approved' then 'document.approved' else 'document.needs_changes' end,
        d.status,
        v_status,
        v_note,
        jsonb_build_object('reviewed_by', auth.uid(), 'version', p_payload->>'version')
      );
    end if;

    return v_id;

  else
    raise exception 'Operación inválida';
  end if;

  -- Proceso de archivo para 'create' y 'version'
  select * into d from public.document_library where id = v_id for update;
  v_path := p_payload->>'storage_path';
  if split_part(v_path, '/', 1) <> d.organization_id::text or split_part(v_path, '/', 2) <> d.project_id::text or split_part(v_path, '/', 3) <> d.id::text or split_part(v_path, '/', 4) <> auth.uid()::text then
    raise exception 'Ruta de archivo inválida';
  end if;

  select * into v_object from storage.objects where bucket_id = 'restricted-documents' and name = v_path;
  if v_object.id is null then raise exception 'Primero carga el archivo'; end if;

  v_size := (v_object.metadata->>'size')::bigint;
  v_mime := v_object.metadata->>'mimetype';
  if v_mime is null or v_size is null or v_size <= 0 or v_size > 20971520 or v_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/plain') then
    raise exception 'Archivo no admitido: PDF, Word, Excel, JPG, PNG o TXT, máximo 20 MB';
  end if;

  select coalesce(max(version), 0) + 1 into v_version from public.document_versions where document_id = v_id;
  insert into public.document_versions (document_id, version, storage_path, file_name, mime_type, size_bytes, note, uploaded_by)
  values (v_id, v_version, v_path, left(p_payload->>'file_name', 255), v_mime, v_size, coalesce(p_payload->>'note', ''), auth.uid());

  update public.document_library
  set status = 'pending', corrections_enabled = false, review_note = '', reviewed_by = null, reviewed_at = null
  where id = v_id;

  return v_id;
end;
$$;

-- 3. Actualizar nexo_documents para exponer category, task_id, task_title y expires_at
create or replace function public.nexo_documents(p_organization_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(
    jsonb_agg(
      to_jsonb(d)
      || jsonb_build_object(
        'can_manage', private.document_manage(d.id),
        'can_review', private.document_review(d.id),
        'can_upload', private.document_upload(d.id),
        'task_title', (select t.title from public.tasks t where t.id = d.task_id),
        'versions', (
          select coalesce(jsonb_agg(to_jsonb(v) - 'storage_path' order by version desc), '[]'::jsonb)
          from public.document_versions v where v.document_id = d.id
        )
      )
      order by d.created_at desc
    ),
    '[]'::jsonb
  )
  from public.document_library d
  where d.organization_id = p_organization_id and private.document_read(d.id);
$$;

-- 4. Actualizar get_system_alerts con REGLA 8: document_expiring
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
        exists (
          select 1 from public.organization_members om
          where om.user_id = v_user_id and om.status = 'active'
            and (om.id = t.responsible_id or exists (
              select 1 from public.task_assignees ta where ta.task_id = t.id and ta.member_id = om.id and ta.assignment_type = 'responsible'
            ))
        )
        or private.has_permission(p.organization_id, 'project.manage', p.id, t.area_id, v_user_id)
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 2: task_overdue (crítica: vencida)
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
        exists (
          select 1 from public.organization_members om
          where om.user_id = v_user_id and om.status = 'active'
            and (om.id = t.responsible_id or exists (
              select 1 from public.task_assignees ta where ta.task_id = t.id and ta.member_id = om.id and ta.assignment_type = 'responsible'
            ))
        )
        or private.has_permission(p.organization_id, 'project.manage', p.id, t.area_id, v_user_id)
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
        exists (
          select 1 from public.organization_members om
          where om.id = r.requested_by_member_id and om.user_id = v_user_id and om.status = 'active'
        )
        or private.has_permission(r.organization_id, 'material.manage_stock', r.project_id, p.area_id, v_user_id)
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 7: returnable_overdue (retornable no devuelto pasada su fecha)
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
        exists (
          select 1 from public.organization_members om
          where om.id = r.requested_by_member_id and om.user_id = v_user_id and om.status = 'active'
        )
        or private.has_permission(r.organization_id, 'material.manage_stock', r.project_id, p.area_id, v_user_id)
        or private.has_permission(r.organization_id, 'project.manage', r.project_id, p.area_id, v_user_id)
        or private.is_platform_admin(v_user_id)
      )

    union all

    -- =========================================================================
    -- REGLA 8: document_expiring (aviso <= 7 días, crítico si vencido)
    -- Ve: usuarios con lectura o gestión del documento
    -- =========================================================================
    select
      ('document_expiring:' || d.id)::text as alert_key,
      'document_expiring'::text as rule_code,
      case when d.expires_at < now() then 'critical' else 'warning' end as severity,
      case
        when d.expires_at < now() then ('Documento vencido: ' || d.title)
        else ('Documento próximo a vencer: ' || d.title)
      end::text as title,
      case
        when d.expires_at < now() then ('Venció el ' || to_char(d.expires_at, 'DD/MM/YYYY') || ' (Categoría: ' || d.category || ').')
        else ('Vence el ' || to_char(d.expires_at, 'DD/MM/YYYY') || ' (Categoría: ' || d.category || ').')
      end::text as message,
      'document'::text as entity_type,
      d.id as entity_id,
      d.project_id,
      p.name::text as project_name,
      ('/documentos?id=' || d.id)::text as link,
      d.created_at
    from public.document_library d
    join public.projects p on p.id = d.project_id and p.deleted_at is null
    where d.expires_at is not null
      and d.expires_at <= now() + interval '7 days'
      and (p_organization_id is null or d.organization_id = p_organization_id)
      and (
        private.document_read(d.id)
        or private.document_manage(d.id)
        or private.is_platform_admin(v_user_id)
      )
  ) alerts
  where not exists (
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

commit;
