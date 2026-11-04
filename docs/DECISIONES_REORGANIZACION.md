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


---

## Fase 1 — Navegación, Roles Predefinidos y "Mis Pendientes"

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Control de Módulo Opcional de Materiales**:
   - Se añadió la columna `organizations.materials_enabled boolean not null default true`.
   - Se creó la función RPC con control de permisos `public.nexo_toggle_materials(p_organization_id uuid, p_enabled boolean)`.
   - Se integró el toggle administrativo en `src/features/administration/components/organization-management.tsx`.
   - Cuando está desactivado, el grupo MATERIALES queda completamente oculto de la navegación lateral y las consultas de pendientes no incluyen materiales.
2. **Nuevos Permisos y 5 Plantillas Estándar de Rol**:
   - Se agregaron permisos granulares en `public.permissions`:
     * `task.review`: Revisión técnica de entregas de tareas con criterios y evidencia.
     * `material.purchase`: Registro de órdenes y facturas de compras.
     * `material.purchase_approve`: Aprobación previa de compras.
     * `material.return_verify`: Verificación técnica de devoluciones en almacén.
     * `material.adjust`: Registro de ajustes físicos o mermas de inventario.
     * `material.adjust_approve`: Aprobación formal de diferencias de stock.
     * `budget.request`: Solicitud de ampliación presupuestal.
   - Se crearon las 5 plantillas de rol organizacionales con mapeo idempotente:
     * `admin`: Administrador de Organización.
     * `project_manager`: Jefe de Proyecto.
     * `supervisor`: Supervisor Técnico.
     * `member`: Colaborador / Operativo.
     * `warehouse_manager`: Responsable de Almacén.
     * Adicionalmente, el rol `auditor` para consulta de solo lectura.
   - Se actualizó `private.bootstrap_organization` para provisionar estas 5 plantillas automáticamente en toda nueva organización creada.
3. **RPC `public.get_my_pending_actions` con Separación Estricta de Funciones (SoD)**:
   - Devuelve únicamente las acciones que esperan una decisión del usuario autenticado:
     * `review`: Entregas de tareas pendientes de revisión técnica (donde el usuario no es el autor de la entrega).
     * `approve`: Solicitudes de material pendientes (donde el usuario no es el solicitante) y ampliaciones de presupuesto pendientes.
     * `action`: Tareas asignadas vencidas o próximas a vencer (≤ 3 días) y entregas de materiales pendientes de confirmación de recepción.
     * `correction`: Tareas devueltas para corrección y solicitudes devueltas para subsanar.
   - Ordenadas por severidad (`critical` -> `high` -> `medium`) y antigüedad de espera.
4. **Nueva Navegación Lateral Reorganizada (`src/components/layout/app-shell.tsx`)**:
   - Reorganizada en 4 grupos claros:
     * **MI TRABAJO**: Inicio (`/`), Mis pendientes con contador `[N]` (`/pendientes`), Mis tareas (`/tareas?vista=mias`).
     * **PROYECTOS**: Proyectos (`/proyectos`), Cronograma (`/cronograma`), Alertas (`/alertas`), Reportes (`/reportes`).
     * **MATERIALES** (condicionado a `materials_enabled` y permisos): Inventario y kardex (`/materiales`), Compras (`/materiales/compras`), Solicitudes y salidas (`/solicitudes`), Devoluciones (`/materiales/devoluciones`), Ajustes y traslados (`/materiales/ajustes`).
     * **APOYO**: Documentos (`/documentos`), Diagramas (`/diagramas`), Administración (`/administracion`), Sistema (`/sistema` solo superadmin).
   - Redirección automática de `/aprobaciones` hacia `/pendientes`.
5. **Nueva Vista Integral de Mis Pendientes (`/pendientes`)**:
   - Componente `PendingActionsView` con filtros por estado, búsqueda en vivo, indicador de severidad y enlace directo "Atender" hacia cada recurso.
6. **Pruebas Automatizadas**:
   - `tests/roles-templates.test.ts`: Verifica creación de las 5 plantillas, permisos asignados y funcionamiento de `nexo_toggle_materials`.
   - `tests/pending-actions.test.ts`: Verifica SoD (el solicitante no se aprueba a sí mismo, el ejecutor no se revisa a sí mismo, el jefe ve las aprobaciones y el supervisor ve las revisiones) y que al desactivar `materials_enabled` las solicitudes desaparecen de los pendientes.
   - Ejecución completa de las 31 suites de tests pasando al 100%.

### Decisiones y adaptaciones sobre el plan:
- **Nombres de columnas reales en la base de datos**:
  * En `task_submissions` la columna de estado es `status` (`pending`, `approved`, `needs_changes`), y el autor es `submitted_by uuid`.
  * En `material_requests` la fecha requerida es `needed_at` (no `needed_by`), y el solicitante es `requested_by_member_id`.
  * En `project_budget_requests` el solicitante es `requested_by uuid` (referencia a `profiles(id)`).
  * La biblioteca de documentos versionados utiliza la tabla `document_library` creada en la migración 17.
- **Rutas placeholder sin 404**: Se implementaron páginas provisionales para `/cronograma`, `/alertas`, `/materiales/compras`, `/materiales/devoluciones` y `/materiales/ajustes` para garantizar una navegación fluida e impedir errores 404 mientras se abordan sus respectivas fases programadas.
