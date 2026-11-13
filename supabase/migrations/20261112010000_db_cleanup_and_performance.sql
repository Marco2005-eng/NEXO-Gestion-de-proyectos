-- Limpieza de duplicidades y optimización de rendimiento en base de datos
-- 1. Eliminar sobrecarga redundante de log_audit_event (9 params que ignoraba p_actor_id)
drop function if exists public.log_audit_event(uuid, uuid, text, uuid, text, text, text, text, jsonb);

-- 2. Índices faltantes en foreign keys y columnas de filtro frecuente
create index if not exists idx_inventory_adjustments_org_wh_status
  on public.inventory_adjustments (organization_id, warehouse_id, status);

create index if not exists idx_inventory_adjustment_items_adj_mat
  on public.inventory_adjustment_items (adjustment_id, material_id);

create index if not exists idx_warehouse_transfers_org_wh_status
  on public.warehouse_transfers (organization_id, source_warehouse_id, target_warehouse_id, status);

create index if not exists idx_warehouse_transfer_items_tr_mat
  on public.warehouse_transfer_items (transfer_id, material_id);

create index if not exists idx_task_submissions_task_submitted_at
  on public.task_submissions (task_id, submitted_at desc);

create index if not exists idx_task_submissions_submitted_by
  on public.task_submissions (submitted_by);

create index if not exists idx_task_evidence_submission
  on public.task_evidence (submission_id);

create index if not exists idx_document_library_org_project
  on public.document_library (organization_id, project_id);

create index if not exists idx_material_usage_reports_request
  on public.material_usage_reports (request_id);

create index if not exists idx_material_delivery_items_delivery
  on public.material_delivery_items (delivery_id);

create index if not exists idx_material_return_items_return
  on public.material_return_items (return_id);

create index if not exists idx_material_usage_report_items_report
  on public.material_usage_report_items (usage_report_id);

create index if not exists idx_project_status_history_project
  on public.project_status_history (project_id);

create index if not exists idx_task_status_history_task
  on public.task_status_history (task_id);

create index if not exists idx_material_request_status_history_request
  on public.material_request_status_history (request_id);

-- 3. Reescritura de public.material_request_item_balances sin 11 subconsultas correlacionadas por fila
create or replace view public.material_request_item_balances with (security_invoker = true) as
with delivery_agg as (
  select
    di.request_item_id,
    coalesce(sum(di.quantity) filter (where d.confirmed_at is not null), 0) as quantity_confirmed
  from public.material_delivery_items di
  join public.material_deliveries d on d.id = di.delivery_id
  group by di.request_item_id
),
return_agg as (
  select
    ri.request_item_id,
    coalesce(sum(ri.quantity) filter (where ret.status in ('verified', 'registered')), 0) as quantity_returned,
    coalesce(sum(coalesce(nullif(ri.qty_received_good, 0), case when ri.condition = 'good' then ri.quantity else 0 end)) filter (where ret.status = 'verified'), 0) as quantity_returned_good,
    coalesce(sum(coalesce(nullif(ri.qty_received_damaged, 0), case when ri.condition in ('damaged', 'in_repair') then ri.quantity else 0 end)) filter (where ret.status = 'verified'), 0) as quantity_returned_damaged,
    coalesce(sum(coalesce(nullif(ri.qty_received_good + ri.qty_received_damaged + ri.qty_missing, 0), ri.quantity)) filter (where ret.status = 'verified'), 0) as quantity_returned_total_verified
  from public.material_return_items ri
  join public.material_returns ret on ret.id = ri.return_id
  group by ri.request_item_id
),
usage_agg as (
  select
    ui.request_item_id,
    u.request_id,
    coalesce(sum(ui.quantity_used), 0) as quantity_used,
    coalesce(sum(ui.quantity_remaining), 0) as quantity_remaining,
    coalesce(sum(ui.quantity_used) filter (where u.status = 'verified'), 0) as quantity_used_verified
  from public.material_usage_report_items ui
  join public.material_usage_reports u on u.id = ui.usage_report_id
  group by ui.request_item_id, u.request_id
)
select
  i.id as request_item_id,
  i.request_id,
  r.project_id,
  i.material_id,
  m.sku,
  m.name as material_name,
  m.unit_of_measure,
  m.material_kind,
  m.requires_return,
  m.requires_usage_report,
  i.quantity_requested,
  coalesce(i.quantity_approved, 0) as quantity_approved,
  i.quantity_reserved,
  i.quantity_delivered,
  coalesce(da.quantity_confirmed, 0) as quantity_confirmed,
  coalesce(ra.quantity_returned, 0) as quantity_returned,
  coalesce(ra.quantity_returned_good, 0) as quantity_returned_good,
  coalesce(ua.quantity_used, 0) as quantity_used,
  coalesce(ua.quantity_remaining, 0) as quantity_remaining,
  case
    when m.material_kind = 'returnable' then greatest(i.quantity_delivered - coalesce(ra.quantity_returned, 0), 0)
    else 0
  end as quantity_pending_return,
  greatest(i.quantity_delivered - coalesce(da.quantity_confirmed, 0), 0) as quantity_pending_confirmation,
  coalesce(ra.quantity_returned_damaged, 0) as quantity_returned_damaged,
  coalesce(ua.quantity_used_verified, 0) as quantity_used_verified,
  greatest(
    i.quantity_delivered - (coalesce(ua.quantity_used_verified, 0) + coalesce(ra.quantity_returned_total_verified, 0)),
    0
  ) as quantity_unjustified
