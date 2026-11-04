-- Migración 25: Tareas, avance ponderado y cronograma
begin;

-- 1. Agregar columnas a tasks
alter table public.tasks add column if not exists weight numeric(10,2) not null default 1 check (weight > 0);
alter table public.tasks add column if not exists responsible_id uuid references public.organization_members(id) on delete set null;
alter table public.tasks add column if not exists start_date date;
alter table public.tasks add column if not exists due_date date;
alter table public.tasks add column if not exists requires_evidence boolean not null default true;

-- Poblar fechas y responsable si ya existen datos
update public.tasks
set start_date = planned_start_at::date
where start_date is null and planned_start_at is not null;

update public.tasks
set due_date = due_at::date
where due_date is null and due_at is not null;

update public.tasks t
set responsible_id = (
  select a.member_id from public.task_assignees a
  where a.task_id = t.id and a.assignment_type = 'responsible'
  limit 1
)
where t.responsible_id is null;

-- 2. Trigger de sincronización de campos de fechas y evidencia
create or replace function private.sync_task_fields()
returns trigger
language plpgsql
security definer
set search_path = public, private, auth
as $$
begin
  -- Sincronizar fechas
  if new.start_date is null and new.planned_start_at is not null then
    new.start_date := new.planned_start_at::date;
  elsif new.start_date is not null and new.planned_start_at is null then
    new.planned_start_at := new.start_date::timestamptz;
  end if;

  if new.due_date is null and new.due_at is not null then
    new.due_date := new.due_at::date;
  elsif new.due_date is not null and new.due_at is null then
    new.due_at := (new.due_date::text || ' 23:59:59')::timestamptz;
  end if;

  -- Sincronizar flags de evidencia
  if tg_op = 'INSERT' then
    if new.requires_evidence is distinct from true and new.evidence_required = true then
      new.evidence_required := new.requires_evidence;
    else
      new.requires_evidence := coalesce(new.evidence_required, true);
    end if;
  elsif tg_op = 'UPDATE' then
    if new.requires_evidence is distinct from old.requires_evidence then
      new.evidence_required := new.requires_evidence;
    elsif new.evidence_required is distinct from old.evidence_required then
      new.requires_evidence := new.evidence_required;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists tr_sync_task_fields on public.tasks;
create trigger tr_sync_task_fields
before insert or update on public.tasks
for each row execute function private.sync_task_fields();

-- 3. Trigger de guardia actualizado: Regla P2 (responsable y fechas obligatorias para 'in_progress')
--    y restricción estricta de modificación de avance y cierre
create or replace function private.guard_task_review()
returns trigger
language plpgsql
security definer
set search_path = public, private, auth
as $$
declare
  v_manager boolean;
  v_has_responsible boolean;
  v_start date;
  v_due date;
