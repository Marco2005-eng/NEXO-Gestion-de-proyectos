-- 20261104000000_audit_events.sql
-- Fase 0: Tabla de auditoría append-only y función helper log_audit_event

create table if not exists public.audit_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_id uuid references auth.users(id),
  entity_type text not null,
  entity_id uuid not null,
  action text not null,
  from_status text,
  to_status text,
  reason text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_audit_events_org on public.audit_events (organization_id, created_at desc);
create index if not exists idx_audit_events_entity on public.audit_events (entity_type, entity_id, created_at desc);
create index if not exists idx_audit_events_actor on public.audit_events (actor_id, created_at desc);

-- Bloqueo estricto de mutaciones (append-only)
create or replace function private.prevent_audit_event_mutation()
returns trigger
language plpgsql
security definer
as $$
begin
  raise exception 'audit_events es inmutable (append-only); no se permiten operaciones de UPDATE ni DELETE.';
end;
$$;

drop trigger if exists tr_prevent_audit_event_mutation on public.audit_events;
create trigger tr_prevent_audit_event_mutation
  before update or delete on public.audit_events
  for each statement execute function private.prevent_audit_event_mutation();

-- Seguridad a nivel de fila (RLS)
alter table public.audit_events enable row level security;

drop policy if exists audit_events_select on public.audit_events;
create policy audit_events_select on public.audit_events
  for select using (
    organization_id in (
      select m.organization_id from public.organization_members m
      where m.user_id = auth.uid() and m.status = 'active'
    )
    and (
      actor_id = auth.uid()
      or private.has_permission(organization_id, 'audit.view', null, null, auth.uid())
      or private.is_platform_admin(auth.uid())
    )
  );

drop policy if exists audit_events_insert on public.audit_events;
create policy audit_events_insert on public.audit_events
  for insert with check (
    organization_id in (
      select m.organization_id from public.organization_members m
      where m.user_id = auth.uid() and m.status = 'active'
    )
  );

grant select, insert, update, delete on public.audit_events to authenticated, service_role;

-- Helper para registrar auditoría dentro de transacciones SQL
create or replace function public.log_audit_event(
  p_organization_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_action text,
  p_from_status text default null,
  p_to_status text default null,
  p_reason text default null,
  p_metadata jsonb default '{}'::jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, private, auth
as $$
declare
  v_actor_id uuid := auth.uid();
  v_event_id uuid;
  v_reason text := trim(coalesce(p_reason, ''));
  v_action text := lower(trim(p_action));
begin
  -- Regla general: Todo rechazo, solicitud de corrección, cancelación o anulación exige motivo (mínimo 10 caracteres)
  if v_action in ('reject', 'rejection', 'rechazar', 'request_correction', 'needs_changes', 'cancel', 'cancelar', 'anular') then
    if length(v_reason) < 10 then
      raise exception 'El motivo es obligatorio y debe tener al menos 10 caracteres.';
    end if;
  end if;

  insert into public.audit_events (
    organization_id,
    actor_id,
    entity_type,
    entity_id,
    action,
    from_status,
    to_status,
    reason,
    metadata
  ) values (
    p_organization_id,
    v_actor_id,
    p_entity_type,
    p_entity_id,
    p_action,
    p_from_status,
    p_to_status,
    nullif(v_reason, ''),
    coalesce(p_metadata, '{}'::jsonb)
  ) returning id into v_event_id;

  return v_event_id;
end;
$$;

grant execute on function public.log_audit_event(uuid, text, uuid, text, text, text, text, jsonb) to authenticated, service_role;

-- Sobrecarga exacta de 9 parámetros (sin defaults para no colisionar con la de 4..8 argumentos)
create or replace function public.log_audit_event(
  p_organization_id uuid,
  p_actor_id uuid,
  p_entity_type text,
  p_entity_id uuid,
  p_action text,
  p_from_status text,
  p_to_status text,
  p_reason text,
  p_metadata jsonb
) returns uuid
language plpgsql
security definer
set search_path = public, private, auth
as $$
begin
  return public.log_audit_event(
    p_organization_id,
    p_entity_type,
    p_entity_id,
    p_action,
    p_from_status,
    p_to_status,
    p_reason,
    p_metadata
  );
end;
$$;

grant execute on function public.log_audit_event(uuid, uuid, text, uuid, text, text, text, text, jsonb) to authenticated, service_role;

-- Procedimiento RPC para consultar el historial de auditoría de una entidad específica
create or replace function public.nexo_entity_audit_events(
  p_entity_type text,
  p_entity_id uuid
)
returns table (
  id uuid,
  organization_id uuid,
  actor_id uuid,
  actor_name text,
  entity_type text,
  entity_id uuid,
  action text,
  from_status text,
  to_status text,
  reason text,
  metadata jsonb,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = public, private, auth
as $$
declare
  v_org_id uuid;
begin
  select e.organization_id into v_org_id
  from public.audit_events e
  where e.entity_type = p_entity_type and e.entity_id = p_entity_id
  limit 1;

  if v_org_id is null then
    return;
  end if;

  if not private.is_org_member(v_org_id) then
    raise exception 'No perteneces a la organización del registro.';
  end if;

  return query
  select
    e.id,
    e.organization_id,
    e.actor_id,
    coalesce(p.display_name, u.email, 'Usuario')::text as actor_name,
    e.entity_type,
    e.entity_id,
    e.action,
    e.from_status,
    e.to_status,
    e.reason,
    e.metadata,
    e.created_at
  from public.audit_events e
  left join public.profiles p on p.id = e.actor_id
  left join auth.users u on u.id = e.actor_id
  where e.entity_type = p_entity_type and e.entity_id = p_entity_id
  order by e.created_at desc;
end;
$$;

grant execute on function public.nexo_entity_audit_events to authenticated, service_role;
