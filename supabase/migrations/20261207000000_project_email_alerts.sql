-- Avisos redactados por responsables de proyectos y alertas diarias de tareas.
begin;

create table public.project_email_messages (
 id uuid primary key default extensions.gen_random_uuid(),
 organization_id uuid not null references public.organizations(id),
 project_id uuid not null references public.projects(id),
 sender_id uuid references public.profiles(id),
 kind text not null check (kind in ('urgent','meeting','overdue')),
 subject text not null check (length(subject) between 1 and 150),
 body text not null check (length(body) between 1 and 4000),
 meeting_at timestamptz,
 project_name text not null,
 organization_name text not null,
 sender_name text not null,
 task_id uuid references public.tasks(id),
 task_due_date date,
 alert_day date,
 created_at timestamptz not null default now(),
 unique(task_id,alert_day),
 check ((kind='overdue' and task_id is not null and alert_day is not null and task_due_date is not null)
     or (kind<>'overdue' and sender_id is not null and task_id is null and alert_day is null)),
 check ((kind='meeting' and meeting_at is not null) or (kind<>'meeting' and meeting_at is null))
);
create table public.project_email_deliveries (
 id uuid primary key default extensions.gen_random_uuid(),
 message_id uuid not null references public.project_email_messages(id) on delete cascade,
 member_id uuid not null references public.organization_members(id),
 recipient_email text not null,
 status text not null default 'pending' check(status in ('pending','processing','sent','failed','cancelled')),
 attempts integer not null default 0,
 lease_token uuid,
 locked_until timestamptz,
 first_attempt_at timestamptz,
 next_attempt_at timestamptz default now(),
 provider_message_id text,
 last_error text,
 sent_at timestamptz,
 unique(message_id,member_id)
);
create index project_email_messages_project_idx on public.project_email_messages(project_id,created_at desc);
create index project_email_messages_sender_idx on public.project_email_messages(sender_id,created_at desc);
create index project_email_deliveries_pending_idx on public.project_email_deliveries(next_attempt_at)
 where status in ('pending','processing','failed');
alter table public.project_email_messages enable row level security;
alter table public.project_email_deliveries enable row level security;
revoke all on public.project_email_messages,public.project_email_deliveries from public,anon,authenticated;
grant select on public.project_email_messages,public.project_email_deliveries to authenticated;
grant all on public.project_email_messages,public.project_email_deliveries to service_role;

create function private.can_send_project_mail(p_project_id uuid,p_actor uuid default auth.uid())
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.projects p join public.organizations o on o.id=p.organization_id
 where p.id=p_project_id and p.deleted_at is null and p.status_code not in ('completed','cancelled')
 and o.deleted_at is null and o.is_active
 and exists(select 1 from public.profiles pf where pf.id=p_actor and pf.is_active)
 and private.has_permission(p.organization_id,'project.manage',p.id,p.area_id,p_actor));
$$;
revoke all on function private.can_send_project_mail(uuid,uuid) from public,anon;
grant execute on function private.can_send_project_mail(uuid,uuid) to authenticated,service_role;
create policy project_email_messages_read on public.project_email_messages for select to authenticated
 using(private.can_send_project_mail(project_id));
create policy project_email_deliveries_read on public.project_email_deliveries for select to authenticated
 using(exists(select 1 from public.project_email_messages m where m.id=message_id and private.can_send_project_mail(m.project_id)));

create function public.nexo_project_mail_context(p_project_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_result jsonb;
begin
 if auth.uid() is null or not private.can_send_project_mail(p_project_id) then raise exception 'No puedes enviar avisos en este proyecto.'; end if;
 select jsonb_build_object(
  'recipients',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',p.display_name,'email',u.email) order by p.display_name)
    from public.project_members pm join public.organization_members m on m.id=pm.member_id
    join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id
    join public.projects pr on pr.id=pm.project_id
    where pm.project_id=p_project_id and pm.left_at is null and m.status='active' and m.organization_id=pr.organization_id
    and p.is_active and u.email is not null), '[]'::jsonb),
  'messages',coalesce((select jsonb_agg(row_to_json(h) order by h.created_at desc) from (
    select m.id,m.kind,m.subject,m.body,m.meeting_at,m.sender_name,m.created_at,
    count(d.id)::integer as total,
    count(d.id) filter(where d.status='sent')::integer as sent,
    count(d.id) filter(where d.status in ('pending','processing') or (d.status='failed' and d.next_attempt_at is not null))::integer as pending,
    count(d.id) filter(where d.status='failed' and d.next_attempt_at is null)::integer as failed,
    count(d.id) filter(where d.status='cancelled')::integer as cancelled
    from public.project_email_messages m left join public.project_email_deliveries d on d.message_id=m.id
    where m.project_id=p_project_id group by m.id order by m.created_at desc limit 20
  ) h),'[]'::jsonb)) into v_result;
 return v_result;
