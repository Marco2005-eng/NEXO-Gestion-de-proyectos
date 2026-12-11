begin;
insert into public.project_statuses(code,name,display_order,is_terminal,color)
values('closing','En cierre',45,false,'violet') on conflict(code) do nothing;
alter table public.projects add column if not exists original_planned_end_date date;
alter table public.projects add column if not exists closed_at timestamptz;
alter table public.projects add column if not exists closure_request_id uuid;
alter table public.projects add column if not exists deadline_request_id uuid;
update public.projects set original_planned_end_date=planned_end_date where original_planned_end_date is null;

create table if not exists public.project_signoffs(
 id uuid primary key default extensions.gen_random_uuid(),project_id uuid not null references public.projects(id),
 kind text not null check(kind in ('closure','deadline')),status text not null default 'pending'
 check(status in ('pending','approved','observed','superseded','reopened')),
 actual_end_date date,proposed_deadline date,based_on_deadline date,
 summary text not null check(length(trim(summary)) between 10 and 5000),
 requested_by uuid not null references public.profiles(id),requested_at timestamptz not null default now(),
 decided_at timestamptz,applied_at timestamptz,reopen_reason text,
 check((kind='closure' and actual_end_date is not null and proposed_deadline is null)
 or (kind='deadline' and proposed_deadline is not null and actual_end_date is null))
);
create unique index if not exists project_signoffs_pending on public.project_signoffs(project_id,kind) where status='pending';
create index if not exists project_signoffs_history on public.project_signoffs(project_id,requested_at desc);
create table if not exists public.project_signoff_votes(
 request_id uuid not null references public.project_signoffs(id),member_id uuid not null references public.organization_members(id),
 user_id uuid not null references public.profiles(id),display_name text not null,
 decision text not null default 'pending' check(decision in ('pending','approved','observed')),
 comment text,decided_at timestamptz,primary key(request_id,member_id)
);
alter table public.project_signoffs enable row level security;
alter table public.project_signoff_votes enable row level security;
drop policy if exists project_signoffs_read on public.project_signoffs;
create policy project_signoffs_read on public.project_signoffs for select to authenticated using(private.can_access_project(project_id));
drop policy if exists project_signoff_votes_read on public.project_signoff_votes;
create policy project_signoff_votes_read on public.project_signoff_votes for select to authenticated using(exists(
 select 1 from public.project_signoffs s where s.id=request_id and private.can_access_project(s.project_id)));
revoke all on public.project_signoffs,public.project_signoff_votes from anon,authenticated;
grant select on public.project_signoffs,public.project_signoff_votes to authenticated;

create or replace function private.nexo_project_heads(p_project uuid)
returns table(member_id uuid,user_id uuid,display_name text) language sql stable security definer set search_path='' as $$
 select distinct m.id,m.user_id,coalesce(p.display_name,'Jefe de proyecto')
 from public.project_members pm join public.organization_members m on m.id=pm.member_id
 join public.projects pr on pr.id=pm.project_id and pr.organization_id=m.organization_id
 join public.profiles p on p.id=m.user_id
 where pm.project_id=p_project and pm.is_project_manager and pm.left_at is null and m.status='active';
$$;
create or replace function private.nexo_signoff_heads_match(p_request uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.project_signoff_votes where request_id=p_request)
 and not exists(
 (select h.member_id,h.user_id from public.project_signoffs s cross join lateral private.nexo_project_heads(s.project_id) h where s.id=p_request
 except select v.member_id,v.user_id from public.project_signoff_votes v where v.request_id=p_request)
 union all
 (select v.member_id,v.user_id from public.project_signoff_votes v where v.request_id=p_request
 except select h.member_id,h.user_id from public.project_signoffs s cross join lateral private.nexo_project_heads(s.project_id) h where s.id=p_request)
 );
$$;

