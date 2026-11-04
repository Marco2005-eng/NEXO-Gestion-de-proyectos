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


---

## Fase 2 — Tareas, Avance Ponderado y Cronograma

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Campos estándar en `tasks` (`supabase/25_tareas_avance_y_cronograma.sql`)**:
   - `weight numeric(10,2) not null default 1 check (weight > 0)`: factor de ponderación del avance.
   - `responsible_id uuid references public.organization_members(id)`: responsable principal único, sincronizado con `task_assignees`.
   - `start_date date` y `due_date date`: fechas de calendario con trigger bidireccional `private.sync_task_fields()` hacia `planned_start_at` y `due_at`.
   - `requires_evidence boolean not null default true`: exigencia de archivos de sustento.
2. **Cumplimiento estricto de Regla P2 y Restricciones Kanban**:
   - Trigger `guard_task_review`: impide tajantemente pasar a `in_progress` si la tarea carece de responsable o de fechas de inicio y fin (`due_date >= start_date`).
   - Bloqueo a `completed`: rechazo en base de datos si se intenta pasar sin una entrega aprobada al 100% por el supervisor.
   - Inmutabilidad del progreso: `task.progress` solo puede ser modificado dentro de la RPC de aprobación tras verificar evidencias; cualquier `UPDATE` directo es rechazado.
   - SoD: el supervisor no puede aprobar ni revisar su propia entrega de tarea.
3. **Cálculo Único de Avance Ponderado en PostgreSQL**:
   - Función `public.project_weighted_progress(p_project_id uuid)` y vista `public.project_progress_summary`.
   - Aplica: `project_progress = Σ(weight × progress) / Σ(weight)` sobre tareas no canceladas (`status_code <> 'cancelled'`).
   - Si se cancela una tarea, queda excluida del denominador para no castigar el porcentaje del proyecto.
4. **Vista de Cronograma Gantt (`/cronograma`)**:
   - Componente `GanttChart` implementado con CSS puro y sin dependencias externas pesadas.
   - Visualización de barras proporcionales en escala temporal con relleno de avance.
   - Indicador vertical de fecha actual ("Hoy").
   - Codificación visual de riesgos: verde (completada), rojo (vencida), ámbar (por vencer en ≤ 3 días), azul (en progreso normal).
   - Agrupación por Proyecto o por Responsable, filtros por estado y buscador en vivo.
   - Alternancia integrada con el calendario mensual (`TaskCalendar`).
5. **Vista "Mis Tareas" (`/tareas?vista=mias`)**:
   - Parámetro de consulta `vista=mias` predetermina el alcance a las tareas del colaborador activo.
6. **Pruebas Automatizadas**:
   - Nueva suite `tests/task-progress.test.ts` con 6 aserciones críticas: regla P2, bloqueo a completed, bloqueo de update directo de progreso, cálculo ponderado exacto, exclusión de canceladas y SoD de revisión.


---

## Fase 3 — Alertas Tempranas y Umbrales

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Tabla de silenciados por usuario (`supabase/26_alertas_sistema.sql`)**:
   - `public.alert_acknowledgements`: guarda `(user_id, alert_key, snoozed_until, reason, acknowledged_at)`.
   - Permite a cada usuario silenciar alertas temporalmente (por defecto 24 horas) sin afectar a los demás usuarios del proyecto u organización.
   - Seguridad con RLS habilitado (los usuarios solo pueden ver y gestionar sus propios silenciados).
2. **RPC `public.nexo_snooze_alert(p_alert_key text, p_hours integer default 24)`**:
   - Inserta o actualiza el registro de silenciado para el usuario activo usando `on conflict (user_id, alert_key) do update`.
   - Registra auditoría con `log_audit_event`.
3. **RPC `public.get_system_alerts(p_organization_id uuid default null, ...)`**:
   - Evalúa de manera unificada y en tiempo real las 8 alertas críticas del sistema:
     * `task_due_soon`: Tareas no finalizadas que vencen en los próximos 3 días (warning).
     * `task_overdue`: Tareas no finalizadas con fecha límite superada (critical).
     * `task_in_review_stale`: Entregas en revisión con más de 48 horas sin dictamen (warning).
     * `budget_threshold`: Proyectos cuyo gasto comprometido/ejecutado supera el 85% del presupuesto (critical si >= 100%, warning si >= 85%).
     * `stock_low`: Materiales con stock disponible por debajo del stock mínimo (warning).
     * `reservation_stale`: Reservas de material aprobadas con más de 7 días sin retiro de almacén (warning).
     * `returnable_overdue`: Materiales retornables/herramientas prestadas con fecha de retorno vencida (critical).
     * `purchase_pending`: Compras de material pendientes de recepción o comprobante (warning).
   - Respeta estrictamente:
     * `materials_enabled`: si la organización tiene desactivado el módulo de materiales, ninguna alerta de stock, reserva, compra o herramienta es emitida.
     * Roles y permisos: alertas de materiales solo visibles a administradores, jefes o usuarios con permisos de materiales.
     * Exclusión de alertas silenciadas (`snoozed_until > now()`).
