-- Corrige la validación de nexo_material_entry al editar fichas de material
-- Permite editar materiales ubicados en almacenes del proyecto o en almacenes generales de la organización.
create or replace function public.nexo_material_entry(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project public.projects;
  v_material public.materials;
  v_id uuid;
begin
  select * into v_project
  from public.projects
  where id = (p_payload->>'project_id')::uuid
    and deleted_at is null;

  if auth.uid() is null
     or not found
     or not private.can_access_project(v_project.id)
     or not private.has_permission(v_project.organization_id, 'material.manage_catalog', v_project.id, v_project.area_id)
     or not private.has_permission(v_project.organization_id, 'material.manage_stock', v_project.id, v_project.area_id) then
    raise exception 'No tienes permiso para gestionar materiales en este proyecto.';
  end if;

  if p_payload->>'operation' = 'edit' then
    select * into v_material
    from public.materials
    where id = (p_payload->>'material_id')::uuid
      and organization_id = v_project.organization_id
      and deleted_at is null
    for update;

    if not found
       or nullif(trim(p_payload->>'name'), '') is null
       or length(p_payload->>'name') > 200 then
      raise exception 'Material o nombre inválido.';
    end if;

    if not private.has_permission(v_project.organization_id, 'material.manage_catalog')
       and not exists (
         select 1
         from public.material_stock s
         join public.warehouses w on w.id = s.warehouse_id
         where s.material_id = v_material.id
           and w.organization_id = v_project.organization_id
           and (w.project_id = v_project.id or w.project_id is null)
       ) then
      raise exception 'Este material no pertenece al inventario del proyecto.';
    end if;

    update public.materials
    set name = trim(p_payload->>'name'),
        minimum_stock = (p_payload->>'minimum')::numeric
    where id = v_material.id;

    return v_material.id;
  end if;

  if p_payload->>'operation' not in ('initial', 'purchase') then
    raise exception 'Operación inválida.';
  end if;

  v_id := public.nexo_import_materials(
    jsonb_build_object(
      'project_id', v_project.id,
      'warehouse_id', p_payload->>'warehouse_id',
      'mode', p_payload->>'operation',
      'file_name', 'Ingreso manual' || case when nullif(trim(p_payload->>'reference'), '') is null then '' else ' · ' || left(trim(p_payload->>'reference'), 180) end,
      'file_digest', p_payload->>'digest',
      'rows', jsonb_build_array(
        jsonb_build_object(
          'sku', p_payload->>'sku',
          'name', p_payload->>'name',
          'unit', p_payload->>'unit',
          'kind', p_payload->>'kind',
          'quantity', (p_payload->>'quantity')::numeric,
          'price', (p_payload->>'price')::numeric,
          'minimum', (p_payload->>'minimum')::numeric
        )
      )
    )
  );

  return v_id;
end;
$$;

revoke all on function public.nexo_material_entry(jsonb) from public, anon;
grant execute on function public.nexo_material_entry(jsonb) to authenticated;
