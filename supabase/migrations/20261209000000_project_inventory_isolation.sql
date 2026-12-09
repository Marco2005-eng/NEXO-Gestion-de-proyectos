-- Cada almacén operativo pertenece a un proyecto. No reparte saldos ambiguos.
begin;

-- Recupera únicamente almacenes generales cuya historia identifica un solo proyecto.
with references_by_project as (
 select warehouse_id, project_id from public.stock_movements
 union all select i.preferred_warehouse_id,r.project_id from public.material_request_items i join public.material_requests r on r.id=i.request_id
 union all select warehouse_id,project_id from public.material_import_batches
 union all select warehouse_id,project_id from public.material_purchases
), owners as (
 select warehouse_id,(array_agg(distinct project_id))[1] project_id
 from references_by_project group by warehouse_id
 having count(distinct project_id)=1 and count(*)=count(project_id)
)
update public.warehouses w set project_id=o.project_id from owners o
where w.id=o.warehouse_id and w.project_id is null
and exists(select 1 from public.projects p where p.id=o.project_id and p.organization_id=w.organization_id);

-- El almacén principal queda listo incluso antes de la primera carga o compra.
insert into public.warehouses(organization_id,project_id,code,name)
select p.organization_id,p.id,'PRY-'||p.id::text,'Almacén principal · '||left(p.name,120)
from public.projects p where p.deleted_at is null
and not exists(select 1 from public.warehouses w where w.project_id=p.id and w.is_active)
on conflict(organization_id,code) do nothing;

create or replace function private.nexo_project_default_warehouse() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.warehouses(organization_id,project_id,code,name)
 values(new.organization_id,new.id,'PRY-'||new.id::text,'Almacén principal · '||left(new.name,120))
 on conflict(organization_id,code) do nothing;
 return new;
end $$;
drop trigger if exists nexo_project_default_warehouse on public.projects;
create trigger nexo_project_default_warehouse after insert on public.projects
for each row execute function private.nexo_project_default_warehouse();