4. **Constantes de umbrales (`src/features/alerts/domain/thresholds.ts`)**:
   - `ALERT_THRESHOLDS`: centraliza `DAYS_TASK_DUE_SOON: 3`, `HOURS_IN_REVIEW_STALE: 48`, `BUDGET_WARNING_PERCENT: 85`, `BUDGET_CRITICAL_PERCENT: 100`, `DAYS_RESERVATION_STALE: 7`, `DEFAULT_SNOOZE_HOURS: 24`.
5. **Carga en workspace e indicador en AppShell**:
   - `loadWorkspace()` consulta en paralelo `get_system_alerts` y alimenta `systemAlerts`.
   - El layout inyecta `alertCount` al `AppShell`, mostrando un contador badge en la sección de navegación lateral.
6. **Vista del Centro de Alertas (`src/features/alerts/components/alerts-view.tsx`) y ruta `/alertas`**:
   - Resumen con contadores de alertas Críticas y Advertencias.
   - Filtros por proyecto y buscador en tiempo real.
   - Cada tarjeta muestra severidad, tipo de alerta, proyecto, mensaje descriptivo, botón de enlace "Atender" y acción de "Silenciar 24 h".
7. **Pruebas Automatizadas**:
   - `tests/alerts.test.ts`: verifica tareas vencidas y por vencer, umbrales de presupuesto al 85%, aislamiento de silenciados entre usuarios y desactivación de alertas de materiales cuando `materials_enabled = false`.


---

## Fase 4 — Compras con Comprobante (Entradas de Materiales)

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Modelo de datos formal (`supabase/27_compras_con_comprobante.sql` y `supabase/migrations/20261104040000_material_purchases.sql`)**:
   - `public.material_purchases`:
     * Cabecera con validaciones tributarias: `voucher_type` (`factura`, `boleta`, `guia_remision`, `recibo`, `otro`), `voucher_series`, `voucher_number`, `issue_date` (no futura), `supplier_name`, `supplier_tax_id` (RUC 11 dígitos con regex `^[0-9]{11}$`).
     * `subtotal`, `tax_amount`, `total` con regla de integridad `total = round(subtotal + tax_amount, 2)`.
     * `status`: ciclo completo (`draft`, `pending_verification`, `approved`, `correction_requested`, `rejected`, `blocked_budget`, `cancelled`).
     * Comprobante digital: `voucher_file_path`, `voucher_file_sha256`.
     * Auditoría y trazabilidad: `created_by`, `submitted_at`, `verified_by`, `verified_at`, `cancelled_by`, `cancelled_at`, `rejection_reason`, `cancellation_reason`.
     * `legacy_without_voucher`: flag para compras históricas migradas sin comprobante.
   - `public.material_purchase_items`:
     * Detalle con `purchase_id`, `material_id`, `quantity > 0`, `unit_cost > 0` y `line_total generated always as (round(quantity * unit_cost, 2)) stored`.
   - **Índices anti-duplicados estrictos**:
     * `uq_purchase_voucher`: unicidad sobre `(organization_id, supplier_tax_id, voucher_type, voucher_series, voucher_number)` para compras activas.
     * `uq_purchase_file_hash`: unicidad sobre `(organization_id, voucher_file_sha256)` para impedir la reutilización del mismo archivo en múltiples compras activas.
     * `uq_purchase_client_token`: anti doble clic e idempotencia en creación.
   - **Bucket de almacenamiento privado `material-vouchers`**:
     * Configurado con límite de 20 MB y políticas RLS para acceso autenticado de la organización.
2. **Movimiento `purchase_reversal` y contabilidad de costos**:
   - Inserción en `public.stock_movement_types`: `('purchase_reversal', 'Anulación de compra', -1, 0, true)`.
   - Ajuste de constraint en `project_material_costs`: `check (quantity <> 0)` para permitir reversión simétrica con signo negativo.