from public.material_request_items i
join public.material_requests r on r.id = i.request_id
join public.materials m on m.id = i.material_id
left join delivery_agg da on da.request_item_id = i.id
left join return_agg ra on ra.request_item_id = i.id
left join usage_agg ua on ua.request_item_id = i.id and ua.request_id = i.request_id;

grant select on public.material_request_item_balances to authenticated;

-- 4. Optimización de políticas RLS usando (select auth.uid()) para InitPlan
drop policy if exists personal_profile_select_self on public.personal_profile_details;
create policy personal_profile_select_self on public.personal_profile_details
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists platform_admin_self on public.platform_administrators;
create policy platform_admin_self on public.platform_administrators
  for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists restricted_documents_read on storage.objects;
create policy restricted_documents_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'restricted-documents'
    and (
      exists (select 1 from public.document_versions v where v.storage_path = name and private.document_read(v.document_id))
      or ((storage.foldername(storage.objects.name))[4] = (select auth.uid())::text and not exists (select 1 from public.document_versions v where v.storage_path = name))
    )
  );

drop policy if exists restricted_documents_insert on storage.objects;
create policy restricted_documents_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'restricted-documents'
    and (storage.foldername(storage.objects.name))[4] = (select auth.uid())::text
    and exists (
      select 1 from public.projects p
      where p.id::text = (storage.foldername(storage.objects.name))[2]
        and p.organization_id::text = (storage.foldername(storage.objects.name))[1]
        and p.deleted_at is null
        and private.can_access_project(p.id)
        and (
          (not exists (select 1 from public.document_library d where d.id::text = (storage.foldername(storage.objects.name))[3]) and private.has_permission(p.organization_id, 'document.manage', p.id))
          or exists (select 1 from public.document_library d where d.id::text = (storage.foldername(storage.objects.name))[3] and d.project_id = p.id and private.document_upload(d.id))
        )
    )
  );

drop policy if exists restricted_documents_cleanup on storage.objects;
create policy restricted_documents_cleanup on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'restricted-documents'
    and (storage.foldername(storage.objects.name))[4] = (select auth.uid())::text
    and not exists (select 1 from public.document_versions v where v.storage_path = name)
  );

drop policy if exists projects_creator_select on public.projects;
create policy projects_creator_select on public.projects
  for select to authenticated
  using (created_by = (select auth.uid()) and private.has_permission(organization_id, 'project.create', null, area_id));

drop policy if exists audit_events_select on public.audit_events;
create policy audit_events_select on public.audit_events
  for select
  using (
    organization_id in (
      select m.organization_id from public.organization_members m
      where m.user_id = (select auth.uid()) and m.status = 'active'
    )
    and (
      actor_id = (select auth.uid())
      or private.has_permission(organization_id, 'audit.view', null, null, (select auth.uid()))
      or private.is_platform_admin((select auth.uid()))
    )
  );