create or replace function private.nexo_project_close_blockers(p_project uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_result jsonb:='[]'; v_count bigint; v_project public.projects;
begin
 select * into v_project from public.projects where id=p_project;
 if v_project.planned_end_date is null then v_result:=v_result||jsonb_build_array('Falta registrar la fecha prevista de terminación.'); end if;
 if not exists(select 1 from private.nexo_project_heads(p_project)) then v_result:=v_result||jsonb_build_array('Asigna al menos un jefe activo al proyecto.'); end if;
 if not exists(select 1 from public.tasks where project_id=p_project and deleted_at is null and status_code='completed') then
  v_result:=v_result||jsonb_build_array('Debe existir al menos una tarea completada.'); end if;
 select count(*) into v_count from public.tasks where project_id=p_project and deleted_at is null
 and (status_code not in ('completed','cancelled') or (status_code='completed' and progress<100));
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' tareas sin terminar o sin el 100% aprobado.'); end if;
 select count(*) into v_count from public.tasks t where t.project_id=p_project and t.deleted_at is null and t.status_code='completed'
 and (t.evidence_required or t.requires_evidence) and not exists(
  select 1 from public.task_submissions s where s.task_id=t.id and s.status='approved' and s.confirmed_progress=100
  and s.reviewed_by is not null and s.reviewed_by<>s.submitted_by
  and exists(select 1 from public.task_evidence e where e.submission_id=s.id));
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' tareas sin entrega final aprobada con evidencias.'); end if;
 select count(*) into v_count from public.task_submissions s join public.tasks t on t.id=s.task_id where t.project_id=p_project and t.deleted_at is null and s.status='pending';
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' entregas pendientes de revisión.'); end if;
 select count(*) into v_count from public.material_requests where project_id=p_project and deleted_at is null and status_code not in ('closed','cancelled','rejected');
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' solicitudes de materiales sin cerrar.'); end if;
 select count(*) into v_count from public.material_purchases where project_id=p_project and status not in ('approved','rejected','cancelled');
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' compras pendientes de resolución.'); end if;
 select count(*) into v_count from public.material_returns x join public.material_requests r on r.id=x.request_id where r.project_id=p_project and x.status='registered';
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' devoluciones sin verificar.'); end if;
 select count(*) into v_count from public.material_usage_reports x join public.material_requests r on r.id=x.request_id where r.project_id=p_project and x.status='pending_verification';
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' reportes de consumo sin verificar.'); end if;
 select count(*) into v_count from public.material_stock s join public.warehouses w on w.id=s.warehouse_id where w.project_id=p_project and s.reserved>0;
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' materiales con reservas pendientes.'); end if;
 select count(*) into v_count from public.inventory_adjustments a join public.warehouses w on w.id=a.warehouse_id where w.project_id=p_project and a.status='pending';
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' ajustes de inventario pendientes.'); end if;
 select count(*) into v_count from public.warehouse_transfers t join public.warehouses a on a.id=t.source_warehouse_id join public.warehouses b on b.id=t.target_warehouse_id
 where (a.project_id=p_project or b.project_id=p_project) and t.status not in ('closed','rejected');
 if v_count>0 then v_result:=v_result||jsonb_build_array(v_count||' traslados pendientes de completar.'); end if;
 select count(*) into v_count from public.project_signoffs where project_id=p_project and kind='deadline' and status='pending';
 if v_count>0 then v_result:=v_result||jsonb_build_array('Hay una modificación de plazo pendiente de aprobación.'); end if;
 return v_result;
end $$;