3. **Flujo de Negocio y RPCs PL/pgSQL transaccionales**:
   - `public.nexo_save_purchase(p_payload jsonb)`: guarda en borrador o envía a verificación; si se envía, valida la presencia de comprobante y evalúa disponibilidad presupuestal (pasando a `blocked_budget` si excede el saldo).
   - `public.nexo_submit_purchase(p_purchase_id uuid)`: envío posterior a verificación con validación de archivo y presupuesto.
   - `public.nexo_verify_purchase(p_purchase_id uuid, p_decision text, p_reason text)`:
     * **Separación estricta de funciones (SoD)**: rechaza tajantemente que el registrante apruebe o verifique su propia compra.
     * Requerimiento de motivo de al menos 10 caracteres para `request_correction` y `reject`.
     * Al aprobar: en una sola transacción atómica, actualiza precio unitario en almacén, crea movimientos de stock tipo `purchase` (aumentando `on_hand`) e invoca automáticamente la imputación presupuestal vía trigger `nexo_material_investment`.
   - `public.nexo_cancel_purchase(p_purchase_id uuid, p_reason text)`:
     * Bloquea la anulación si el stock actual quedaría en negativo (`on_hand < quantity`).
     * Emite contra-movimientos `purchase_reversal` reduciendo `on_hand`.
     * Registra reversión compensatoria en `project_material_costs`.
     * Exige motivo de al menos 10 caracteres y registra evento en `audit_events`.
4. **Integración con Mis Pendientes (`get_my_pending_actions`)**:
   - Verificadores autorizados ven compras en `pending_verification` o `blocked_budget` (siempre que no sean los autores).
   - El creador ve compras con `correction_requested` para subsanar y reenviar.
5. **Carga en Workspace y UI Completa (`src/features/purchases/components/purchases-view.tsx`)**:
   - Ruta activa `/materiales/compras`.
   - Filtros por estado, proyecto y búsqueda de comprobante/RUC.
   - Modal completo de registro con subida de archivo PDF/JPG/PNG y hash SHA-256 en cliente/servidor.
   - Botón de descarga/visualización de comprobante mediante URLs firmadas temporales.
   - Controles de aprobación, observación, rechazo y anulación integrados.
6. **Pruebas Automatizadas**:
   - Suite `tests/purchase-voucher.test.ts` con 10 pruebas exhaustivas cubriendo RUC inválido, rechazo sin comprobante, unicidad por serie/número y por hash de archivo, rechazo por SoD (auto-aprobación), observaciones con motivo >= 10 caracteres, visibilidad en pendientes, actualización exacta de kardex e inventario, bloqueo por presupuesto insuficiente (`blocked_budget`), anulación con contra-movimiento y auditoría inmutable.
   - 34 pruebas pasando al 100%.


---

## Fase 5 — Solicitudes y Vales de Salida de Materiales

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Modelo de datos formal y numeración correlativa (`supabase/28_solicitudes_y_vales_salida.sql` y `supabase/migrations/20261104050000_material_requests_vouchers.sql`)**:
   - Tabla contadora de vales de salida: `public.delivery_voucher_counters (organization_id, year, last_number)` con RLS.
   - Generador atómico de correlativos: `private.nexo_next_delivery_voucher_number(p_org_id)` que produce números únicos continuos con formato `VS-YYYY-NNNNNN`.
   - Campos agregados a `material_deliveries`:
     * `voucher_number text unique`: número de vale oficial correlativo.
     * `code_expires_at timestamptz default now() + interval '72 hours'`: ventana de caducidad de 72 horas.
     * `code_attempts integer default 0 check (between 0 and 5)`: contador de intentos fallidos.
   - Campo agregado a `material_delivery_items`:
     * `returnable_due_date date`: fecha límite de devolución obligatoria para materiales retornables/herramientas.
   - Campo agregado a `material_requests`:
     * `is_general_usage boolean not null default false`: permite asociar solicitudes a uso general de proyecto cuando no están atadas a una tarea específica, exigiendo justificación escrita >= 10 caracteres.
   - Nuevos estados en el ciclo de vida: `correction_requested`, `received`, `in_use`, con sus transiciones registradas en `material_request_status_transitions`.
   - **Seguridad y ocultamiento del hash**:
     * Se revocó el permiso `SELECT (confirmation_code_hash)` del rol `authenticated` sobre `material_deliveries`, otorgando acceso únicamente a las columnas seguras.
2. **Flujo de Negocio y RPCs PL/pgSQL transaccionales**:
   - `public.nexo_material_command`:
     * **Separación de funciones (SoD)**: rechaza que el solicitante apruebe su propia solicitud.
     * Aprobación con ajuste a la baja: el aprobador puede reducir cantidades (`approved <= requested`).
     * Reserva con bloqueo `FOR UPDATE`: verifica disponibilidad física real (`on_hand - reserved >= quantity`).
     * Rechazo y corrección exigen obligatoriamente comentario de al menos 10 caracteres.
     * Trazabilidad completa con `log_audit_event`.
   - `public.nexo_material_flow`:
     * `deliver`: emite vale correlativo `VS-YYYY-NNNNNN`, genera código de 6 dígitos con hash SHA-256 en base de datos, exige `returnable_due_date >= current_date` para retornables, crea movimientos de stock `delivery` (descontando físico y reserva), y registra auditoría.
     * `record_attempt`: registra atómicamente intentos fallidos sin revertir el contador por excepción de transacción.
     * `receive`: valida límite de 5 intentos y expiración (72 h); si el código coincide con el hash SHA-256, pasa el estado a `received` y actualiza la entrega a confirmada.
     * `regenerate_code`: permite al responsable de almacén o administrador regenerar el código de 6 dígitos, reseteando intentos a 0 y extendiendo la validez por 72 horas adicionales con registro en auditoría.
     * `cancel`: libera reservas activas mediante movimientos `reservation_release` y exige motivo >= 10 caracteres.
     * `release_reservation`: permite liberar reservas estancadas devolviendo la solicitud al estado `approved` para reasignación de stock.