end $$;
revoke all on function public.nexo_project_mail_context(uuid) from public,anon;
grant execute on function public.nexo_project_mail_context(uuid) to authenticated;

create function public.nexo_prepare_project_mail(p_id uuid,p_project_id uuid,p_kind text,p_subject text,p_body text,p_member_ids uuid[],p_meeting_at timestamptz default null)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_actor uuid:=auth.uid(); v_project public.projects; v_existing public.project_email_messages; v_count integer;
begin
 if v_actor is null or not private.can_send_project_mail(p_project_id,v_actor) then raise exception 'No puedes enviar avisos en este proyecto.'; end if;
 if p_id is null or p_kind is null or p_kind not in ('urgent','meeting') or p_subject is null or length(trim(p_subject)) not between 1 and 150
 or p_subject ~ '[\r\n]' or p_body is null or length(trim(p_body)) not between 1 and 4000
 or coalesce(cardinality(p_member_ids),0) not between 1 and 100 then raise exception 'Revisa el asunto, mensaje y destinatarios (máximo 100).'; end if;
 if (p_kind='meeting' and (p_meeting_at is null or p_meeting_at<=now())) or (p_kind='urgent' and p_meeting_at is not null)
 then raise exception 'Indica una fecha futura para la reunión.'; end if;
 perform pg_advisory_xact_lock(hashtextextended('project-mail:'||v_actor::text,0));
 select * into v_existing from public.project_email_messages where id=p_id;
 if found then
  if v_existing.sender_id=v_actor and v_existing.project_id=p_project_id and v_existing.kind=p_kind
   and v_existing.subject=trim(p_subject) and v_existing.body=trim(p_body) and v_existing.meeting_at is not distinct from p_meeting_at
   and (select array_agg(distinct member_id order by member_id) from public.project_email_deliveries where message_id=p_id)
       = (select array_agg(distinct x order by x) from unnest(p_member_ids) x)
  then return p_id; end if;
  raise exception 'Este envío ya existe con otros datos. Actualiza el formulario.';
 end if;
 if exists(select 1 from public.project_email_messages where sender_id=v_actor and created_at>now()-interval '60 seconds')
 then raise exception 'Espera un minuto antes de crear otro aviso.'; end if;
 if (select count(*) from public.project_email_messages where sender_id=v_actor and created_at>now()-interval '24 hours')>=20
 then raise exception 'Alcanzaste el límite diario de 20 avisos.'; end if;
 select * into v_project from public.projects where id=p_project_id;
 select count(distinct m.id) into v_count from public.organization_members m
 join public.project_members pm on pm.member_id=m.id and pm.project_id=p_project_id and pm.left_at is null
 join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id
 where m.id=any(p_member_ids) and m.organization_id=v_project.organization_id and m.status='active' and p.is_active
 and u.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$';
 if v_count<>(select count(distinct x) from unnest(p_member_ids) x) or array_position(p_member_ids,null) is not null
 then raise exception 'Selecciona únicamente integrantes activos del proyecto con correo válido.'; end if;
 insert into public.project_email_messages(id,organization_id,project_id,sender_id,kind,subject,body,meeting_at,project_name,organization_name,sender_name)
 select p_id,v_project.organization_id,p_project_id,v_actor,p_kind,trim(p_subject),trim(p_body),p_meeting_at,v_project.name,o.name,p.display_name
 from public.organizations o cross join public.profiles p where o.id=v_project.organization_id and p.id=v_actor;
 insert into public.project_email_deliveries(message_id,member_id,recipient_email)
 select p_id,m.id,lower(u.email) from public.organization_members m join auth.users u on u.id=m.user_id where m.id=any(p_member_ids);
 return p_id;
