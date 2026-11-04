# Nexo — Bitácora de Decisiones de Reorganización

Este documento registra las decisiones de diseño tomadas durante la ejecución del plan de reorganización, adaptaciones sobre el código real existente, diferencias justificadas y estado de cada fase.

---

## Fase 0 — Reconocimiento y Base Común

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Reconocimiento completo del código y base de datos**:
   - Se inventariaron las 58 tablas y vistas del sistema, 23 funciones RPC públicas y 25 funciones privadas, 30 permisos base y 14 rutas de aplicación.
   - Se generó el documento formal `docs/INVENTARIO_ACTUAL.md` como línea base técnica.
2. **Tabla de Auditoría Append-Only (`audit_events`)**:
   - Se crearon las migraciones `supabase/23_auditoria_eventos.sql` y `supabase/migrations/20261104000000_audit_events.sql`.
   - Campos: `id`, `organization_id`, `actor_id`, `entity_type`, `entity_id`, `action`, `from_status`, `to_status`, `reason`, `metadata`, `created_at`.
   - Se implementó un trigger a nivel de sentencia (`FOR EACH STATEMENT`) que bloquea tajantemente cualquier operación `UPDATE` o `DELETE`, garantizando inmutabilidad.
   - Se activó RLS con políticas de aislamiento: los usuarios ven solo sus propios eventos o todos los de su organización si tienen el permiso `audit.view` o rol de plataforma.
3. **Helper Transaccional `log_audit_event(...)`**:
   - Procedimiento PL/pgSQL `public.log_audit_event` con `SECURITY DEFINER`.
   - Aplica la regla general de rechazo: acciones como `reject`, `request_correction`, `cancel` o `anular` exigen obligatoriamente un `reason` con un mínimo de 10 caracteres.
4. **Procedimiento RPC `nexo_entity_audit_events`**:
   - Permite consultar el historial cronológico de auditoría por entidad (`entity_type`, `entity_id`) vinculando nombres legibles de usuarios desde `profiles`.
5. **Pruebas Automatizadas**:
   - Se implementó la suite `tests/audit-events.test.ts` con `@electric-sql/pglite`, validando inserción, bloqueo de UPDATE/DELETE, regla de 10 caracteres en rechazo, RLS entre organizaciones y visibilidad por roles.

### Decisiones y adaptaciones sobre el plan:
- **`audit_logs` preexistente vs. `audit_events`**: En `01_instalar_nexo.sql` existía una tabla `audit_logs` basada en triggers genéricos de cambio de columna. Se conservó intacta para no alterar nada previo, y se implementó `audit_events` orientada específicamente a eventos de negocio y transiciones de estado, tal como lo requiere la especificación del plan.
- **Trigger `FOR EACH STATEMENT`**: Se optó por un trigger a nivel de sentencia para `prevent_audit_event_mutation()` en lugar de únicamente `FOR EACH ROW`, asegurando que cualquier sentencia SQL de modificación sobre `audit_events` sea rechazada de forma inmediata por el motor de base de datos antes de evaluar planes de ejecución.

### Pendiente para fases siguientes:
- En las Fases 1 a 8, conectar las llamadas a `log_audit_event(...)` en las RPCs de transición (`nexo_material_flow`, `nexo_task_command`, compras, presupuestos, etc.).