3. **Carga en Workspace e Interfaz de Usuario**:
   - `src/features/workspace/infrastructure/load-workspace.ts`: consulta `voucher_number`, `code_expires_at` y `code_attempts`.
   - `src/features/workspace/application/actions.ts`: manejadores para `request.regenerate_code` y `request.release_reservation`.
   - `src/features/materials/components/delivery-voucher-modal.tsx`: modal de vale de salida con diseño de impresión (CSS `@media print`), correlativo, metadatos de obra/tarea, listado de ítems con fecha límite de retorno y firmas de entrega y recepción.
   - `src/features/materials/components/request-flow.tsx`:
     * Entrada de fecha límite para retornables.
     * Visualización de vale tras entrega.
     * Notificación de intentos fallidos, bloqueo tras 5 intentos y botón de regeneración de código.
   - `src/features/workspace/components/workspace.tsx`: botón "Ver vale" en la cronología de entregas registradas.
4. **Pruebas Automatizadas**:
   - Suite `tests/material-requests-phase5.test.ts` con PGlite cubriendo todas las reglas de negocio: SoD, reducción de cantidad, verificación de stock disponible en reserva, correlativo `VS-YYYY-NNNNNN`, hash SHA-256 no expuesto, exigencia de fecha límite en retornables, bloqueo por 5 intentos fallidos, caducidad a las 72 horas, regeneración de código por almacén, liberación de reservas y registro inmutable en auditoría.
   - 35 pruebas globales pasando al 100%.


---

## Fase 6 — Devoluciones, Consumo, Conciliación y Cierre

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Modelo de datos formal y correlativos de devolución (`supabase/29_devoluciones_consumo_conciliacion.sql` y `supabase/migrations/20261104060000_returns_usage_reconciliation.sql`)**:
   - Tabla contadora de vales de devolución: `public.return_voucher_counters (organization_id, year, last_number)` con RLS.
   - Generador atómico de correlativos: `private.nexo_next_return_voucher_number(p_org_id)` que produce números continuos con formato `VD-YYYY-NNNNNN`.
   - Campos agregados a `material_returns`:
     * `voucher_number text unique`: número oficial de vale correlativo de devolución.
     * `status text not null default 'registered' check (status in ('registered', 'verified', 'rejected'))`.
     * `verified_by_member_id uuid references public.organization_members(id)`.
     * `verified_at timestamptz`.
     * `rejection_reason text`.
   - Campos agregados a `material_return_items`:
     * `qty_declared numeric(18,4) not null default 0 check (qty_declared >= 0)`: cantidad declarada por obra.
     * `qty_received_good numeric(18,4) not null default 0 check (qty_received_good >= 0)`: cantidad confirmada en buen estado.
     * `qty_received_damaged numeric(18,4) not null default 0 check (qty_received_damaged >= 0)`: cantidad recibida con daño.
     * `qty_missing numeric(18,4) not null default 0 check (qty_missing >= 0)`: faltante no entregado.
     * `condition_notes text`: observaciones del estado físico.
   - Campos agregados a `material_usage_reports`:
     * `status text not null default 'pending_verification' check (status in ('pending_verification', 'verified', 'rejected'))`.
     * `rejection_reason text`.
     * `verified_by_member_id uuid references public.organization_members(id)`.
     * `verified_at timestamptz`.
   - Vista actualizada `public.material_request_item_balances`:
     * Agrega columnas `quantity_returned_damaged`, `quantity_used_verified` y `quantity_unjustified` para control preciso de saldos.