end $$;
revoke all on function public.nexo_prepare_project_mail(uuid,uuid,text,text,text,uuid[],timestamptz) from public,anon;
grant execute on function public.nexo_prepare_project_mail(uuid,uuid,text,text,text,uuid[],timestamptz) to authenticated;

-- Solo el trabajador autenticado con service_role puede generar o procesar alertas.
create function public.nexo_enqueue_overdue_mail(p_now timestamptz default now())
returns integer language plpgsql security definer set search_path='' as $$
declare v_day date:=(p_now at time zone 'America/Lima')::date; v_task record; v_id uuid; v_total integer:=0;
begin
 if extract(hour from p_now at time zone 'America/Lima')<8 then return 0; end if;
 perform pg_advisory_xact_lock(hashtextextended('nexo-overdue-mail',0));
 for v_task in
  select t.id,t.title,t.project_id,pr.organization_id,pr.name as project_name,o.name as organization_name,
    coalesce(t.due_date,(t.due_at at time zone 'America/Lima')::date) as due_date
  from public.tasks t join public.projects pr on pr.id=t.project_id join public.organizations o on o.id=pr.organization_id
  where t.deleted_at is null and pr.deleted_at is null and o.deleted_at is null and o.is_active
  and pr.status_code not in ('completed','cancelled') and t.status_code not in ('completed','cancelled')
  and coalesce(t.due_date,(t.due_at at time zone 'America/Lima')::date)<v_day
  and exists(select 1 from public.organization_members om
    join public.project_members pm on pm.member_id=om.id and pm.project_id=t.project_id and pm.left_at is null
    join public.profiles pf on pf.id=om.user_id join auth.users u on u.id=om.user_id
    where om.organization_id=pr.organization_id and om.status='active' and pf.is_active
    and u.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    and (t.responsible_id=om.id or exists(select 1 from public.task_assignees a where a.task_id=t.id and a.member_id=om.id and a.assignment_type='responsible')))
  and not exists(select 1 from public.project_email_messages m where m.task_id=t.id and m.alert_day=v_day)
  order by t.id limit 200
 loop
  insert into public.project_email_messages(organization_id,project_id,kind,subject,body,project_name,organization_name,sender_name,task_id,task_due_date,alert_day)
  values(v_task.organization_id,v_task.project_id,'overdue','Tarea retrasada: '||left(v_task.title,130),
   'La tarea «'||left(v_task.title,500)||'» venció el '||to_char(v_task.due_date,'DD/MM/YYYY')||'. Revisa el pendiente y registra tu avance en Nexo.',
   v_task.project_name,v_task.organization_name,'Alertas de Nexo',v_task.id,v_task.due_date,v_day) returning id into v_id;
  insert into public.project_email_deliveries(message_id,member_id,recipient_email)
  select distinct v_id,m.id,lower(u.email) from public.tasks t
  join public.organization_members m on m.organization_id=v_task.organization_id
  join public.project_members pm on pm.member_id=m.id and pm.project_id=t.project_id and pm.left_at is null
  join public.profiles p on p.id=m.user_id join auth.users u on u.id=m.user_id
  where t.id=v_task.id and m.status='active' and p.is_active
   and u.email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
   and (t.responsible_id=m.id or exists(select 1 from public.task_assignees a where a.task_id=t.id and a.member_id=m.id and a.assignment_type='responsible'));
  v_total:=v_total+1;
 end loop;
 return v_total;
end $$;
revoke all on function public.nexo_enqueue_overdue_mail(timestamptz) from public,anon,authenticated;
grant execute on function public.nexo_enqueue_overdue_mail(timestamptz) to service_role;

