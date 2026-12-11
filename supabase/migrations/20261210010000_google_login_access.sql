-- Google identifica al usuario, pero no crea membresías ni acepta invitaciones.
begin;
create or replace function public.nexo_google_login_access() returns jsonb
language plpgsql security definer set search_path='' as $$
declare v_user auth.users;v_invitation public.email_invitations;
begin
 if auth.uid() is null then return jsonb_build_object('allowed',false);end if;
 select * into v_user from auth.users where id=auth.uid();
 if not found or v_user.email is null or v_user.email_confirmed_at is null or v_user.banned_until>now() then return jsonb_build_object('allowed',false);end if;
 if private.is_platform_admin() or exists(
  select 1 from public.organization_members m join public.organizations o on o.id=m.organization_id
  where m.user_id=v_user.id and m.status='active' and o.deleted_at is null
 ) then return jsonb_build_object('allowed',true,'next','/');end if;
 select i.* into v_invitation from public.email_invitations i
 join public.organizations o on o.id=i.organization_id and o.deleted_at is null
 join public.projects p on p.id=i.project_id and p.deleted_at is null
 join public.roles r on r.id=i.role_id and r.is_active
 where i.auth_user_id=v_user.id and i.email=lower(v_user.email) and i.status='sent' and i.expires_at>now()
 and not exists(select 1 from public.organization_members m where m.organization_id=i.organization_id and m.user_id=v_user.id and m.status='suspended')
 order by i.created_at desc limit 1;
 if found then return jsonb_build_object('allowed',true,'next','/aceptar-invitacion?id='||v_invitation.id::text||'&version='||v_invitation.version);end if;
 return jsonb_build_object('allowed',false);
end $$;
revoke all on function public.nexo_google_login_access() from public,anon;
grant execute on function public.nexo_google_login_access() to authenticated;
commit;