-- Una comprobación común protege las RPC security definer y las escrituras directas.
create or replace function private.nexo_assert_project_warehouse(p_warehouse uuid,p_project uuid,p_org uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 if p_project is null or not exists(
  select 1 from public.warehouses w join public.projects p on p.id=w.project_id
  where w.id=p_warehouse and w.project_id=p_project and w.organization_id=p_org
    and p.organization_id=p_org and p.deleted_at is null and w.is_active
 ) then raise exception 'El almacén debe pertenecer al proyecto seleccionado. No se permite usar inventario compartido o de otro proyecto.'; end if;
end $$;
revoke all on function private.nexo_assert_project_warehouse(uuid,uuid,uuid) from public,anon,authenticated;

create or replace function private.check_material_warehouse_project() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_project uuid; v_org uuid;
begin
 perform private.nexo_assert_project_warehouse(new.warehouse_id,new.project_id,new.organization_id);
 if new.request_id is not null then
  select project_id,organization_id into v_project,v_org from public.material_requests where id=new.request_id;
  if new.project_id is distinct from v_project or new.organization_id is distinct from v_org then
   raise exception 'El movimiento debe pertenecer al proyecto de su solicitud.';
  end if;
 end if;
 return new;
end $$;

create or replace function private.nexo_inventory_owner_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_project uuid; v_org uuid;
begin
 if tg_table_name='material_request_items' then
  select project_id,organization_id into v_project,v_org from public.material_requests where id=new.request_id;
  perform private.nexo_assert_project_warehouse(new.preferred_warehouse_id,v_project,v_org);
 elsif tg_table_name='warehouse_transfers' then
  select project_id into v_project from public.warehouses where id=new.source_warehouse_id;
  perform private.nexo_assert_project_warehouse(new.source_warehouse_id,v_project,new.organization_id);
  select project_id into v_project from public.warehouses where id=new.target_warehouse_id;
  perform private.nexo_assert_project_warehouse(new.target_warehouse_id,v_project,new.organization_id);
 elsif tg_table_name='inventory_adjustments' then
  select project_id into v_project from public.warehouses where id=new.warehouse_id;
  perform private.nexo_assert_project_warehouse(new.warehouse_id,v_project,new.organization_id);
 else
  perform private.nexo_assert_project_warehouse(new.warehouse_id,new.project_id,new.organization_id);
 end if;
 return new;
end $$;

drop trigger if exists nexo_inventory_owner_guard on public.material_request_items;
create trigger nexo_inventory_owner_guard before insert or update of request_id,preferred_warehouse_id on public.material_request_items
for each row execute function private.nexo_inventory_owner_guard();
drop trigger if exists nexo_inventory_owner_guard on public.material_purchases;
create trigger nexo_inventory_owner_guard before insert or update of project_id,warehouse_id,organization_id,status on public.material_purchases
for each row execute function private.nexo_inventory_owner_guard();
drop trigger if exists nexo_inventory_owner_guard on public.material_import_batches;
create trigger nexo_inventory_owner_guard before insert or update on public.material_import_batches
for each row execute function private.nexo_inventory_owner_guard();
drop trigger if exists nexo_inventory_owner_guard on public.inventory_adjustments;
create trigger nexo_inventory_owner_guard before insert or update of warehouse_id,organization_id,status on public.inventory_adjustments
for each row execute function private.nexo_inventory_owner_guard();
drop trigger if exists nexo_inventory_owner_guard on public.warehouse_transfers;
create trigger nexo_inventory_owner_guard before insert or update of source_warehouse_id,target_warehouse_id,organization_id,status on public.warehouse_transfers
for each row execute function private.nexo_inventory_owner_guard();

-- Impide cambiar el proyecto de un almacén para apropiarse de sus existencias.
create or replace function private.nexo_warehouse_owner_guard() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and (new.project_id is distinct from old.project_id or new.organization_id is distinct from old.organization_id)
 and (exists(select 1 from public.material_stock where warehouse_id=old.id)
   or exists(select 1 from public.stock_movements where warehouse_id=old.id)
   or exists(select 1 from public.material_request_items where preferred_warehouse_id=old.id)
   or exists(select 1 from public.material_purchases where warehouse_id=old.id)
   or exists(select 1 from public.warehouse_transfers where source_warehouse_id=old.id or target_warehouse_id=old.id)) then
  raise exception 'Un almacén con inventario o historial no puede cambiar de proyecto. Registra una transferencia.';
 end if;
 if new.project_id is not null and not exists(select 1 from public.projects where id=new.project_id and organization_id=new.organization_id) then
  raise exception 'El proyecto y el almacén deben pertenecer a la misma organización.';
 end if;
 return new;
end $$;
drop trigger if exists nexo_warehouse_owner_guard on public.warehouses;
create trigger nexo_warehouse_owner_guard before insert or update of project_id,organization_id on public.warehouses
for each row execute function private.nexo_warehouse_owner_guard();

-- Bloquea la reasignación de pedidos que ya tienen líneas de otro proyecto.
create or replace function private.nexo_request_inventory_guard() returns trigger
language plpgsql security definer set search_path='' as $$
declare v_warehouse uuid;
begin
 for v_warehouse in select preferred_warehouse_id from public.material_request_items where request_id=new.id loop
  perform private.nexo_assert_project_warehouse(v_warehouse,new.project_id,new.organization_id);
 end loop;
 return new;
end $$;
drop trigger if exists nexo_request_inventory_guard on public.material_requests;
create trigger nexo_request_inventory_guard before update of project_id,organization_id,status_code on public.material_requests
for each row execute function private.nexo_request_inventory_guard();

-- Los almacenes históricos sin dueño se conservan para conciliación administrativa.
drop policy if exists warehouses_select on public.warehouses;
create policy warehouses_select on public.warehouses for select to authenticated using(
 (project_id is not null and private.can_access_project(project_id) and private.has_permission(organization_id,'material.view',project_id))
 or (project_id is null and private.has_permission(organization_id,'organization.manage'))
);
drop policy if exists stock_movements_select on public.stock_movements;
create policy stock_movements_select on public.stock_movements for select to authenticated using(
 exists(select 1 from public.warehouses w where w.id=warehouse_id and w.organization_id=stock_movements.organization_id
 and w.project_id=stock_movements.project_id and private.can_access_project(w.project_id)
 and private.has_permission(w.organization_id,'material.view',w.project_id))
 or (project_id is null and private.has_permission(organization_id,'organization.manage'))
);

-- Nombre, mínimo y costo editados en un proyecto no alteran los otros inventarios.
alter table public.material_stock add column if not exists project_name text;
alter table public.material_stock add column if not exists project_minimum numeric(18,4) check(project_minimum>=0);
create or replace view public.inventory_availability with(security_invoker=true) as
 select m.id material_id,m.organization_id,m.sku,coalesce(s.project_name,m.name) name,m.unit_of_measure,
 coalesce(s.project_minimum,m.minimum_stock) minimum_stock,w.id warehouse_id,w.name warehouse_name,
 s.on_hand,s.reserved,s.on_hand-s.reserved available,
 case when s.on_hand-s.reserved<=0 then 'out_of_stock' when s.on_hand-s.reserved<=coalesce(s.project_minimum,m.minimum_stock) then 'low_stock' else 'available' end availability_status,
 s.updated_at,coalesce(s.unit_cost,m.standard_cost,0) unit_cost,w.project_id warehouse_project_id
 from public.materials m join public.material_stock s on s.material_id=m.id join public.warehouses w on w.id=s.warehouse_id
 where m.deleted_at is null and m.is_active and w.is_active;

create or replace function public.nexo_import_materials(p_payload jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare
 v_user uuid:=auth.uid();v_project public.projects%rowtype;v_warehouse public.warehouses%rowtype;
 v_material public.materials%rowtype;v_row jsonb;v_batch uuid;v_sku text;v_kind text;v_quantity numeric;v_price numeric;v_minimum numeric;
 v_mode text:=p_payload->>'mode';v_digest text:=p_payload->>'file_digest';v_count integer;
begin
 if v_user is null then raise exception 'Debes iniciar sesión.';end if;
 select * into v_project from public.projects where id=(p_payload->>'project_id')::uuid and deleted_at is null;
 if not found or not private.can_access_project(v_project.id)
 or not private.has_permission(v_project.organization_id,'material.manage_stock',v_project.id,v_project.area_id)
 or not private.has_permission(v_project.organization_id,'material.manage_catalog',v_project.id,v_project.area_id) then raise exception 'No tienes permiso para importar materiales en este proyecto.';end if;
 if v_mode is null or v_mode not in ('initial','purchase') or v_digest is null or v_digest !~ '^[a-f0-9]{64}$' then raise exception 'Operación o archivo inválido.';end if;
 if nullif(trim(p_payload->>'file_name'),'') is null or length(p_payload->>'file_name')>255 then raise exception 'Nombre de archivo inválido.';end if;
 if jsonb_typeof(p_payload->'rows') is distinct from 'array' then raise exception 'Agrega materiales.';end if;
 v_count:=jsonb_array_length(p_payload->'rows');if v_count not between 1 and 1000 then raise exception 'Importa entre 1 y 1000 materiales.';end if;
 if exists(select 1 from jsonb_array_elements(p_payload->'rows') r group by upper(trim(r->>'sku')) having count(*)>1) then raise exception 'Hay códigos repetidos en el archivo.';end if;
 -- Serializa creación del almacén y compras concurrentes en el mismo destino.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_project.id::text,15));
 if nullif(p_payload->>'warehouse_id','') is null then
 insert into public.warehouses(organization_id,project_id,code,name)
 values(v_project.organization_id,v_project.id,'PRY-'||v_project.id::text,'Almacén · '||v_project.name)
 on conflict(organization_id,code) do nothing;
 select * into v_warehouse from public.warehouses where organization_id=v_project.organization_id and code='PRY-'||v_project.id::text for update;
 else
 select * into v_warehouse from public.warehouses where id=(p_payload->>'warehouse_id')::uuid for update;
 end if;
 if v_warehouse.id is null or not v_warehouse.is_active or v_warehouse.organization_id<>v_project.organization_id
 or v_warehouse.project_id is distinct from v_project.id then raise exception 'Almacén fuera de tu alcance.';end if;
 if exists(select 1 from public.material_import_batches where organization_id=v_project.organization_id and warehouse_id=v_warehouse.id and file_digest=v_digest) then raise exception 'Este archivo ya fue importado en este almacén. No se duplicaron existencias.';end if;
 insert into public.material_import_batches(organization_id,project_id,warehouse_id,file_name,file_digest,mode,row_count,created_by)
 values(v_project.organization_id,v_project.id,v_warehouse.id,p_payload->>'file_name',v_digest,v_mode,v_count,v_user) returning id into v_batch;
 for v_row in select * from jsonb_array_elements(p_payload->'rows') order by upper(trim(value->>'sku')) loop
 v_sku:=upper(trim(v_row->>'sku'));v_kind:=v_row->>'kind';
 v_quantity:=(v_row->>'quantity')::numeric;v_price:=(v_row->>'price')::numeric;v_minimum:=(v_row->>'minimum')::numeric;
 if v_sku is null or length(v_sku) not between 1 and 40 or nullif(trim(v_row->>'name'),'') is null or length(v_row->>'name')>200
 or nullif(trim(v_row->>'unit'),'') is null or length(v_row->>'unit')>40 or v_kind is null or v_kind not in('consumable','returnable')
 or v_quantity is null or v_quantity<0 or v_quantity>1000000 or v_quantity<>round(v_quantity,4)
 or v_price is null or v_price<0 or v_price>1000000 or v_price<>round(v_price,4)
 or v_minimum is null or v_minimum<0 or v_minimum>1000000 or v_minimum<>round(v_minimum,4) then raise exception 'Datos inválidos en el material %.',coalesce(v_sku,'sin código');end if;
 insert into public.materials(organization_id,sku,name,unit_of_measure,material_kind,minimum_stock,standard_cost,requires_usage_report,requires_return,created_by)
 values(v_project.organization_id,v_sku,trim(v_row->>'name'),trim(v_row->>'unit'),v_kind,v_minimum,v_price,v_kind='consumable',v_kind='returnable',v_user)
 on conflict(organization_id,sku) do nothing;
 select * into v_material from public.materials where organization_id=v_project.organization_id and sku=v_sku for update;
 if not v_material.is_active or v_material.deleted_at is not null or v_material.material_kind<>v_kind or lower(v_material.unit_of_measure)<>lower(trim(v_row->>'unit')) then raise exception 'El código % existe con otra unidad o tipo, o está inactivo. Corrige el archivo.',v_sku;end if;
 if v_mode='initial' and (exists(select 1 from public.stock_movements where material_id=v_material.id and warehouse_id=v_warehouse.id)
 or exists(select 1 from public.material_stock where material_id=v_material.id and warehouse_id=v_warehouse.id and (on_hand>0 or reserved>0))) then raise exception 'El material % ya tiene existencias o movimientos. Usa Agregar ingreso.',v_sku;end if;
 insert into public.material_stock(material_id,warehouse_id,unit_cost,project_name,project_minimum)
 values(v_material.id,v_warehouse.id,v_price,trim(v_row->>'name'),v_minimum)
 on conflict(material_id,warehouse_id) do update set unit_cost=excluded.unit_cost,
 project_name=coalesce(public.material_stock.project_name,excluded.project_name),
 project_minimum=coalesce(public.material_stock.project_minimum,excluded.project_minimum);
 if v_quantity>0 then
 insert into public.stock_movements(organization_id,material_id,warehouse_id,movement_type_code,quantity,quantity_delta,balance_after,reference_type,reference_id,project_id,recorded_by,reason)
 values(v_project.organization_id,v_material.id,v_warehouse.id,v_mode,v_quantity,0,0,'material_import',v_batch,v_project.id,v_user,'Importación Excel: '||(p_payload->>'file_name'));
 end if;
 end loop;
 return v_batch;
