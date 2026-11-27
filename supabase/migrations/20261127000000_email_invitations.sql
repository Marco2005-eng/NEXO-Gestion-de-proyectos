-- Invitaciones: sin acceso al proyecto hasta la aceptación autenticada.
begin;
create table public.email_invitations (
  id uuid primary key default extensions.gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  project_id uuid not null references public.projects(id),
  role_id uuid not null references public.roles(id),
  email text not null check (email = lower(trim(email)) and length(email) <= 254),
  display_name text not null default '' check (length(display_name) <= 150),
  message text not null default '' check (length(message) <= 1000),
  invited_by uuid not null references public.profiles(id),
  auth_user_id uuid references auth.users(id),
  requires_password boolean not null default false,
  status text not null default 'sending' check (status in ('sending','sent','failed','accepted','revoked')),
  version integer not null default 1,
  send_attempts integer not null default 1,
  provider_message_id text,
  created_at timestamptz not null default now(),
  last_attempt_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '1 hour',
  accepted_at timestamptz
);
create unique index email_invitations_open_uq on public.email_invitations(project_id,email) where status in ('sending','sent','failed');
create index email_invitations_org_created_idx on public.email_invitations(organization_id,created_at desc);
create index email_invitations_actor_time_idx on public.email_invitations(invited_by,last_attempt_at);
alter table public.email_invitations enable row level security;
revoke all on public.email_invitations from public, anon, authenticated;
grant select on public.email_invitations to authenticated;
grant all on public.email_invitations to service_role;

create function private.can_send_project_invitation(p_project uuid,p_role uuid,p_actor uuid default auth.uid())
returns boolean language sql stable security definer set search_path='' as $$
 select exists (
   select 1 from public.projects p join public.roles r on r.organization_id=p.organization_id
   join public.organizations o on o.id=p.organization_id
   where p.id=p_project and r.id=p_role and r.is_active and r.code<>'admin'
   and p.deleted_at is null and o.deleted_at is null and o.is_active
   and private.has_permission(p.organization_id,'user.invite',p.id,p.area_id,p_actor)
   and private.has_permission(p.organization_id,'project.manage',p.id,p.area_id,p_actor)
   and (r.code='member' or private.has_permission(p.organization_id,'access.manage',p.id,p.area_id,p_actor))
 );
$$;
revoke all on function private.can_send_project_invitation(uuid,uuid,uuid) from public,anon;
grant execute on function private.can_send_project_invitation(uuid,uuid,uuid) to authenticated,service_role;
create policy email_invitations_read on public.email_invitations for select to authenticated
 using (private.can_send_project_invitation(project_id,role_id));

create function public.nexo_prepare_email_invitation(p_project_id uuid,p_email text,p_role_code text default 'member',p_display_name text default '',p_message text default '',p_invitation_id uuid default null)
returns public.email_invitations language plpgsql security definer set search_path='' as $$
declare v_project public.projects; v_role public.roles; v_inv public.email_invitations; v_email text; v_actor uuid:=auth.uid();
begin
 if v_actor is null then raise exception 'Debes iniciar sesión.'; end if;
 -- Serialize sends by actor, then by recipient/project, including concurrent requests.
 perform pg_advisory_xact_lock(hashtextextended(v_actor::text,0));
 if p_invitation_id is not null then
   select * into v_inv from public.email_invitations where id=p_invitation_id for update;
   if not found or v_inv.status in ('accepted','revoked') then raise exception 'Esta invitación ya no se puede reenviar.'; end if;
   p_project_id:=v_inv.project_id; p_email:=v_inv.email; p_display_name:=v_inv.display_name; p_message:=v_inv.message;
   select code into p_role_code from public.roles where id=v_inv.role_id;
 end if;
 v_email:=lower(trim(p_email));
 if v_email is null or v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(v_email)>254
    or length(coalesce(p_display_name,''))>150 or length(coalesce(p_message,''))>1000 then raise exception 'Revisa el correo, nombre y mensaje.'; end if;
 select * into v_project from public.projects where id=p_project_id;
 select * into v_role from public.roles where organization_id=v_project.organization_id and code=p_role_code;
 if not private.can_send_project_invitation(p_project_id,v_role.id,v_actor) then raise exception 'No tienes permiso para invitar con ese rol en este proyecto.'; end if;
 if exists(select 1 from public.project_members pm join public.organization_members m on m.id=pm.member_id join auth.users u on u.id=m.user_id where pm.project_id=p_project_id and pm.left_at is null and m.status='active' and lower(u.email)=v_email) then raise exception 'Este correo ya pertenece al equipo del proyecto.'; end if;
 if (select coalesce(sum(send_attempts),0) from public.email_invitations where invited_by=v_actor and last_attempt_at>now()-interval '24 hours')>=50 then raise exception 'Alcanzaste el límite de invitaciones. Intenta mañana.'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_project_id::text||v_email,0));
 select * into v_inv from public.email_invitations where project_id=p_project_id and email=v_email and status in ('sending','sent','failed') for update;
 if found then
   if v_inv.last_attempt_at>now()-interval '60 seconds' then raise exception 'Espera un minuto antes de reenviar.'; end if;
   if v_inv.send_attempts>=5 then raise exception 'Esta invitación alcanzó el máximo de reenvíos.'; end if;
   update public.email_invitations set role_id=v_role.id,display_name=coalesce(trim(p_display_name),''),message=coalesce(trim(p_message),''),invited_by=v_actor,status='sending',version=version+1,send_attempts=send_attempts+1,last_attempt_at=now(),expires_at=now()+interval '1 hour',provider_message_id=null where id=v_inv.id returning * into v_inv;
 else
   insert into public.email_invitations(organization_id,project_id,role_id,email,display_name,message,invited_by)
   values(v_project.organization_id,p_project_id,v_role.id,v_email,coalesce(trim(p_display_name),''),coalesce(trim(p_message),''),v_actor) returning * into v_inv;
 end if;
 return v_inv;
