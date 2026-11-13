-- Permite actualizar la ficha del material (nombre, stock mínimo y precio estándar)
-- exigiendo motivo/evidencia y registrando el cambio en audit_events.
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
  v_reason text;
  v_evidence_ref text;
  v_new_price numeric;
  v_new_minimum numeric;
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

    v_reason := trim(coalesce(p_payload->>'reason', ''));
    if length(v_reason) < 5 then
      raise exception 'Indica el motivo o evidencia de la actualización (mínimo 5 caracteres).';
    end if;

    v_new_minimum := coalesce(nullif(trim(coalesce(p_payload->>'minimum', '')), '')::numeric, 0);
    if v_new_minimum < 0 then
      raise exception 'El stock mínimo no puede ser negativo.';
    end if;

    if nullif(trim(coalesce(p_payload->>'price', '')), '') is not null then
      v_new_price := (p_payload->>'price')::numeric;
      if v_new_price < 0 then
        raise exception 'El precio unitario no puede ser negativo.';
      end if;
    else
      v_new_price := v_material.standard_cost;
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
        minimum_stock = v_new_minimum,
        standard_cost = v_new_price
    where id = v_material.id;

    v_evidence_ref := nullif(trim(coalesce(p_payload->>'evidence_ref', '')), '');

    perform public.log_audit_event(
      v_project.organization_id,
      'material',
      v_material.id,
      'update',
      null,
      null,
      v_reason,
      jsonb_build_object(
        'project_id', v_project.id,
        'sku', v_material.sku,
        'evidence_ref', v_evidence_ref,
        'before', jsonb_build_object(
          'name', v_material.name,
          'minimum_stock', v_material.minimum_stock,
          'standard_cost', v_material.standard_cost
        ),
        'after', jsonb_build_object(
          'name', trim(p_payload->>'name'),
          'minimum_stock', v_new_minimum,
          'standard_cost', v_new_price
        )
      )
    );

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
