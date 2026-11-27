begin;
-- Only the server can claim anonymous recovery requests; no email addresses are stored.
create table public.password_recovery_attempts (
 id uuid primary key default extensions.gen_random_uuid(),
 email_hash text not null check (email_hash ~ '^[a-f0-9]{64}$'),
 ip_hash text not null check (ip_hash ~ '^[a-f0-9]{64}$'),
 created_at timestamptz not null default now()
);
create index password_recovery_attempt_email_idx on public.password_recovery_attempts(email_hash,created_at desc);
create index password_recovery_attempt_ip_idx on public.password_recovery_attempts(ip_hash,created_at desc);
create index password_recovery_attempt_time_idx on public.password_recovery_attempts(created_at);
alter table public.password_recovery_attempts enable row level security;
revoke all on public.password_recovery_attempts from public,anon,authenticated;
grant all on public.password_recovery_attempts to service_role;
create table public.password_recovery_tickets (
 id uuid primary key default extensions.gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '10 minutes',
 consumed_at timestamptz
);
create index password_recovery_tickets_user_idx on public.password_recovery_tickets(user_id,expires_at);
alter table public.password_recovery_tickets enable row level security;
revoke all on public.password_recovery_tickets from public,anon,authenticated;
grant all on public.password_recovery_tickets to service_role;

create function public.nexo_claim_password_recovery(p_email_hash text,p_ip_hash text)
returns boolean language plpgsql security definer set search_path='' as $$
begin
 if p_email_hash is null or p_ip_hash is null or p_email_hash !~ '^[a-f0-9]{64}$' or p_ip_hash !~ '^[a-f0-9]{64}$' then return false; end if;
 perform pg_advisory_xact_lock(hashtextextended('nexo-password-recovery',0));
 delete from public.password_recovery_attempts where created_at<now()-interval '24 hours';
 delete from public.password_recovery_tickets where expires_at<now()-interval '24 hours';
 if exists(select 1 from public.password_recovery_attempts where email_hash=p_email_hash and created_at>now()-interval '60 seconds')
 or (select count(*) from public.password_recovery_attempts where email_hash=p_email_hash and created_at>now()-interval '1 hour')>=3
 or (select count(*) from public.password_recovery_attempts where ip_hash=p_ip_hash and created_at>now()-interval '1 hour')>=10
 or (select count(*) from public.password_recovery_attempts where created_at>now()-interval '1 hour')>=100 then return false; end if;
 insert into public.password_recovery_attempts(email_hash,ip_hash) values(p_email_hash,p_ip_hash);
 return true;
end $$;
revoke all on function public.nexo_claim_password_recovery(text,text) from public,anon,authenticated;
grant execute on function public.nexo_claim_password_recovery(text,text) to service_role;

-- Coordinate task assignment with membership removal, including direct authorized API writes.
create or replace function private.validate_task_project_member()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform 1 from public.project_members pm join public.tasks t on t.project_id=pm.project_id
 where t.id=new.task_id and pm.member_id=new.member_id and pm.left_at is null
 for key share of pm;
 if not found then raise exception 'Agrega primero al usuario al equipo activo del proyecto.'; end if;
 return new;
end $$;

create function public.nexo_remove_project_member(p_project_id uuid,p_member_id uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare v_project public.projects; v_member public.organization_members; v_team public.project_members; v_open integer; v_inherited boolean;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión.'; end if;
 select * into v_project from public.projects where id=p_project_id and deleted_at is null for update;
 if not found or not private.has_permission(v_project.organization_id,'project.manage',v_project.id,v_project.area_id) then raise exception 'No tienes permiso para administrar este proyecto.'; end if;
 select * into v_member from public.organization_members where id=p_member_id and organization_id=v_project.organization_id;
 if not found then raise exception 'El usuario no pertenece a esta organización.'; end if;
 if v_member.user_id=auth.uid() then raise exception 'No puedes quitarte del proyecto desde esta opción.'; end if;
 select * into v_team from public.project_members where project_id=p_project_id and member_id=p_member_id and left_at is null for update;
 if not found then raise exception 'Esta persona ya no forma parte del equipo activo.'; end if;
 if v_project.manager_member_id=p_member_id or v_project.sponsor_member_id=p_member_id then raise exception 'Cambia primero el jefe o patrocinador del proyecto.'; end if;
 if v_team.is_project_manager and not exists(select 1 from public.project_members pm join public.organization_members m on m.id=pm.member_id where pm.project_id=p_project_id and pm.member_id<>p_member_id and pm.is_project_manager and pm.left_at is null and m.status='active') then raise exception 'Asigna otro jefe de proyecto antes de quitar al último.'; end if;
 if exists(select 1 from public.member_role_assignments a join public.roles r on r.id=a.role_id where a.member_id=p_member_id and a.project_id=p_project_id and a.scope_type='project' and (a.valid_until is null or a.valid_until>now()) and r.code<>'member')
 and not private.has_permission(v_project.organization_id,'access.manage',v_project.id,v_project.area_id) then raise exception 'Necesitas permiso para administrar roles antes de quitar a esta persona.'; end if;
 select count(*) into v_open from public.tasks t where t.project_id=p_project_id and t.deleted_at is null and t.status_code not in ('completed','cancelled')
 and (t.responsible_id=p_member_id or exists(select 1 from public.task_assignees a where a.task_id=t.id and a.member_id=p_member_id));
 if v_open>0 then raise exception 'Reasigna primero las % tareas abiertas de esta persona (incluye colaboradores y revisores).',v_open; end if;
 update public.project_members set left_at=now(),is_project_manager=false where id=v_team.id;
 -- Expire even future project grants without affecting area or organization roles.
 update public.member_role_assignments set valid_from=least(valid_from,now()-interval '1 microsecond'),valid_until=now()
 where member_id=p_member_id and project_id=p_project_id and scope_type='project' and (valid_until is null or valid_until>now());
 -- Do not let an outstanding invitation silently add the member back.
 update public.email_invitations set status='revoked' where project_id=p_project_id and email in(select lower(email) from auth.users where id=v_member.user_id) and status in ('sending','sent','failed');
 v_inherited:=private.can_access_project(p_project_id,v_member.user_id);
 perform public.log_audit_event(v_project.organization_id,'project_member',v_team.id,'project.member_removed','active','left','Retiro del equipo del proyecto',jsonb_build_object('project_id',p_project_id,'member_id',p_member_id,'inherited_access',v_inherited));
 return jsonb_build_object('inherited_access',v_inherited);
end $$;
revoke all on function public.nexo_remove_project_member(uuid,uuid) from public,anon;
grant execute on function public.nexo_remove_project_member(uuid,uuid) to authenticated;
commit;
