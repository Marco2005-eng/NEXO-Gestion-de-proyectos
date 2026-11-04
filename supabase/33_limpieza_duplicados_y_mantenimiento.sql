-- 33_limpieza_duplicados_y_mantenimiento.sql
-- Fase 10: Limpieza segura de duplicados, blindaje con índices de unicidad y chequeo de integridad
begin;

-- =============================================================================
-- 1. LIMPIEZA DE DUPLICADOS EN member_role_assignments
-- Elimina asignaciones vigentes idénticas de rol y alcance para el mismo miembro
-- =============================================================================
with ranked as (
  select id,
         row_number() over (
           partition by member_id, role_id, scope_type,
                        coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
                        coalesce(area_id, '00000000-0000-0000-0000-000000000000'::uuid)
           order by created_at desc, id desc
         ) as rn
  from public.member_role_assignments
  where (valid_until is null or valid_until > now())
)
delete from public.member_role_assignments
where id in (select id from ranked where rn > 1);

create unique index if not exists uq_member_role_assignments_scope
  on public.member_role_assignments (
    member_id,
    role_id,
    scope_type,
    (coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid)),
    (coalesce(area_id, '00000000-0000-0000-0000-000000000000'::uuid))
  )
  where valid_until is null;

-- =============================================================================
-- 2. LIMPIEZA DE NOTIFICACIONES REDUNDANTES REPETIDAS
-- =============================================================================
with ranked as (
  select id,
         row_number() over (
           partition by recipient_user_id, title, coalesce(body, ''), coalesce(action_url, '')
           order by created_at desc, id desc
         ) as rn
  from public.notifications
)
delete from public.notifications
where id in (select id from ranked where rn > 1);

-- =============================================================================
-- 3. PURGA DE SILENCIAMIENTOS DE ALERTAS EXPIRADOS (antigüedad > 30 días)
-- =============================================================================
delete from public.alert_acknowledgements
where snoozed_until is not null
  and snoozed_until < now() - interval '30 days';

-- =============================================================================
-- 4. CONSOLIDACIÓN DE CATEGORÍAS DE MATERIALES DUPLICADAS
-- =============================================================================
do $$
declare
  r record;
  v_primary_id uuid;
begin
  for r in (
    select organization_id, lower(trim(code)) as clean_code, count(*) as cnt
    from public.material_categories
    group by organization_id, lower(trim(code))
    having count(*) > 1
  ) loop
    select id into v_primary_id
    from public.material_categories
    where organization_id = r.organization_id and lower(trim(code)) = r.clean_code
    order by id asc
    limit 1;

    -- Reasignar subcategorías hijas
    update public.material_categories
    set parent_category_id = v_primary_id
    where parent_category_id in (
      select id from public.material_categories
      where organization_id = r.organization_id
        and lower(trim(code)) = r.clean_code
        and id <> v_primary_id
    );

    -- Reasignar materiales vinculados a las categorías duplicadas secundarias
    update public.materials
    set category_id = v_primary_id
    where category_id in (
      select id from public.material_categories
      where organization_id = r.organization_id
        and lower(trim(code)) = r.clean_code
        and id <> v_primary_id
    );

    -- Eliminar duplicadas secundarias
    delete from public.material_categories
    where organization_id = r.organization_id
      and lower(trim(code)) = r.clean_code
      and id <> v_primary_id;
  end loop;
end;
$$;

-- =============================================================================
-- 5. RPC DE DIAGNÓSTICO E INTEGRIDAD GLOBAL
-- Permite verificar que el sistema no presente inconsistencias ni duplicados
-- =============================================================================
create or replace function public.nexo_database_integrity_check(p_organization_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_negative_stocks integer := 0;
  v_dup_role_assignments integer := 0;
  v_unjustified_closed_requests integer := 0;
  v_result jsonb;
begin
  -- 1. Comprobar stocks negativos
  select count(*) into v_negative_stocks
  from public.material_stock s
  join public.materials m on m.id = s.material_id
  where (s.on_hand < 0 or s.reserved < 0)
    and (p_organization_id is null or m.organization_id = p_organization_id);

  -- 2. Comprobar duplicados en member_role_assignments
  select coalesce(sum(cnt - 1), 0) into v_dup_role_assignments
  from (
    select member_id, role_id, scope_type,
           coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
           coalesce(area_id, '00000000-0000-0000-0000-000000000000'::uuid),
           count(*) as cnt
    from public.member_role_assignments
    where valid_until is null or valid_until > now()
    group by member_id, role_id, scope_type,
             coalesce(project_id, '00000000-0000-0000-0000-000000000000'::uuid),
             coalesce(area_id, '00000000-0000-0000-0000-000000000000'::uuid)
    having count(*) > 1
  ) t;

  -- 3. Comprobar solicitudes cerradas con diferencia no justificada
  select count(*) into v_unjustified_closed_requests
  from public.material_requests r
  where r.status_code = 'closed'
    and (p_organization_id is null or r.organization_id = p_organization_id)
    and exists (
      select 1 from public.material_request_item_balances b
      where b.request_id = r.id and b.quantity_unjustified > 0
    );

  v_result := jsonb_build_object(
    'healthy', (
      v_negative_stocks = 0
      and v_dup_role_assignments = 0
      and v_unjustified_closed_requests = 0
    ),
    'metrics', jsonb_build_object(
      'negative_stocks', v_negative_stocks,
      'duplicate_role_assignments', v_dup_role_assignments,
      'unjustified_closed_requests', v_unjustified_closed_requests
    ),
    'verified_at', now()
  );

  return v_result;
end;
$$;

grant execute on function public.nexo_database_integrity_check(uuid) to authenticated, service_role;

commit;
