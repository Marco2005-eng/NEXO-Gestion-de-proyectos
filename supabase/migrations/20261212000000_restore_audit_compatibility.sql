-- Operaciones desplegadas antiguas todavía llaman a la firma de nueve argumentos.
-- Mantener la firma canónica y obtener siempre el actor de auth.uid(), nunca del argumento.
begin;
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
security invoker
set search_path = ''
as $$
begin
  return public.log_audit_event(
    p_organization_id, p_entity_type, p_entity_id, p_action,
    p_from_status, p_to_status, p_reason, p_metadata
  );
end;
$$;
revoke all on function public.log_audit_event(uuid, uuid, text, uuid, text, text, text, text, jsonb) from public, anon;
grant execute on function public.log_audit_event(uuid, uuid, text, uuid, text, text, text, text, jsonb) to authenticated, service_role;
commit;