2. **Flujo de Negocio y RPCs PL/pgSQL transaccionales**:
   - `public.nexo_material_flow`:
     * `return` / `return_register`: valida que la devolución no supere lo entregado menos lo ya devuelto; emite vale `VD-YYYY-NNNNNN`; estado inicial `registered`; **no mueve existencias** en inventario hasta la verificación física.
     * `return_verify`:
       - **Separación estricta de funciones (SoD)**: el verificador de almacén no puede ser quien registró la devolución.
       - Verificación positiva: desglosa buen estado, dañado y faltante. Solo el buen estado genera movimiento `stock_movements` tipo `return` sumando a `on_hand`. El material dañado queda registrado fuera de existencias disponibles.
       - Rechazo: exige motivo escrito de al menos 10 caracteres y no mueve stock.
     * `usage` / `usage_report`: valida que `consumo + ya_reportado <= entregado - devuelto`; registra informe con estado `pending_verification`.
     * `usage_verify`:
       - **SoD**: el supervisor o verificador no puede ser quien reportó el consumo.
       - Aprobación: pasa a `verified` y se computa formalmente para la conciliación.
       - Rechazo: exige motivo escrito de al menos 10 caracteres.
     * `close`:
       - Aplica la **Regla de oro de la conciliación**: `entregado = consumido_verificado + devuelto_buen_estado + devuelto_dañado + perdido_aprobado`.
       - Si la diferencia es 0: la solicitud se cierra directamente (`closed`).
       - Si existe diferencia no justificada: bloquea el cierre a usuarios operativos y jefes (`La solicitud tiene diferencias pendientes de justificar...`). Solo un Administrador de Organización puede forzar el cierre con una justificación de al menos 10 caracteres, registrando evento inmutable `close_with_discrepancy` en `audit_events`.
3. **Carga en Workspace e Interfaz de Usuario**:
   - `src/features/materials/components/return-voucher-modal.tsx`: modal imprimible de vale de devolución con correlativo `VD-YYYY-NNNNNN`, desglose de ítems (declarado, buen estado, dañado, faltante) y firmas de entrega y verificación en almacén.
   - `src/features/materials/components/returns-view.tsx` y ruta `/materiales/devoluciones`:
     * Pantalla integral de control de devoluciones.
     * Contadores resumen (Por verificar, Verificadas, Rechazadas).
     * Filtros por estado, proyecto y búsqueda de vales.
     * Modal de inspección física en almacén para ingreso selectivo a stock disponible.
     * Modal de rechazo con validación de motivo >= 10 caracteres.
   - `src/features/materials/components/request-flow.tsx`:
     * Modal de vale inmediato al registrar devolución.
     * Visualización de estado del reporte de consumo y acciones de verificación/rechazo para supervisores.
     * Tabla de conciliación previa al cierre indicando diferencias por ítem y campo de justificación administrativa si hay descuadres.
4. **Pruebas Automatizadas**:
   - Suite `tests/material-returns-phase6.test.ts` con PGlite validando: límite de consumo, SoD en consumo, motivo >= 10 caracteres en rechazo de consumo, límite de devolución, emisión de correlativo `VD-YYYY-NNNNNN`, inmovilidad de stock previo a verificación física, SoD en verificación de devolución, ingreso exclusivo de buen estado a existencias disponibles, exclusión de material dañado de `on_hand`, bloqueo de cierre con diferencias a no-administradores, exigencia de justificación >= 10 caracteres para cierre administrativo con descuadre y trazabilidad en `audit_events`.
   - 36 pruebas globales pasando al 100%.

---

## Fase 7 — Ajustes de Inventario y Traslados entre Almacenes

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Modelo de datos formal y numeración correlativa (`supabase/30_ajustes_y_traslados.sql` y `supabase/migrations/20261104070000_inventory_adjustments_transfers.sql`)**:
   - **Ajustes de inventario**:
     * Tabla correlativa: `public.inventory_adjustment_counters (organization_id, year, last_number)` con RLS.
     * Generador atómico de números: `private.nexo_next_adjustment_number(p_org_id)` que produce `AJ-YYYY-NNNNNN`.
     * `public.inventory_adjustments`: `adjustment_number`, `warehouse_id`, `reason` (`physical_count`, `damage`, `loss`, `expiry`, `error_correction`, `return_damage`), `notes`, `evidence_file_path`, `evidence_file_sha256`, `status` (`pending`, `approved`, `rejected`), `created_by_member_id`, `approved_by_member_id`, `approved_at`, `rejection_reason`.
     * `public.inventory_adjustment_items`: `material_id`, `qty_current`, `qty_delta` (+/- distinto de 0), `qty_resulting` (check >= 0), `unit_cost`, `notes`.
     * Bucket de almacenamiento seguro: `adjustment-evidence` con políticas RLS para carga y visualización de actas o evidencias fotográficas.
   - **Traslados entre almacenes**:
     * Tabla correlativa: `public.transfer_counters (organization_id, year, last_number)` con RLS.
     * Generador atómico de números: `private.nexo_next_transfer_number(p_org_id)` que produce `TR-YYYY-NNNNNN`.
     * `public.warehouse_transfers`: `transfer_number`, `source_warehouse_id`, `target_warehouse_id` (check `source <> target`), `status` (`requested`, `approved`, `rejected`, `in_transit`, `received`, `with_discrepancy`, `closed`), `requested_by_member_id`, `approved_by_member_id`, `dispatched_by_member_id`, `received_by_member_id`, `discrepancy_adjustment_id` (enlace al ajuste automático si hubo faltantes).
     * `public.warehouse_transfer_items`: `material_id`, `qty_requested`, `qty_dispatched`, `qty_received`, `qty_discrepancy`.