end;$$;
revoke all on function public.nexo_import_materials(jsonb) from public,anon;
grant execute on function public.nexo_import_materials(jsonb) to authenticated;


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
  v_before jsonb;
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

    if not exists (
      select 1 from public.material_stock s join public.warehouses w on w.id=s.warehouse_id
      where s.material_id=v_material.id and w.project_id=v_project.id
      and w.organization_id=v_project.organization_id
    ) then raise exception 'Este material no pertenece al inventario del proyecto.'; end if;

    select jsonb_agg(jsonb_build_object('warehouse_id',s.warehouse_id,
      'name',coalesce(s.project_name,v_material.name),
      'minimum_stock',coalesce(s.project_minimum,v_material.minimum_stock),
      'unit_cost',coalesce(s.unit_cost,v_material.standard_cost))) into v_before
    from public.material_stock s join public.warehouses w on w.id=s.warehouse_id
    where s.material_id=v_material.id and w.project_id=v_project.id;

    -- Conserva el catálogo base y modifica únicamente la ficha del proyecto.
    update public.material_stock s
    set project_name=trim(p_payload->>'name'),project_minimum=v_new_minimum,
        unit_cost=case when nullif(p_payload->>'warehouse_id','')::uuid=s.warehouse_id and nullif(trim(coalesce(p_payload->>'price','')),'') is not null then v_new_price else s.unit_cost end,
        updated_at=now()
    from public.warehouses w
    where s.warehouse_id=w.id and s.material_id=v_material.id and w.project_id=v_project.id;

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
        'before', v_before,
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

commit;