create function private.project_mail_delivery_valid(p_delivery uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.project_email_deliveries d
 join public.project_email_messages m on m.id=d.message_id
 join public.projects pr on pr.id=m.project_id join public.organizations o on o.id=m.organization_id
 join public.organization_members om on om.id=d.member_id and om.organization_id=m.organization_id
 join public.project_members pm on pm.member_id=om.id and pm.project_id=pr.id and pm.left_at is null
 join public.profiles p on p.id=om.user_id join auth.users u on u.id=om.user_id
 where d.id=p_delivery and om.status='active' and p.is_active and lower(u.email)=d.recipient_email
 and pr.deleted_at is null and o.deleted_at is null and o.is_active and pr.status_code not in ('completed','cancelled')
 and ((m.kind<>'overdue' and private.can_send_project_mail(m.project_id,m.sender_id) and (m.meeting_at is null or m.meeting_at>now()))
 or (m.kind='overdue' and exists(select 1 from public.tasks t where t.id=m.task_id and t.project_id=m.project_id
  and t.deleted_at is null and t.status_code not in ('completed','cancelled')
  and coalesce(t.due_date,(t.due_at at time zone 'America/Lima')::date)=m.task_due_date
  and m.alert_day=(now() at time zone 'America/Lima')::date
  and (t.responsible_id=om.id or exists(select 1 from public.task_assignees a where a.task_id=t.id and a.member_id=om.id and a.assignment_type='responsible'))))));
$$;
revoke all on function private.project_mail_delivery_valid(uuid) from public,anon,authenticated;
grant execute on function private.project_mail_delivery_valid(uuid) to service_role;

create function public.nexo_claim_project_mail(p_project_id uuid default null,p_message_id uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_delivery public.project_email_deliveries; v_message public.project_email_messages;
begin
 -- Un arrendamiento evita que dos trabajadores envíen el mismo correo a la vez.
 for v_delivery in select d.* from public.project_email_deliveries d join public.project_email_messages m on m.id=d.message_id
  where (p_project_id is null or m.project_id=p_project_id) and (p_message_id is null or m.id=p_message_id)
   and d.status in ('pending','failed','processing') and d.next_attempt_at<=now()
   and (d.locked_until is null or d.locked_until<now())
  order by case m.kind when 'urgent' then 0 when 'meeting' then 1 else 2 end,m.created_at,d.id for update of d skip locked limit 100
 loop
  if not private.project_mail_delivery_valid(v_delivery.id) then
   update public.project_email_deliveries set status='cancelled',next_attempt_at=null,locked_until=null,lease_token=null where id=v_delivery.id;
   continue;
  end if;
  -- Resend conserva claves idempotentes 24 horas. Nunca repetir después de esa ventana.
  if v_delivery.attempts>=5 or v_delivery.first_attempt_at<now()-interval '20 hours' then
   update public.project_email_deliveries set status='failed',next_attempt_at=null,locked_until=null,lease_token=null,
    last_error='No se confirmó el envío dentro de la ventana de reintentos.' where id=v_delivery.id;
   continue;
  end if;
  update public.project_email_deliveries set status='processing',attempts=attempts+1,
   first_attempt_at=coalesce(first_attempt_at,now()),lease_token=extensions.gen_random_uuid(),locked_until=now()+interval '2 minutes'
   where id=v_delivery.id returning * into v_delivery;
  select * into v_message from public.project_email_messages where id=v_delivery.message_id;
  return jsonb_build_object('delivery',to_jsonb(v_delivery),'message',to_jsonb(v_message));
 end loop;
 return null;
end $$;
revoke all on function public.nexo_claim_project_mail(uuid,uuid) from public,anon,authenticated;
grant execute on function public.nexo_claim_project_mail(uuid,uuid) to service_role;

create function public.nexo_finish_project_mail(p_id uuid,p_lease_token uuid,p_provider_id text default null,p_error text default null,p_retry boolean default true)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 update public.project_email_deliveries set status=case when p_provider_id is not null then 'sent' else 'failed' end,
  provider_message_id=p_provider_id,sent_at=case when p_provider_id is not null then now() else null end,
  last_error=left(p_error,300),locked_until=null,lease_token=null,
  next_attempt_at=case when p_provider_id is null and p_retry and attempts<5 and first_attempt_at>now()-interval '20 hours'
    then now()+interval '5 minutes' else null end
 where id=p_id and status='processing' and lease_token=p_lease_token;
 return found;
end $$;
revoke all on function public.nexo_finish_project_mail(uuid,uuid,text,text,boolean) from public,anon,authenticated;
grant execute on function public.nexo_finish_project_mail(uuid,uuid,text,text,boolean) to service_role;
commit;