end $$;
revoke all on function public.nexo_prepare_email_invitation(uuid,text,text,text,text,uuid) from public,anon;
grant execute on function public.nexo_prepare_email_invitation(uuid,text,text,text,text,uuid) to authenticated;

create function public.nexo_revoke_email_invitation(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare v_inv public.email_invitations;
begin
 select * into v_inv from public.email_invitations where id=p_id for update;
 if not found or not private.can_send_project_invitation(v_inv.project_id,v_inv.role_id) then raise exception 'No tienes permiso para cancelar esta invitación.'; end if;
 if v_inv.status='accepted' then raise exception 'Esta invitación ya fue aceptada.'; end if;
 update public.email_invitations set status='revoked' where id=p_id;
end $$;
revoke all on function public.nexo_revoke_email_invitation(uuid) from public,anon;
grant execute on function public.nexo_revoke_email_invitation(uuid) to authenticated;

create function public.nexo_accept_email_invitation(p_id uuid,p_version integer)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_inv public.email_invitations; v_member public.organization_members; v_role public.roles; v_email text; v_user uuid:=auth.uid();
begin
 if v_user is null then raise exception 'Verifica primero el enlace de tu correo.'; end if;
 select email into v_email from auth.users where id=v_user;
 select * into v_inv from public.email_invitations where id=p_id for update;
 if not found or v_inv.auth_user_id is distinct from v_user or v_inv.email is distinct from lower(v_email) then raise exception 'La invitación no corresponde a tu cuenta.'; end if;
 if v_inv.status='accepted' then return v_inv.project_id; end if;
 if v_inv.status<>'sent' or v_inv.expires_at<=now() or v_inv.version<>p_version then raise exception 'La invitación venció, se canceló o fue reemplazada. Solicita un nuevo envío.'; end if;
 if not private.can_send_project_invitation(v_inv.project_id,v_inv.role_id,v_inv.invited_by) then raise exception 'El remitente ya no tiene permiso para asignar este acceso. Solicita una nueva invitación.'; end if;
 select * into v_role from public.roles where id=v_inv.role_id;
 -- Prevent competing invitations from racing when creating the same organization member.
 perform pg_advisory_xact_lock(hashtextextended(v_inv.organization_id::text||v_user::text,0));
 select * into v_member from public.organization_members where organization_id=v_inv.organization_id and user_id=v_user for update;
 if found and v_member.status<>'active' then raise exception 'Tu membresía está deshabilitada. Consulta al administrador.'; end if;
 if v_member.id is null then
   insert into public.organization_members(organization_id,user_id,status,invited_by,invited_at,joined_at)
   values(v_inv.organization_id,v_user,'active',v_inv.invited_by,v_inv.created_at,now()) returning * into v_member;
 end if;
 insert into public.project_members(project_id,member_id,is_project_manager,created_by)
 values(v_inv.project_id,v_member.id,v_role.code='project_manager',v_inv.invited_by)
 on conflict(project_id,member_id) do update set left_at=null,is_project_manager=public.project_members.is_project_manager or excluded.is_project_manager;
 if not exists(select 1 from public.member_role_assignments where member_id=v_member.id and role_id=v_role.id and scope_type='project' and project_id=v_inv.project_id and valid_until is null) then
   insert into public.member_role_assignments(organization_id,member_id,role_id,scope_type,project_id,assigned_by)
   values(v_inv.organization_id,v_member.id,v_role.id,'project',v_inv.project_id,v_inv.invited_by);
 end if;
 update public.email_invitations set status='accepted',accepted_at=now() where id=p_id;
 return v_inv.project_id;
end $$;
revoke all on function public.nexo_accept_email_invitation(uuid,integer) from public,anon;
grant execute on function public.nexo_accept_email_invitation(uuid,integer) to authenticated;
commit;