drop policy if exists audit_events_insert on public.audit_events;
create policy audit_events_insert on public.audit_events
  for insert
  with check (
    organization_id in (
      select m.organization_id from public.organization_members m
      where m.user_id = (select auth.uid()) and m.status = 'active'
    )
  );

drop policy if exists alert_acknowledgements_all on public.alert_acknowledgements;
create policy alert_acknowledgements_all on public.alert_acknowledgements
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists material_purchases_select on public.material_purchases;
create policy material_purchases_select on public.material_purchases
  for select to authenticated
  using (
    private.is_platform_admin()
    or exists (
      select 1 from public.organization_members m
      where m.organization_id = material_purchases.organization_id
        and m.user_id = (select auth.uid())
        and m.status = 'active'
    )
  );

drop policy if exists material_purchase_items_select on public.material_purchase_items;
create policy material_purchase_items_select on public.material_purchase_items
  for select to authenticated
  using (
    exists (
      select 1 from public.material_purchases p
      where p.id = material_purchase_items.purchase_id
        and (
          private.is_platform_admin()
          or exists (
            select 1 from public.organization_members m
            where m.organization_id = p.organization_id
              and m.user_id = (select auth.uid())
              and m.status = 'active'
          )
        )
    )
  );

drop policy if exists "return_voucher_counters_select" on public.return_voucher_counters;
create policy "return_voucher_counters_select" on public.return_voucher_counters
  for select to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = (select auth.uid()) and status = 'active'
    )
  );

drop policy if exists "adjustment_counters_select" on public.inventory_adjustment_counters;
create policy "adjustment_counters_select" on public.inventory_adjustment_counters
  for select to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = (select auth.uid()) and status = 'active'
    )
  );

drop policy if exists "adjustments_org_access" on public.inventory_adjustments;
create policy "adjustments_org_access" on public.inventory_adjustments
  for all to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = (select auth.uid()) and status = 'active'
    )
  )
  with check (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = (select auth.uid()) and status = 'active'
    )
  );

drop policy if exists "adjustment_items_org_access" on public.inventory_adjustment_items;
create policy "adjustment_items_org_access" on public.inventory_adjustment_items
  for all to authenticated
  using (
    adjustment_id in (
      select id from public.inventory_adjustments
      where organization_id in (
        select organization_id from public.organization_members
        where user_id = (select auth.uid()) and status = 'active'
      )
    )
  )
  with check (
    adjustment_id in (
      select id from public.inventory_adjustments
      where organization_id in (
        select organization_id from public.organization_members
        where user_id = (select auth.uid()) and status = 'active'
      )
    )
  );

drop policy if exists "transfer_counters_select" on public.transfer_counters;
create policy "transfer_counters_select" on public.transfer_counters
  for select to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = (select auth.uid()) and status = 'active'
    )
  );

drop policy if exists "transfers_org_access" on public.warehouse_transfers;
create policy "transfers_org_access" on public.warehouse_transfers
  for all to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = (select auth.uid()) and status = 'active'
    )
  )
  with check (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = (select auth.uid()) and status = 'active'
    )
  );

drop policy if exists "transfer_items_org_access" on public.warehouse_transfer_items;
create policy "transfer_items_org_access" on public.warehouse_transfer_items
  for all to authenticated
  using (
    transfer_id in (
      select id from public.warehouse_transfers
      where organization_id in (
        select organization_id from public.organization_members
        where user_id = (select auth.uid()) and status = 'active'
      )
    )
  )
  with check (
    transfer_id in (
      select id from public.warehouse_transfers
      where organization_id in (
        select organization_id from public.organization_members
        where user_id = (select auth.uid()) and status = 'active'
      )
    )
  );

drop policy if exists "budget_history_select" on public.project_budget_history;
create policy "budget_history_select" on public.project_budget_history
  for select to authenticated
  using (
    organization_id in (
      select organization_id from public.organization_members
      where user_id = (select auth.uid()) and status = 'active'
    )
  );