begin
  if auth.uid() is null then
    return new;
  end if;

  -- Validación regla P2: Para pasar a 'in_progress', debe tener responsable y fechas
  if new.status_code = 'in_progress' and (tg_op = 'INSERT' or old.status_code <> 'in_progress') then
    v_has_responsible := (new.responsible_id is not null) or exists (
      select 1 from public.task_assignees where task_id = new.id and assignment_type = 'responsible'
    );
    if not v_has_responsible then
      raise exception 'Para pasar a En progreso, la tarea debe tener un responsable asignado.';
    end if;

    v_start := coalesce(new.start_date, new.planned_start_at::date);
    v_due := coalesce(new.due_date, new.due_at::date);

    if v_start is null or v_due is null then
      raise exception 'Para pasar a En progreso, la tarea debe tener fechas de inicio y vencimiento.';
    end if;

    if v_due < v_start then
      raise exception 'La fecha de vencimiento no puede ser anterior a la fecha de inicio.';
    end if;
  end if;

  -- Completar una tarea exige entrega aprobada al 100%
  if new.status_code = 'completed' and (tg_op = 'INSERT' or old.status_code <> 'completed') and not exists (
    select 1 from public.task_submissions
    where task_id = new.id and status = 'approved' and confirmed_progress = 100
  ) then
    raise exception 'Completar una tarea requiere una entrega aprobada al 100%%';
  end if;

  -- Pasar a in_review exige tener una entrega pendiente
  if new.status_code = 'in_review' and (tg_op = 'INSERT' or old.status_code <> 'in_review') and not exists (
    select 1 from public.task_submissions where task_id = new.id and status = 'pending'
  ) then
    raise exception 'Usa Enviar a revisión con una entrega y evidencias';
  end if;

  -- Pasar a needs_changes exige una entrega devuelta en la transacción
  if new.status_code = 'needs_changes' and (tg_op = 'INSERT' or old.status_code <> 'needs_changes') and not exists (
    select 1 from public.task_submissions
    where task_id = new.id and status = 'needs_changes' and reviewed_at >= transaction_timestamp()
  ) then
    raise exception 'Solicita correcciones desde la revisión de una entrega';
  end if;

  -- Consistencia de progreso y estado
  if new.status_code = 'completed' and new.progress <> 100 then
    raise exception 'Una tarea completada tiene 100 %% de avance';
  end if;

  if new.progress = 100 and new.status_code <> 'completed' then
    raise exception 'El 100 %% se registra al aprobar la entrega';
  end if;

  if tg_op = 'UPDATE' then
    -- El progreso solo cambia mediante una revisión aprobada
    if new.progress is distinct from old.progress and not exists (
      select 1 from public.task_submissions
      where task_id = new.id and status = 'approved' and reviewed_by = auth.uid()
        and reviewed_at >= transaction_timestamp() and confirmed_progress = new.progress
    ) then
      raise exception 'El avance solo cambia con una revisión aprobada de sus evidencias';
    end if;

    if old.status_code = 'in_review' and new.status_code <> 'in_review' and exists (
      select 1 from public.task_submissions where task_id = new.id and status = 'pending'
    ) then
      raise exception 'Debes aprobar la entrega o solicitar correcciones';
    end if;

    if old.status_code = 'completed' and (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
      raise exception 'La tarea aprobada está cerrada';
    end if;

    if old.status_code = 'in_review' and new.status_code = 'in_review' and (to_jsonb(new) - 'updated_at') is distinct from (to_jsonb(old) - 'updated_at') then
      raise exception 'La tarea está en revisión; registra una decisión antes de modificarla';
    end if;

    if (new.acceptance_criteria is distinct from old.acceptance_criteria or new.evidence_required is distinct from old.evidence_required or new.weight is distinct from old.weight)
      and old.status_code in ('in_review', 'completed') then
      raise exception 'Los criterios y peso de la entrega no se pueden cambiar durante la revisión o después de completada';
    end if;

    select private.has_permission(p.organization_id, 'task.manage', p.id, coalesce(old.area_id, p.area_id))
    into v_manager from public.projects p where p.id = old.project_id;

    if not v_manager then
      if exists (
        select 1 from public.task_submissions
        where task_id = new.id and reviewed_by = auth.uid() and reviewed_at >= transaction_timestamp() and status in ('approved', 'needs_changes')
      ) then
        if (to_jsonb(new) - array['progress', 'status_code', 'completed_at', 'updated_at']) is distinct from (to_jsonb(old) - array['progress', 'status_code', 'completed_at', 'updated_at']) then
          raise exception 'El revisor solo puede registrar su decisión';
        end if;
      elsif not private.task_worker(new.id) or (new.status_code is distinct from old.status_code and new.status_code not in ('in_progress', 'in_review')) or old.status_code not in ('pending', 'in_progress', 'blocked', 'needs_changes') or (to_jsonb(new) - array['status_code', 'updated_at']) is distinct from (to_jsonb(old) - array['status_code', 'updated_at']) then
        raise exception 'El colaborador solo puede reportar su avance';
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists guard_task_review on public.tasks;
create trigger guard_task_review
before insert or update on public.tasks
for each row execute function private.guard_task_review();

-- 4. Actualizar public.nexo_task_command para registrar eventos de auditoría y soportar peso/fechas
create or replace function public.nexo_task_command(p_command text, p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public, private, auth
as $$
declare
  v_task public.tasks;
  v_project public.projects;
  v_delivery public.task_submissions;
  v_id uuid;
  v_member uuid;
  v_file jsonb;
  v_path text;
  v_progress numeric;
  v_confirmed numeric;
  v_assigned uuid;
  v_weight numeric;
  v_reason text;
  v_prev_status text;
  v_new_status text;
begin
  if auth.uid() is null then
    raise exception 'Debes iniciar sesión';
  end if;

  select * into v_task from public.tasks
  where id = (p_payload->>'task_id')::uuid and deleted_at is null
  for update;

  if not found then
    raise exception 'Tarea no disponible';
  end if;

  select * into v_project from public.projects
  where id = v_task.project_id and deleted_at is null;

  if not found or not private.can_access_project(v_project.id) then
    raise exception 'Proyecto no disponible';
  end if;

  if p_command = 'task.team' then
    if not private.has_permission(v_project.organization_id, 'task.manage', v_project.id, coalesce(v_task.area_id, v_project.area_id)) then
      raise exception 'No puedes asignar el equipo de esta tarea';
    end if;
    if v_task.status_code in ('in_review', 'completed', 'cancelled') then
      raise exception 'No cambies el equipo durante la revisión o después del cierre';
    end if;

    v_member := nullif(p_payload->>'responsible_member_id', '')::uuid;
    if v_member is null then
      raise exception 'Selecciona un responsable';
    end if;

    if jsonb_typeof(p_payload->'collaborator_member_ids') is distinct from 'array' then
      raise exception 'Lista de colaboradores inválida';
    end if;

    delete from public.task_assignees
    where task_id = v_task.id and assignment_type in ('responsible', 'collaborator', 'reviewer');

    insert into public.task_assignees(task_id, member_id, assignment_type, assigned_by)
    values (v_task.id, v_member, 'responsible', auth.uid());

    update public.tasks set responsible_id = v_member where id = v_task.id;

    for v_assigned in select distinct value::uuid from jsonb_array_elements_text(p_payload->'collaborator_member_ids') loop
      if v_assigned = v_member then
        raise exception 'El responsable ya ejecuta la tarea';
      end if;
      insert into public.task_assignees(task_id, member_id, assignment_type, assigned_by)
      values (v_task.id, v_assigned, 'collaborator', auth.uid());
    end loop;

    v_member := nullif(p_payload->>'reviewer_member_id', '')::uuid;
    if v_member is not null then
      if exists (
        select 1 from public.task_assignees
        where task_id = v_task.id and member_id = v_member and assignment_type in ('responsible', 'collaborator')
      ) then
        raise exception 'El revisor debe ser distinto de quienes ejecutan la tarea';
      end if;
      insert into public.task_assignees(task_id, member_id, assignment_type, assigned_by)
      values (v_task.id, v_member, 'reviewer', auth.uid());
    end if;

    if not exists (
      select 1 from public.organization_members m
      where m.organization_id = v_project.organization_id and m.status = 'active'
        and private.task_reviewer(v_task.id, m.user_id) and not private.task_worker(v_task.id, m.user_id)
    ) then
      raise exception 'Asigna un revisor distinto del responsable y colaboradores';
    end if;

  elsif p_command = 'task.configure' then
    if not private.has_permission(v_project.organization_id, 'task.manage', v_project.id, coalesce(v_task.area_id, v_project.area_id)) then
      raise exception 'No puedes configurar la tarea';
    end if;
    if v_task.status_code in ('in_review', 'completed') then
      raise exception 'No cambies la configuración durante la revisión o después de aprobar';
    end if;

    if length(trim(coalesce(p_payload->>'acceptance_criteria', ''))) > 5000 then
      raise exception 'Los criterios son demasiado extensos';
    end if;

    v_weight := coalesce((p_payload->>'weight')::numeric, v_task.weight, 1);
    if v_weight <= 0 then
      raise exception 'El peso de la tarea debe ser mayor a cero';
    end if;

    v_member := nullif(p_payload->>'reviewer_member_id', '')::uuid;
    if v_member is not null and (
      not exists (
        select 1 from public.project_members pm
        join public.organization_members m on m.id = pm.member_id
        where pm.project_id = v_task.project_id and pm.member_id = v_member and pm.left_at is null and m.status = 'active'
      ) or exists (
        select 1 from public.task_assignees
        where task_id = v_task.id and member_id = v_member and assignment_type in ('responsible', 'collaborator')
      )
    ) then
      raise exception 'El revisor debe pertenecer al equipo y no ejecutar esta tarea';
    end if;

    update public.tasks set
      acceptance_criteria = nullif(trim(p_payload->>'acceptance_criteria'), ''),
      evidence_required = coalesce((p_payload->>'requires_evidence')::boolean, (p_payload->>'evidence_required')::boolean, true),
      requires_evidence = coalesce((p_payload->>'requires_evidence')::boolean, (p_payload->>'evidence_required')::boolean, true),
      weight = v_weight,
      start_date = coalesce((p_payload->>'start_date')::date, start_date),
      due_date = coalesce((p_payload->>'due_date')::date, due_date)
    where id = v_task.id;

    delete from public.task_assignees where task_id = v_task.id and assignment_type = 'reviewer';
    if v_member is not null then
      insert into public.task_assignees(task_id, member_id, assignment_type, assigned_by)
      values (v_task.id, v_member, 'reviewer', auth.uid());
    end if;

  elsif p_command = 'task.submit' then
    if not private.task_worker(v_task.id) then
      raise exception 'Solo un colaborador asignado puede entregar esta tarea';
    end if;
    if v_task.status_code not in ('pending', 'in_progress', 'blocked', 'needs_changes') then
      raise exception 'La tarea ya está en revisión o cerrada';
    end if;

    v_progress := (p_payload->>'requested_progress')::numeric;
    if v_progress is null or v_progress < 0 or v_progress > 100 or v_progress <> trunc(v_progress) or v_progress <= v_task.progress then
      raise exception 'El porcentaje solicitado debe ser mayor al avance actual y hasta 100';
    end if;

    if not exists (
      select 1 from public.organization_members m
      where m.organization_id = v_project.organization_id and m.status = 'active'
        and m.user_id <> auth.uid() and private.task_reviewer(v_task.id, m.user_id) and not private.task_worker(v_task.id, m.user_id)
    ) then
      raise exception 'El jefe debe asignar un revisor distinto de los ejecutores';
    end if;

    if jsonb_typeof(p_payload->'files') is distinct from 'array' or jsonb_array_length(p_payload->'files') > 10 then
      raise exception 'Puedes adjuntar hasta 10 evidencias';
    end if;

    if coalesce(v_task.requires_evidence, v_task.evidence_required, true) and jsonb_array_length(p_payload->'files') = 0 then
      raise exception 'Esta tarea requiere al menos una evidencia';
    end if;

    if length(trim(coalesce(p_payload->>'summary', ''))) < 10 or length(p_payload->>'summary') > 5000 then
      raise exception 'Describe lo realizado (10 a 5000 caracteres)';
    end if;

    insert into public.task_submissions(task_id, submitted_by, summary, criteria_snapshot, requested_progress)
    values (v_task.id, auth.uid(), trim(p_payload->>'summary'), coalesce(nullif(trim(v_task.acceptance_criteria), ''), nullif(trim(v_task.description), ''), v_task.title), v_progress)
    returning id into v_id;

    for v_file in select value from jsonb_array_elements(p_payload->'files') loop
      v_path := v_file->>'path';
      if split_part(v_path, '/', 1) is distinct from auth.uid()::text or split_part(v_path, '/', 2) is distinct from v_task.id::text or not exists (
        select 1 from storage.objects where bucket_id = 'task-evidence' and name = v_path
      ) then
        raise exception 'Evidencia no disponible o ajena a esta tarea';
      end if;

      if not exists (
        select 1 from storage.objects o
        where o.bucket_id = 'task-evidence' and o.name = v_path
          and o.metadata->>'mimetype' = v_file->>'mime_type'
          and (o.metadata->>'size')::bigint = (v_file->>'file_size')::bigint
      ) then
        raise exception 'Los datos de la evidencia no coinciden con el archivo almacenado';
      end if;

      if (v_file->>'mime_type') not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf', 'video/mp4', 'video/webm')
        or length(coalesce(v_file->>'file_name', '')) not between 1 and 250 then
        raise exception 'Archivo no permitido';
      end if;

      insert into public.task_evidence(submission_id, storage_path, file_name, mime_type, file_size)
      values (v_id, v_path, v_file->>'file_name', v_file->>'mime_type', (v_file->>'file_size')::bigint);
    end loop;

    v_prev_status := v_task.status_code;
    update public.tasks set status_code = 'in_review', completed_at = null where id = v_task.id;

    -- Auditoría
    perform public.log_audit_event(
      v_project.organization_id,
      auth.uid(),
      'task',
      v_task.id,
      'submit_review',
      v_prev_status,
      'in_review',
      null,
      jsonb_build_object('submission_id', v_id, 'requested_progress', v_progress)
    );

    insert into public.notifications(organization_id, recipient_user_id, notification_type, title, body, action_url)
    select v_project.organization_id, m.user_id, 'task.review', 'Entrega pendiente de revisión', v_task.title, '/tareas?revision=' || v_task.id
    from public.organization_members m
    where m.organization_id = v_project.organization_id and m.status = 'active'
      and m.user_id <> auth.uid() and private.task_reviewer(v_task.id, m.user_id) and not private.task_worker(v_task.id, m.user_id);

  elsif p_command = 'task.review' then
    if not private.task_reviewer(v_task.id) then
      raise exception 'No eres jefe o revisor autorizado de esta tarea';
    end if;

    select * into v_delivery from public.task_submissions
    where id = (p_payload->>'submission_id')::uuid and task_id = v_task.id
    for update;

    if not found or v_delivery.status <> 'pending' or v_task.status_code <> 'in_review' then
      raise exception 'Esta entrega ya fue revisada o no está pendiente';
    end if;

    -- SoD: Quien envió no puede revisar su propia entrega
    if v_delivery.submitted_by = auth.uid() or private.task_worker(v_task.id) then
      raise exception 'No puedes aprobar ni revisar tu propia tarea';
    end if;

    if coalesce(p_payload->>'decision', '') not in ('approved', 'needs_changes') then
      raise exception 'Decisión inválida';
    end if;

    if length(coalesce(p_payload->>'comment', '')) > 5000 or (
      p_payload->>'decision' = 'needs_changes' and length(trim(coalesce(p_payload->>'comment', ''))) < 10
    ) then
      raise exception 'Indica qué debe corregirse (mínimo 10 caracteres)';
    end if;

    if p_payload->>'decision' = 'approved' then
      if coalesce(p_payload->>'evidence_checked', '') not in ('on', 'true') then
        raise exception 'Confirma que revisaste las fotos o archivos de la entrega';
      end if;
      if coalesce(v_task.requires_evidence, true) and not exists (
        select 1 from public.task_evidence where submission_id = v_delivery.id
      ) then
        raise exception 'Revisa una evidencia antes de aprobar el avance';
      end if;

      v_confirmed := coalesce(nullif(p_payload->>'confirmed_progress', '')::numeric, v_delivery.requested_progress);
      if v_confirmed < v_task.progress or v_confirmed > v_delivery.requested_progress or v_confirmed <> trunc(v_confirmed) then
        raise exception 'El avance confirmado debe estar entre el avance registrado y el porcentaje solicitado';
      end if;
      if v_confirmed < v_delivery.requested_progress and length(trim(coalesce(p_payload->>'comment', ''))) < 10 then
        raise exception 'Explica el motivo por el cual confirmas un porcentaje menor (mínimo 10 caracteres)';
      end if;
    end if;

    v_new_status := case
      when p_payload->>'decision' = 'approved' then
        case when v_confirmed = 100 then 'completed' else 'in_progress' end
      else 'needs_changes'
    end;

    update public.task_submissions set
      status = p_payload->>'decision',
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      review_comment = nullif(trim(p_payload->>'comment'), ''),
      evidence_checked = coalesce(p_payload->>'evidence_checked', '') in ('on', 'true'),
      confirmed_progress = case when p_payload->>'decision' = 'approved' then v_confirmed else null end
    where id = v_delivery.id;

    update public.tasks set
      status_code = v_new_status,
      progress = case when p_payload->>'decision' = 'approved' then v_confirmed else progress end,
      completed_at = case when p_payload->>'decision' = 'approved' and v_confirmed = 100 then now() else null end
    where id = v_task.id;

    -- Auditoría obligatoria
    perform public.log_audit_event(
      v_project.organization_id,
      auth.uid(),
      'task',
      v_task.id,
      case when p_payload->>'decision' = 'approved' then 'approve_review' else 'request_correction' end,
      'in_review',
      v_new_status,
      nullif(trim(p_payload->>'comment'), ''),
      jsonb_build_object(
        'submission_id', v_delivery.id,
        'decision', p_payload->>'decision',
        'confirmed_progress', v_confirmed
      )
    );

    insert into public.notifications(organization_id, recipient_user_id, notification_type, title, body, action_url)
    values (
      v_project.organization_id,
      v_delivery.submitted_by,
      'task.reviewed',
      case when p_payload->>'decision' = 'approved' then case when v_confirmed = 100 then 'Tarea aprobada' else 'Avance validado' end else 'Entrega por corregir' end,
      v_task.title,
      '/tareas?id=' || v_task.id
    );

    v_id := v_delivery.id;

  elsif p_command = 'task.cancel' then
    if not private.has_permission(v_project.organization_id, 'task.manage', v_project.id, coalesce(v_task.area_id, v_project.area_id)) then
      raise exception 'No tienes permiso para cancelar esta tarea';
    end if;
    if v_task.status_code = 'completed' then
      raise exception 'No se puede cancelar una tarea completada';
    end if;

    v_reason := trim(coalesce(p_payload->>'reason', ''));
    if length(v_reason) < 10 then
      raise exception 'Indica el motivo de la cancelación (mínimo 10 caracteres)';
    end if;

    v_prev_status := v_task.status_code;
    update public.tasks set status_code = 'cancelled', updated_at = now() where id = v_task.id;

    perform public.log_audit_event(
      v_project.organization_id,
      auth.uid(),
      'task',
      v_task.id,
      'cancel',
      v_prev_status,
      'cancelled',
      v_reason,
      jsonb_build_object('task_title', v_task.title)
    );

  else
    raise exception 'Operación inválida';
  end if;

  return coalesce(v_id, v_task.id);
end;
$$;

revoke all on function public.nexo_task_command(text, jsonb) from public, anon;
grant execute on function public.nexo_task_command(text, jsonb) to authenticated;

-- 5. Función y vista para Avance Ponderado del Proyecto:
--    project_progress = Σ(weight × progress) / Σ(weight) sobre tareas no canceladas
create or replace function public.project_weighted_progress(p_project_id uuid)
returns numeric
language sql
stable
security definer
set search_path = public, private, auth
as $$
  select coalesce(
    round(
      sum(case when t.deleted_at is null and t.status_code <> 'cancelled' then coalesce(t.weight, 1) * coalesce(t.progress, 0) else 0 end)
      / nullif(sum(case when t.deleted_at is null and t.status_code <> 'cancelled' then coalesce(t.weight, 1) else 0 end), 0)
    , 2),
    0
  )
  from public.tasks t
  where t.project_id = p_project_id and t.deleted_at is null;
$$;

grant execute on function public.project_weighted_progress(uuid) to authenticated, anon, service_role;

-- Recrear la vista public.project_progress_summary con la ponderación exacta
drop view if exists public.project_progress_summary cascade;
create view public.project_progress_summary
with (security_invoker = true)
as
select
  p.id as project_id,
  p.organization_id,
  p.code,
  p.name,
  p.status_code,
  count(t.id) filter (where t.deleted_at is null) as total_tasks,
  count(t.id) filter (where t.deleted_at is null and t.status_code = 'completed') as completed_tasks,
  count(t.id) filter (where t.deleted_at is null and coalesce(t.due_date, t.due_at::date) < current_date and t.status_code not in ('completed', 'cancelled')) as overdue_tasks,
  coalesce(
    round(
      sum(case when t.deleted_at is null and t.status_code <> 'cancelled' then coalesce(t.weight, 1) * coalesce(t.progress, 0) else 0 end)
      / nullif(sum(case when t.deleted_at is null and t.status_code <> 'cancelled' then coalesce(t.weight, 1) else 0 end), 0)
    , 2),
    0
  ) as progress_percent
from public.projects p
left join public.tasks t on t.project_id = p.id
where p.deleted_at is null
group by p.id, p.organization_id, p.code, p.name, p.status_code;

grant select on public.project_progress_summary to authenticated, anon, service_role;

commit;