2. **Flujo de Negocio y RPCs PL/pgSQL transaccionales**:
   - `public.nexo_create_adjustment(p_payload jsonb)`:
     * **Regla de evidencia obligatoria**: para mermas (`damage`), pérdidas (`loss`) o vencimientos (`expiry`), la ruta del archivo de evidencia es estrictamente obligatoria.
     * **Integridad de existencias**: valida que el stock resultante nunca sea negativo (`current + delta >= 0`).
   - `public.nexo_decide_adjustment(p_adjustment_id, p_decision, p_reason)`:
     * **Separación de funciones (SoD)**: rechaza que el creador del ajuste lo apruebe o rechace.
     * Rechazo: exige motivo de al menos 10 caracteres y registra auditoría.
     * Aprobación: emite movimientos formales en `stock_movements` (`positive_adjustment` o `negative_adjustment`), actualizando de inmediato `material_stock.on_hand`.
   - `public.nexo_transfer_flow(p_command, p_payload)`:
     * `request`: emite guía correlativa `TR-YYYY-NNNNNN` en estado `requested`.
     * `decide`: aplica SoD (solicitante no puede aprobar); rechazo exige motivo >= 10 caracteres.
     * `dispatch`: descuenta del almacén de origen mediante `transfer_out` y pasa el traslado a `in_transit`. El stock en tránsito **no entra al almacén de destino todavía**.
     * `receive`: confirma la llegada física en el almacén de destino; suma lo recibido a destino con `transfer_in`.
       - Si no hay diferencias: marca el traslado como `closed`.
       - Si existe discrepancia: pasa a `with_discrepancy` y **crea automáticamente un ajuste de pérdida (`loss`)** pendiente de aprobación por el faltante.
3. **Carga en Workspace e Interfaz de Usuario**:
   - `src/features/workspace/infrastructure/load-workspace.ts`: consulta `inventory_adjustments`, `inventory_adjustment_items`, `warehouse_transfers` y `warehouse_transfer_items`.
   - `src/features/workspace/application/actions.ts`: manejadores para `adjustment.create`, `adjustment.decide` y `transfer.*`.
   - `src/features/materials/components/transfer-voucher-modal.tsx`: guía de traslado imprimible con diseño `@media print`, correlativo `TR-YYYY-NNNNNN`, desglose de materiales (solicitado, despachado, recibido, diferencia) y firmas formales.
   - `src/features/materials/components/adjustments-view.tsx` y `/materiales/ajustes`:
     * Pestañas "Ajustes de Inventario" y "Traslados entre Almacenes".
     * Modal interactivo para nuevo ajuste con carga de evidencia obligatoria en mermas/pérdidas, cálculo en vivo de stock resultante y validación contra negativos.
     * Modal interactivo para nuevo traslado con selección de origen/destino y control de existencias.
     * Modales de rechazo con justificación obligatoria (mínimo 10 caracteres).
     * Modal de recepción de traslado para registro de cantidades reales recibidas y aviso de generación automática de ajuste por discrepancia.
4. **Pruebas Automatizadas**:
   - Suite `tests/inventory-adjustments.test.ts` con PGlite validando los 10 casos críticos: evidencia obligatoria en mermas/pérdidas, bloqueo de stock negativo, SoD en ajustes, aprobación con movimientos `positive_adjustment` / `negative_adjustment`, rechazo con motivo >= 10 caracteres, emisión de `TR-YYYY-NNNNNN`, SoD en traslados, despacho con deducción en origen y stock en tránsito aislado, recepción conforme con cierre directo, y recepción con discrepancia con auto-ajuste de pérdida vinculado.
   - **37 pruebas globales pasando al 100%**.

---

## Fase 8 — Presupuesto y Ampliaciones

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Modelo de datos formal e historial append-only (`supabase/31_presupuesto_y_ampliaciones.sql` y `supabase/migrations/20261104080000_project_budget_enhancements.sql`)**:
   - `public.project_budget_history`:
     * Tabla inmutable append-only con `organization_id`, `project_id`, `previous_amount`, `new_amount`, `delta_amount`, `reason`, `budget_request_id`, `changed_by`, `created_at`.
     * Políticas RLS para consulta transparente por miembros activos de la organización.
   - Columnas agregadas a `public.project_budget_requests`:
     * `support_document_path text`: ruta al documento de respaldo obligatorio (cotización, informe técnico, sustento de mercado).
     * `support_document_sha256 text`: hash SHA-256 del documento de respaldo.
     * `purchase_id uuid references public.material_purchases(id)`: compra vinculada opcional si la ampliación nació de una compra bloqueada por presupuesto insuficiente (`blocked_budget`).
   - Bucket de almacenamiento privado `budget-support-documents`:
     * Configurado con 20 MB de límite y RLS para resguardar cotizaciones e informes de ampliación.