create or replace function public.nexo_project_lifecycle_context(p_project_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_project public.projects; v_history jsonb;
begin
 select * into v_project from public.projects where id=p_project_id and deleted_at is null;
 if auth.uid() is null or not found or not private.can_access_project(p_project_id) then raise exception 'No tienes acceso al proyecto.'; end if;
 select coalesce(jsonb_agg(to_jsonb(h) order by h.requested_at desc),'[]') into v_history from (
  select s.*,private.nexo_signoff_heads_match(s.id) heads_match,
  (select coalesce(jsonb_agg(to_jsonb(v) order by v.display_name),'[]') from public.project_signoff_votes v where v.request_id=s.id) votes
  from public.project_signoffs s where s.project_id=p_project_id order by s.requested_at desc limit 50
 ) h;
 return jsonb_build_object('project',jsonb_build_object('id',v_project.id,'status_code',v_project.status_code,
 'planned_end_date',v_project.planned_end_date,'original_planned_end_date',v_project.original_planned_end_date,
 'actual_end_date',v_project.actual_end_date,'closed_at',v_project.closed_at),
 'is_head',exists(select 1 from private.nexo_project_heads(p_project_id) where user_id=auth.uid()),
 'heads',(select coalesce(jsonb_agg(to_jsonb(h)),'[]') from private.nexo_project_heads(p_project_id) h),
 'blockers',private.nexo_project_close_blockers(p_project_id),'history',v_history);
end $$;

-- No se puede cerrar desde el selector de estado ni cambiar plazos aprobados a mano.
create or replace function private.nexo_project_lifecycle_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_request public.project_signoffs;
begin
 if tg_op='INSERT' then
  if new.status_code in ('closing','completed') then raise exception 'El cierre requiere la confirmación formal de los jefes.'; end if;
  new.original_planned_end_date:=new.planned_end_date;new.closed_at:=null;new.actual_end_date:=null;return new;
 end if;
 if new.original_planned_end_date is distinct from old.original_planned_end_date then raise exception 'La fecha original no puede alterarse.'; end if;
 if new.planned_end_date is distinct from old.planned_end_date then
  if old.planned_end_date is null and old.original_planned_end_date is null then new.original_planned_end_date:=new.planned_end_date;
  else
   select * into v_request from public.project_signoffs where id=new.deadline_request_id and project_id=new.id and kind='deadline' and status='approved' and applied_at is null;
   if not found or v_request.based_on_deadline is distinct from old.planned_end_date or v_request.proposed_deadline is distinct from new.planned_end_date
   or not private.nexo_signoff_heads_match(v_request.id) or exists(select 1 from public.project_signoff_votes where request_id=v_request.id and decision<>'approved') then
    raise exception 'La modificación del plazo requiere aprobación de todos los jefes.'; end if;
  end if;
 end if;
 if old.status_code='completed' and old.closed_at is not null then
  select * into v_request from public.project_signoffs where id=old.closure_request_id and status='reopened' and length(trim(reopen_reason))>=10;
  if new.status_code<>'active' or not found or new.closed_at is not null or new.actual_end_date is not null
   or not exists(select 1 from private.nexo_project_heads(new.id) where user_id=auth.uid()) then raise exception 'El proyecto está cerrado. Reábrelo indicando un motivo antes de modificarlo.'; end if;
 elsif old.status_code='closing' and new.status_code='active' and exists(select 1 from public.project_signoffs where project_id=old.id and kind='closure' and status='pending') then
  raise exception 'Un jefe debe observar la solicitud para devolver el proyecto a corrección.';
 elsif old.status_code='closing' and new.status_code=old.status_code and (to_jsonb(new)-'updated_at') is distinct from (to_jsonb(old)-'updated_at') then
  raise exception 'Los datos del proyecto están bloqueados mientras los jefes confirman el cierre.';
 elsif old.status_code='closing' and new.status_code not in ('closing','active','completed') then
  raise exception 'Resuelve o devuelve la solicitud de cierre antes de cambiar el proyecto.';
 end if;
 if new.status_code='closing' and old.status_code<>'closing' then
  if not exists(select 1 from public.project_signoffs where project_id=new.id and kind='closure' and status='pending') then raise exception 'Solicita formalmente el cierre.'; end if;
 end if;
 if new.status_code='completed' and (old.status_code is distinct from 'completed' or new.closed_at is distinct from old.closed_at or new.actual_end_date is distinct from old.actual_end_date) then
  select * into v_request from public.project_signoffs where id=new.closure_request_id and project_id=new.id and kind='closure' and status='approved' and applied_at is null;
  if not found or new.actual_end_date is distinct from v_request.actual_end_date or new.closed_at is null
    or not private.nexo_signoff_heads_match(v_request.id) or jsonb_array_length(private.nexo_project_close_blockers(new.id))>0
    or exists(select 1 from public.project_signoff_votes where request_id=v_request.id and decision<>'approved') then
   raise exception 'El cierre requiere todas las confirmaciones y ningún pendiente.'; end if;
 elsif old.status_code<>'completed' and (new.actual_end_date is distinct from old.actual_end_date or new.closed_at is distinct from old.closed_at) then
  raise exception 'La fecha real y la confirmación se registran mediante el cierre formal.';
 end if;
 return new;
end $$;
drop trigger if exists nexo_project_lifecycle_guard on public.projects;
create trigger nexo_project_lifecycle_guard before insert or update on public.projects for each row execute function private.nexo_project_lifecycle_guard();

create or replace function public.nexo_project_lifecycle(p_command text,p_payload jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_project public.projects;v_request public.project_signoffs;v_id uuid;v_date date;v_reason text;v_blockers jsonb;v_today date:=(now() at time zone 'America/Lima')::date;
begin
 select * into v_project from public.projects where id=(p_payload->>'project_id')::uuid and deleted_at is null for update;
 if auth.uid() is null or not found or not exists(select 1 from private.nexo_project_heads(v_project.id) where user_id=auth.uid()) then
  raise exception 'Solo los jefes activos del proyecto pueden solicitar o confirmar esta operación.'; end if;
 v_reason:=trim(coalesce(p_payload->>'comment',p_payload->>'summary',''));
 if p_command in ('request_closure','request_deadline') then
  if v_project.status_code='cancelled' or (v_project.status_code='completed' and v_project.closed_at is not null) then raise exception 'Reabre el proyecto antes de solicitar cambios.'; end if;
  if length(v_reason) not between 10 and 5000 then raise exception 'Explica el resultado o el cambio en al menos 10 caracteres.'; end if;
  if p_command='request_closure' then
   v_blockers:=private.nexo_project_close_blockers(v_project.id);
   if jsonb_array_length(v_blockers)>0 then raise exception 'No se puede cerrar: %',v_blockers; end if;
   v_date:=(p_payload->>'actual_end_date')::date;
   if v_date is null or v_date>v_today or v_date<coalesce(v_project.actual_start_date,v_project.planned_start_date,'1900-01-01'::date) then raise exception 'La fecha real debe estar entre el inicio del proyecto y hoy (hora de Lima).'; end if;
  else
   if v_project.status_code='closing' then raise exception 'Devuelve el cierre a corrección antes de modificar el plazo.'; end if;
   v_date:=(p_payload->>'proposed_deadline')::date;
   if v_date is null or v_project.planned_end_date is null or v_date<=v_project.planned_end_date then raise exception 'La ampliación debe ser posterior al plazo vigente.'; end if;
  end if;
  update public.project_signoffs set status='superseded',decided_at=now() where project_id=v_project.id and status='pending'
   and kind=case when p_command='request_closure' then 'closure' else 'deadline' end;
  insert into public.project_signoffs(project_id,kind,actual_end_date,proposed_deadline,based_on_deadline,summary,requested_by)
  values(v_project.id,case when p_command='request_closure' then 'closure' else 'deadline' end,
   case when p_command='request_closure' then v_date end,case when p_command='request_deadline' then v_date end,v_project.planned_end_date,v_reason,auth.uid()) returning id into v_id;
  insert into public.project_signoff_votes(request_id,member_id,user_id,display_name)
   select v_id,member_id,user_id,display_name from private.nexo_project_heads(v_project.id);
  insert into public.notifications(organization_id,recipient_user_id,notification_type,title,body,action_url)
   select v_project.organization_id,user_id,'project.signoff',case when p_command='request_closure' then 'Confirmar cierre del proyecto' else 'Confirmar ampliación de plazo' end,
   v_project.name||' · Se requiere la decisión de todos los jefes.','/proyectos?proyecto='||v_project.id::text||'&id='||v_project.id::text
   from private.nexo_project_heads(v_project.id);
  if p_command='request_closure' then update public.projects set status_code='closing' where id=v_project.id; end if;
 elsif p_command in ('approve','observe') then
  select * into v_request from public.project_signoffs where id=(p_payload->>'request_id')::uuid and project_id=v_project.id and status='pending' for update;
  if not found then raise exception 'La solicitud ya fue resuelta o no pertenece al proyecto.'; end if;
  if not private.nexo_signoff_heads_match(v_request.id) then raise exception 'Los jefes activos cambiaron. Renueva la solicitud para recoger todas las confirmaciones.'; end if;
  if not exists(select 1 from public.project_signoff_votes where request_id=v_request.id and user_id=auth.uid() and (decision='pending' or (p_command='observe' and decision='approved'))) then raise exception 'Ya registraste tu decisión en esta solicitud.'; end if;
  if p_command='approve' and coalesce(p_payload->>'confirmed','')<>'true' then raise exception 'Confirma que revisaste el resultado, la fecha y los pendientes.'; end if;
  if p_command='observe' and length(v_reason)<10 then raise exception 'Explica qué debe corregirse (mínimo 10 caracteres).'; end if;
  if v_request.kind='closure' then
   if v_project.status_code<>'closing' then raise exception 'El proyecto ya no está en cierre.'; end if;
   v_blockers:=private.nexo_project_close_blockers(v_project.id);
   if p_command='approve' and jsonb_array_length(v_blockers)>0 then raise exception 'Resuelve los pendientes antes de confirmar: %',v_blockers; end if;
  end if;
  update public.project_signoff_votes set decision=case when p_command='approve' then 'approved' else 'observed' end,comment=nullif(v_reason,''),decided_at=now()
  where request_id=v_request.id and user_id=auth.uid() and (decision='pending' or (p_command='observe' and decision='approved')); 
  if p_command='observe' then
   update public.project_signoffs set status='observed',decided_at=now() where id=v_request.id;
   if v_request.kind='closure' then update public.projects set status_code='active' where id=v_project.id; end if;
  elsif not exists(select 1 from public.project_signoff_votes where request_id=v_request.id and decision<>'approved') then
   update public.project_signoffs set status='approved',decided_at=now() where id=v_request.id;
   if v_request.kind='closure' then
    update public.projects set status_code='completed',actual_end_date=v_request.actual_end_date,closed_at=now(),closure_request_id=v_request.id where id=v_project.id;
   else
    update public.projects set planned_end_date=v_request.proposed_deadline,deadline_request_id=v_request.id where id=v_project.id;
   end if;
   update public.project_signoffs set applied_at=now() where id=v_request.id;
  end if;
  if p_command='observe' or not exists(select 1 from public.project_signoff_votes where request_id=v_request.id and decision<>'approved') then
   insert into public.notifications(organization_id,recipient_user_id,notification_type,title,body,action_url)
   select v_project.organization_id,user_id,'project.signoff',case when p_command='observe' then 'Proyecto con correcciones' when v_request.kind='closure' then 'Proyecto cerrado formalmente' else 'Ampliación de plazo aprobada' end,
   v_project.name,'/proyectos?proyecto='||v_project.id::text||'&id='||v_project.id::text from private.nexo_project_heads(v_project.id);
  end if;
  v_id:=v_request.id;
 elsif p_command='reopen' then
  if v_project.status_code<>'completed' then raise exception 'Solo se puede reabrir un proyecto terminado.'; end if;
  if length(v_reason)<10 then raise exception 'Indica el motivo de reapertura (mínimo 10 caracteres).'; end if;
  update public.project_signoffs set status='reopened',reopen_reason=v_reason where id=v_project.closure_request_id returning id into v_id;
  update public.projects set status_code='active',actual_end_date=null,closed_at=null where id=v_project.id;
 else raise exception 'Operación de cierre inválida.'; end if;
 perform public.log_audit_event(v_project.organization_id,'project',v_project.id,p_command,null,null,v_reason,jsonb_build_object('request_id',v_id));
 return v_id;
end $$;

-- Serializa las escrituras con el cierre y mantiene el proyecto en consulta tras cerrarlo.
create or replace function private.nexo_project_work_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_row jsonb;v_project uuid;v_status text;v_previous uuid;v_projects uuid[]:='{}';
begin
 if tg_op='DELETE' then v_row:=to_jsonb(old); else v_row:=to_jsonb(new); end if;
 v_project:=nullif(v_row->>'project_id','')::uuid;
 if tg_table_name in ('task_submissions','task_assignees','task_comments','task_progress_entries') then select project_id into v_project from public.tasks where id=(v_row->>'task_id')::uuid;
 elsif tg_table_name='task_evidence' then select t.project_id into v_project from public.tasks t join public.task_submissions s on s.task_id=t.id where s.id=(v_row->>'submission_id')::uuid;
 elsif tg_table_name in ('material_returns','material_usage_reports','material_request_items') then select project_id into v_project from public.material_requests where id=(v_row->>'request_id')::uuid;
 elsif tg_table_name='document_versions' then select project_id into v_project from public.document_library where id=(v_row->>'document_id')::uuid;
 elsif tg_table_name='material_purchase_items' then select project_id into v_project from public.material_purchases where id=(v_row->>'purchase_id')::uuid;
 elsif tg_table_name='material_return_items' then select r.project_id into v_project from public.material_requests r join public.material_returns x on x.request_id=r.id where x.id=(v_row->>'return_id')::uuid;
 elsif tg_table_name='material_usage_report_items' then select r.project_id into v_project from public.material_requests r join public.material_usage_reports x on x.request_id=r.id where x.id=(v_row->>'usage_report_id')::uuid;
 elsif tg_table_name in ('material_stock','inventory_adjustments') then select project_id into v_project from public.warehouses where id=(v_row->>'warehouse_id')::uuid;
 elsif tg_table_name='inventory_adjustment_items' then select w.project_id into v_project from public.warehouses w join public.inventory_adjustments a on a.warehouse_id=w.id where a.id=(v_row->>'adjustment_id')::uuid;
 end if;
 v_projects:=array_append(v_projects,v_project);
 if tg_op='UPDATE' then
  v_previous:=nullif(to_jsonb(old)->>'project_id','')::uuid;
  v_projects:=array_append(v_projects,v_previous);
  if v_row ? 'warehouse_id' then select project_id into v_previous from public.warehouses where id=(to_jsonb(old)->>'warehouse_id')::uuid;v_projects:=array_append(v_projects,v_previous);end if;
  if v_row ? 'request_id' then select project_id into v_previous from public.material_requests where id=(to_jsonb(old)->>'request_id')::uuid;v_projects:=array_append(v_projects,v_previous);end if;
  if v_row ? 'task_id' then select project_id into v_previous from public.tasks where id=(to_jsonb(old)->>'task_id')::uuid;v_projects:=array_append(v_projects,v_previous);end if;
  if v_row ? 'submission_id' then select t.project_id into v_previous from public.tasks t join public.task_submissions x on x.task_id=t.id where x.id=(to_jsonb(old)->>'submission_id')::uuid;v_projects:=array_append(v_projects,v_previous);end if;
  if v_row ? 'document_id' then select project_id into v_previous from public.document_library where id=(to_jsonb(old)->>'document_id')::uuid;v_projects:=array_append(v_projects,v_previous);end if;
  if v_row ? 'purchase_id' then select project_id into v_previous from public.material_purchases where id=(to_jsonb(old)->>'purchase_id')::uuid;v_projects:=array_append(v_projects,v_previous);end if;
 end if;
 if tg_table_name in ('warehouse_transfers','warehouse_transfer_items') then
  select array_agg(distinct w.project_id) into v_projects from public.warehouses w
  where w.id in ((v_row->>'source_warehouse_id')::uuid,(v_row->>'target_warehouse_id')::uuid)
  or exists(select 1 from public.warehouse_transfers t where t.id=(v_row->>'transfer_id')::uuid and w.id in (t.source_warehouse_id,t.target_warehouse_id));
 end if;
 for v_project in select distinct x from unnest(v_projects) x where x is not null order by x loop
  select status_code into v_status from public.projects where id=v_project for update;
  if v_status in ('closing','completed') then raise exception 'El proyecto está en cierre o cerrado. Devuelve el cierre a corrección o reabre el proyecto antes de registrar cambios.'; end if;
 end loop;
 if tg_op='DELETE' then return old; end if;return new;
end $$;
do $$ declare v_table text; begin
 foreach v_table in array array['tasks','task_submissions','task_evidence','material_requests','material_purchases','material_import_batches','stock_movements','material_stock','inventory_adjustments','warehouse_transfers','material_returns','material_usage_reports','material_request_items','material_purchase_items','material_return_items','material_usage_report_items','inventory_adjustment_items','warehouse_transfer_items','task_assignees','task_comments','task_progress_entries','document_versions','document_library','warehouses','documents','activity_diagrams'] loop
  if to_regclass(format('public.%I',v_table)) is not null then
  execute format('drop trigger if exists nexo_project_work_guard on public.%I',v_table);
  execute format('create trigger nexo_project_work_guard before insert or update or delete on public.%I for each row execute function private.nexo_project_work_guard()',v_table);
  end if;
 end loop;
end $$;
-- Conserva los pendientes existentes y añade las decisiones de los jefes.
do $$ begin
 if to_regprocedure('private.nexo_pending_actions_before_closure(uuid)') is null then
  alter function public.get_my_pending_actions(uuid) set schema private;
  alter function private.get_my_pending_actions(uuid) rename to nexo_pending_actions_before_closure;
 end if;
end $$;
revoke all on function private.nexo_pending_actions_before_closure(uuid) from public,anon,authenticated,service_role;
create or replace function public.get_my_pending_actions(p_organization_id uuid default null)
returns table(category text,entity_type text,entity_id uuid,title text,project_id uuid,project_name text,waiting_since timestamptz,due_at timestamptz,severity text,link text)
language sql security definer set search_path='' as $$
 select * from private.nexo_pending_actions_before_closure(p_organization_id)
 union all
 select 'approve'::text,'project'::text,p.id,
 case when not private.nexo_signoff_heads_match(s.id) then 'Renovar confirmaciones: ' else case when s.kind='closure' then 'Confirmar cierre: ' else 'Confirmar ampliación: ' end end||p.name,
 p.id,p.name,s.requested_at,(p.planned_end_date+time '23:59:59') at time zone 'America/Lima',
 case when p.planned_end_date<(now() at time zone 'America/Lima')::date then 'high' else 'medium' end,
 '/proyectos?proyecto='||p.id::text||'&id='||p.id::text
 from public.project_signoffs s join public.projects p on p.id=s.project_id
 cross join lateral private.nexo_project_heads(p.id) h
 left join public.project_signoff_votes v on v.request_id=s.id and v.user_id=h.user_id
 where s.status='pending' and p.deleted_at is null and h.user_id=auth.uid()
 and (p_organization_id is null or p.organization_id=p_organization_id)
 and (v.decision='pending' or not private.nexo_signoff_heads_match(s.id));
$$;
revoke all on function public.get_my_pending_actions(uuid) from public,anon;
grant execute on function public.get_my_pending_actions(uuid) to authenticated,service_role;
revoke all on function private.nexo_project_heads(uuid),private.nexo_signoff_heads_match(uuid),private.nexo_project_close_blockers(uuid) from public,anon,authenticated;
revoke all on function public.nexo_project_lifecycle_context(uuid),public.nexo_project_lifecycle(text,jsonb) from public,anon;
grant execute on function public.nexo_project_lifecycle_context(uuid),public.nexo_project_lifecycle(text,jsonb) to authenticated;
commit;
