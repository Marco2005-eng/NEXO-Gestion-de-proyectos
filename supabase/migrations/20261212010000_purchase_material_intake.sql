-- Alta de catálogo y compra en una transacción. Las existencias se mueven
-- únicamente mediante la verificación de compra existente.
begin;
create or replace function public.nexo_save_material_intake(p_payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
 v_project public.projects;
 v_item jsonb;
 v_new jsonb;
 v_items jsonb := '[]'::jsonb;
 v_material uuid;
 v_existing uuid;
 v_sku text;
 v_name text;
 v_unit text;
 v_kind text;
begin
 if auth.uid() is null then raise exception 'Debes iniciar sesión.'; end if;
 select * into v_project from public.projects where id=(p_payload->>'project_id')::uuid
 and organization_id=(p_payload->>'organization_id')::uuid and deleted_at is null for update;
 if not found then raise exception 'Selecciona un proyecto válido.'; end if;
 if v_project.status_code in ('closing','completed') then raise exception 'El proyecto no admite nuevos ingresos.'; end if;
 if not private.is_platform_admin() and not (
 private.has_permission(v_project.organization_id,'material.purchase',v_project.id,v_project.area_id)
 or private.has_permission(v_project.organization_id,'material.manage_stock',v_project.id,v_project.area_id)
 or private.has_permission(v_project.organization_id,'organization.manage')) then
 raise exception 'No tienes permiso para registrar ingresos en este proyecto.'; end if;
 if not exists(select 1 from public.warehouses where id=(p_payload->>'warehouse_id')::uuid
 and project_id=v_project.id and organization_id=v_project.organization_id and is_active) then
 raise exception 'El almacén debe pertenecer al proyecto seleccionado.'; end if;
 -- Serializar reintentos del mismo formulario antes de crear fichas nuevas.
 if nullif(p_payload->>'client_token','') is not null and nullif(p_payload->>'id','') is null then
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text || ':' || (p_payload->>'client_token'),0));
 select id into v_existing from public.material_purchases where created_by=auth.uid()
 and client_token=p_payload->>'client_token' and organization_id=v_project.organization_id and project_id=v_project.id;
 if found then return v_existing; end if;
 end if;
 if jsonb_typeof(p_payload->'items') is distinct from 'array' or jsonb_array_length(p_payload->'items') not between 1 and 100 then
 raise exception 'Registra entre 1 y 100 materiales.'; end if;
 for v_item in select value from jsonb_array_elements(p_payload->'items') loop
 if jsonb_typeof(v_item->'quantity') is distinct from 'number' or jsonb_typeof(v_item->'unit_cost') is distinct from 'number' then
 raise exception 'Indica una cantidad y costo unitario numéricos.'; end if;
 if (v_item->>'quantity')::numeric <= 0 or (v_item->>'unit_cost')::numeric <= 0 then
 raise exception 'La cantidad y el costo unitario deben ser mayores que cero.'; end if;
 v_new:=v_item->'new_material';
 if v_new is not null and v_new <> 'null'::jsonb then
 if not private.is_platform_admin() and not private.has_permission(v_project.organization_id,'material.manage_catalog',v_project.id,v_project.area_id) then
 raise exception 'No tienes permiso para crear materiales en este proyecto.'; end if;
 if nullif(v_item->>'material_id','') is not null then raise exception 'Selecciona un material o crea uno nuevo.'; end if;
 v_sku:=upper(trim(coalesce(v_new->>'sku','')));
 v_name:=trim(coalesce(v_new->>'name',''));
 v_unit:=lower(trim(coalesce(v_new->>'unit','')));
 v_kind:=coalesce(v_new->>'kind','consumable');
 if length(v_sku) not between 1 and 40 or length(v_name) not between 1 and 200
 or length(v_unit) not between 1 and 40 or v_kind not in ('consumable','returnable') then
 raise exception 'Completa código, nombre, unidad y clasificación del nuevo material.'; end if;
 if exists(select 1 from public.materials where organization_id=v_project.organization_id and upper(sku)=v_sku) then
 raise exception 'El código % ya existe. Selecciona el material del catálogo.',v_sku; end if;
 insert into public.materials(organization_id,sku,name,unit_of_measure,material_kind,standard_cost,requires_usage_report,requires_return,created_by)
 values(v_project.organization_id,v_sku,v_name,v_unit,v_kind,(v_item->>'unit_cost')::numeric,v_kind='consumable',v_kind='returnable',auth.uid()) returning id into v_material;
 perform public.log_audit_event(v_project.organization_id,'material',v_material,'create',null,null,'Material registrado desde compra',jsonb_build_object('project_id',v_project.id));
 else
 v_material:=nullif(v_item->>'material_id','')::uuid;
 end if;
 v_items:=v_items || jsonb_build_array(jsonb_build_object('material_id',v_material,'quantity',v_item->'quantity','unit_cost',v_item->'unit_cost'));
 end loop;
 return public.nexo_save_purchase(jsonb_set(p_payload,'{items}',v_items));
end;
$$;
revoke all on function public.nexo_save_material_intake(jsonb) from public, anon;
grant execute on function public.nexo_save_material_intake(jsonb) to authenticated;
commit;