2. **Flujo de Negocio y RPCs PL/pgSQL transaccionales**:
   - `public.nexo_budget_command`:
     * `budget.request`:
       - **Regla de respaldo obligatorio**: exige documento de respaldo documental/técnico (`support_document_path`); de lo contrario, la solicitud es rechazada en base de datos.
       - Exige justificación escrita obligatoria de al menos 10 caracteres.
       - Permite vincular opcionalmente el `purchase_id` de compras en `blocked_budget`.
       - Registra auditoría inmutable en `audit_events`.
     * `budget.decide`:
       - **Separación estricta de funciones (SoD)**: rechaza que el solicitante apruebe su propia solicitud de ampliación.
       - Rechazo: exige motivo obligatorio $\ge 10$ caracteres.
       - Aprobación:
         * Incrementa el presupuesto autorizado del proyecto (`projects.budget`).
         * Inserta registro en `project_budget_history` con montos anterior y nuevo, variación (`delta_amount`), motivo y usuario.
         * **Reactivación automática de compras bloqueadas**: si la solicitud tenía un `purchase_id` asociado en `blocked_budget`, devuelve automáticamente esa compra a `pending_verification`, registrando auditoría y permitiendo su verificación inmediata.
     * `budget.set`:
       - Exige justificación formal obligatoria ($\ge 10$ caracteres).
       - Actualiza el presupuesto y escribe en `project_budget_history` y `audit_events`.
   - `public.nexo_project_balance`:
     * Implementa las definiciones formales y consistentes de la Fase 8:
       - **Autorizado**: presupuesto vigente del proyecto.
       - **Ejecutado**: suma de compras aprobadas (`project_material_costs`) menos anulaciones.
       - **Disponible**: `Autorizado - Ejecutado`.
       - **Comprometido** (informativo): valor de solicitudes aprobadas aún no entregadas.
       - **Entregado a obra** (informativo): valor de materiales entregados a tareas; **no suma al ejecutado ni duplica gastos**.
       - Lista completa de historial de cambios (`history`).
       - Lista completa de solicitudes de ampliación con documentos de respaldo y compras vinculadas (`requests`).
3. **Carga en Workspace e Interfaz de Usuario (`ProjectBudget`)**:
   - `src/features/materials/components/project-budget.tsx`:
     * 5 tarjetas de métricas alineadas a las definiciones del plan: Autorizado, Ejecutado, Disponible, Comprometido y Entregado a obra.
     * Alerta proactiva si existen compras en `blocked_budget` con botón de acción directa "Solicitar ampliación".
     * Pestaña interactiva de "Historial de Cambios" que muestra la cronología append-only de modificaciones de presupuesto con usuario, montos y motivos.
     * Pestaña de "Ampliaciones de Presupuesto" con visualización de documento de respaldo y compras vinculadas.
     * Formulario modal de solicitud de ampliación con carga de documento de respaldo obligatorio y selector de compras bloqueadas.
     * Formulario modal de configuración de presupuesto con justificación obligatoria $\ge 10$ caracteres.
     * Controles de decisión con validación visual y bloqueo de auto-aprobación (SoD).
4. **Pruebas Automatizadas**:
   - Suite `tests/budget-phase8.test.ts` con PGlite validando: motivo $\ge 10$ caracteres en `budget.set` con registro en historial, rechazo de solicitud sin documento de respaldo, SoD en aprobación de ampliación, rechazo con motivo $\ge 10$ caracteres, retención de compras en `blocked_budget` al superar presupuesto, vinculación con solicitud de ampliación, **reactivación automática a `pending_verification` tras aprobación de ampliación**, imputación correcta a Ejecutado (`spent`), y verificación de que las entregas a tareas NO duplican el gasto ejecutado.
   - **38 pruebas globales pasando al 100%**.

---

## Fase 9 — Documentos y Reportes Auditables

### Estado: COMPLETADO ✔

### Qué se hizo:
1. **Modelo de datos de Documentos (`supabase/32_documentos_y_alertas_vencimiento.sql` y `supabase/migrations/20261104090000_documents_and_reports.sql`)**:
   - Modificación sobre `public.document_library`:
     * `category text not null default 'otro' check (category in ('contrato', 'plano', 'informe', 'acta', 'cotizacion', 'otro'))`.
     * `task_id uuid references public.tasks(id) on delete set null`: vinculación opcional de documentos técnicos y probatorios a tareas específicas.
     * `expires_at timestamptz`: fecha/hora de caducidad documental.
     * Índices especializados `idx_document_library_category`, `idx_document_library_task` y filtro condicional en `idx_document_library_expires`.
2. **Separación de Funciones (SoD) y Auditoría en Documentos**:
   - `public.nexo_document_command`:
     * Comando `create`: valida la categoría admitida, verifica que la tarea indicada pertenezca al proyecto activo y registra auditoría inmutable en `audit_events`.
     * Comando `review`:
       - **Separación de funciones (SoD)**: prohíbe tajantemente que el autor de la versión a revisar pueda autocalificar o aprobar su propio documento.
       - **Motivo obligatorio**: el rechazo o pedido de cambios (`needs_changes`) exige motivo de al menos 10 caracteres.
       - Registro append-only en `audit_events` (`document.approved` o `document.needs_changes`) con nota y versión.
   - `public.nexo_documents`:
     * Devuelve `category`, `task_id`, `task_title` y `expires_at` junto con las capacidades de gestión del usuario autenticado.
3. **Regla de Alerta Temprana 8: `document_expiring`**:
   - Integrada en `public.get_system_alerts`:
     * Severidad `warning`: documentos con fecha de expiración próxima ($\le 7$ días).
     * Severidad `critical`: documentos con fecha de expiración vencida (`expires_at < now()`).
     * Respeta la matriz de acceso documental (`private.document_read` / `private.document_manage`).
4. **Los 7 Nuevos Reportes Auditables (13 reportes en total)**:
   - Se preservaron los 6 reportes existentes (`investment`, `movements`, `costs`, `tasks`, `inventory`, `requests`).
   - Se desarrollaron e integraron los 7 nuevos reportes requeridos:
     1. `schedule_delays` ("Cronograma y atrasos"): tareas vencidas, por vencer ($\le 7$ días) y proyectos con retraso frente a su fecha fin planificada.
     2. `workload_assignee` ("Carga por responsable"): tareas abiertas, vencidas, avance validado promedio (%) y tareas concluidas por cada colaborador.
     3. `purchases_with_voucher` ("Compras con comprobante"): listado fiscal con tipo de comprobante, serie, número, RUC, proveedor, monto y usuario verificador.
     4. `purchases_legacy` ("Compras sin comprobante"): listado auditable de compras históricas con `legacy_without_voucher = true`.
     5. `material_reconciliation` ("Conciliación de materiales"): balance formal por solicitud (`entregado = consumido + devuelto_buen_estado + devuelto_dañado + merma`), reportando diferencias pendientes con estado "Cuadrado" o "Pendiente de justificar".
     6. `pending_returnables` ("Retornables pendientes"): herramientas y equipos en obra (`entregado - devuelto > 0`), con custodio asignado, fecha límite y cálculo de días de atraso.
     7. `audit_approvals` ("Auditoría de aprobaciones"): registro inmutable append-only de decisiones sobre compras, solicitudes, consumos, devoluciones, traslados, presupuestos y documentos con actor, fecha/hora y motivo obligatorio.
   - **Aislamiento por proyecto**:
     * `src/features/reports/application/load-report.ts` restringe la carga de datos al alcance de permisos del usuario (`report.view`), impidiendo el acceso a proyectos no autorizados.
   - **Protección contra inyección de fórmulas CSV (`reportCsv`)**:
     * Toda exportación neutraliza caracteres de fórmula (`=`, `+`, `-`, `@`, `\t`, `\r`) anteponiendo `'` entre comillas dobles.
5. **Carga en Workspace e Interfaz de Usuario**:
   - `src/features/reports/report-workspace.tsx`:
     * Selector interactivo con las 13 categorías, métricas dinámicas adaptadas al tipo de reporte, filtros por proyecto, rango de fechas y estado/situación, buscador en vivo y exportador CSV con protección anti-inyección.
   - `src/features/documents/document-upload.tsx` y `document-workspace.tsx`:
     * Formulario enriquecido con selector de categoría, vinculación de tarea del proyecto y fecha de expiración.
     * Tarjetas de biblioteca con badge de categoría, tarea vinculada y fecha/alerta de vencimiento en rojo si ya caducó.
6. **Pruebas Automatizadas**:
   - Suite `tests/documents-reports-phase9.test.ts` con PGlite validando: rechazo de categoría inválida, persistencia de `category`, `task_id` y `expires_at`, SoD en revisión, motivo $\ge 10$ caracteres en corrección, disparo de alerta `document_expiring` (warning y critical), registro en `audit_events`, generación de los 7 nuevos reportes y sanitización estricta en CSV.
   - **39 pruebas globales pasando al 100%**.


