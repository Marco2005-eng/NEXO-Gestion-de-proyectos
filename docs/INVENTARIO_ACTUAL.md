# Nexo — Inventario Actual del Sistema
## Fase 0: Reconocimiento de Tablas, Estados, RPC, Permisos y Rutas

Este inventario documenta el estado real de la base de datos y la aplicación antes de la ejecución de las fases de reorganización, sirviendo como línea base técnica.

---

## 1. Inventario de Tablas de Base de Datos

Actualmente el esquema cuenta con **58 tablas y vistas** definidas en las migraciones `01` a `22`:

### Núcleo de Organización y Personas
- `public.organizations`: `id`, `name`, `slug`, `currency_code`, `created_at`, `updated_at`, `deleted_at`.
- `public.organization_members`: `id`, `organization_id`, `user_id`, `status` (`invited`, `active`, `suspended`, `inactive`), `job_title`, `joined_at`, `invited_at`.
- `public.profiles`: `id` (references `auth.users`), `display_name`, `avatar_url`, `created_at`, `updated_at`.
- `public.personal_profile_details`: `user_id`, `phone`, `bio`, `job_title`, `created_at`, `updated_at`.
- `public.areas`: `id`, `organization_id`, `code`, `name`, `description`, `created_at`, `deleted_at`.
- `public.platform_administrators`: `user_id`, `created_at`.

### Seguridad y RBAC (Control de Acceso Basado en Roles)
- `public.roles`: `id`, `organization_id`, `code`, `name`, `description`, `is_system`, `is_active`, `created_at`.
- `public.permissions`: `id`, `code`, `module`, `name`, `description`, `created_at`.
- `public.role_permissions`: `role_id`, `permission_id`.
- `public.member_role_assignments`: `id`, `organization_id`, `member_id`, `role_id`, `scope_type` (`organization`, `area`, `project`), `project_id`, `area_id`, `valid_from`, `valid_until`, `created_at`.

### Proyectos y Planificación
- `public.projects`: `id`, `organization_id`, `area_id`, `code`, `name`, `description`, `status_code`, `priority_code`, `planned_start_date`, `planned_end_date`, `budget`, `currency_code`, `created_by`, `created_at`, `updated_at`, `deleted_at`.
- `public.project_members`: `id`, `project_id`, `member_id`, `project_title`, `is_project_manager`, `joined_at`, `left_at`.
- `public.project_milestones`: `id`, `project_id`, `title`, `description`, `due_date`, `completed_at`, `status_code`.
- `public.project_statuses`: `code`, `name`, `description`, `sort_order`.
- `public.project_status_history`: `id`, `project_id`, `from_status`, `to_status`, `changed_by_member_id`, `reason`, `changed_at`.
- `public.project_material_costs`: `id`, `organization_id`, `project_id`, `movement_id`, `quantity`, `unit_cost`, `amount`, `recorded_at`, `note`.
- `public.project_budget_requests`: `id`, `organization_id`, `project_id`, `amount`, `reason`, `status`, `requested_by_member_id`, `decision_by_member_id`, `decision_note`, `decided_at`, `created_at`.

### Tareas y Supervisión
- `public.tasks`: `id`, `project_id`, `area_id`, `title`, `description`, `status_code`, `priority_code`, `progress`, `planned_start_at`, `due_at`, `completed_at`, `acceptance_criteria`, `evidence_required`, `created_by`, `created_at`, `updated_at`, `deleted_at`.
- `public.task_assignees`: `id`, `task_id`, `member_id`, `assignment_type` (`responsible`, `collaborator`, `reviewer`, `observer`), `assigned_at`.
- `public.task_submissions`: `id`, `task_id`, `submitted_by_member_id`, `requested_progress`, `summary`, `criteria_snapshot`, `submitted_at`, `status_code`.
- `public.task_evidence`: `id`, `submission_id`, `storage_path`, `file_name`, `mime_type`, `file_size`, `created_at`.
- `public.task_comments`: `id`, `task_id`, `author_member_id`, `content`, `created_at`, `updated_at`.
- `public.task_dependencies`: `id`, `task_id`, `depends_on_task_id`, `dependency_type` (`finish_to_start`, etc.).
- `public.task_statuses`: `code`, `name`, `description`, `is_closed`.
- `public.task_priorities`: `code`, `name`, `severity`.
- `public.task_status_history`: `id`, `task_id`, `from_status`, `to_status`, `changed_by_member_id`, `reason`, `changed_at`.

### Almacenes, Materiales y Kardex
- `public.warehouses`: `id`, `organization_id`, `project_id` (opcional/almacén de obra), `code`, `name`, `address`, `is_active`, `is_main`.
- `public.materials`: `id`, `organization_id`, `sku`, `name`, `unit_of_measure`, `material_kind` (`consumable`, `returnable`, `service`, `license`), `minimum_stock`, `standard_cost`, `is_active`, `deleted_at`.
- `public.material_categories`: `id`, `organization_id`, `code`, `name`.
- `public.material_stock`: `id`, `material_id`, `warehouse_id`, `on_hand`, `reserved`, `updated_at`.
- `public.stock_movements`: `id`, `organization_id`, `project_id`, `material_id`, `warehouse_id`, `movement_type_code`, `quantity`, `quantity_delta`, `reserved_delta`, `balance_after`, `reserved_balance_after`, `reason`, `occurred_at`, `created_by_member_id`, `request_id`, `delivery_id`, `return_id`, `reference_type`.
- `public.stock_movement_types`: `code`, `name`, `direction` (`in`, `out`, `neutral`).
- `public.inventory_availability` (vista): consolidado de `materials`, `warehouses` y `material_stock` con `on_hand`, `reserved`, `available`, `availability_status`.

### Solicitudes, Entregas y Devoluciones
- `public.material_requests`: `id`, `organization_id`, `project_id`, `area_id`, `request_number`, `status_code`, `requested_by_member_id`, `justification`, `needed_by`, `estimated_total`, `received_at`, `received_by_member_id`, `reception_notes`, `created_at`, `updated_at`, `deleted_at`.
- `public.material_request_items`: `id`, `request_id`, `material_id`, `preferred_warehouse_id`, `quantity_requested`, `quantity_approved`, `quantity_reserved`, `quantity_delivered`, `unit_cost`.
- `public.material_request_status_history`: `id`, `request_id`, `from_status`, `to_status`, `actor_member_id`, `comment`, `created_at`.
- `public.material_deliveries`: `id`, `organization_id`, `request_id`, `warehouse_id`, `delivered_by_member_id`, `received_by_member_id`, `delivery_number`, `delivered_at`, `notes`, `evidence_file_id`, `confirmed_at`, `confirmed_by_member_id`, `reception_evidence_file_id`, `requires_confirmation_code`, `confirmation_code_hash`.
- `public.material_delivery_items`: `id`, `delivery_id`, `request_item_id`, `material_id`, `quantity_delivered`.
- `public.material_returns`: `id`, `organization_id`, `request_id`, `returned_by_member_id`, `received_by_member_id`, `return_number`, `returned_at`, `notes`, `created_at`.
- `public.material_return_items`: `id`, `return_id`, `material_id`, `warehouse_id`, `quantity_returned`, `condition_code`.
- `public.material_usage_reports`: `id`, `organization_id`, `request_id`, `reported_by_member_id`, `reported_at`, `notes`, `created_at`.
- `public.material_usage_report_items`: `id`, `usage_report_id`, `material_id`, `quantity_used`.
- `public.material_request_item_balances` (vista): balance por ítem de cantidad entregada, consumida, devuelta y pendiente de retorno.

### Documentación, Diagramas y Notificaciones
- `public.documents`: `id`, `organization_id`, `project_id`, `area_id`, `title`, `description`, `recipient_ids`, `material_approvers`, `corrections_enabled`, `status`, `review_note`, `created_at`, `deleted_at`.
- `public.document_versions`: `id`, `document_id`, `version`, `storage_path`, `file_name`, `mime_type`, `size_bytes`, `note`, `created_at`.
- `public.activity_diagrams`: `id`, `project_id`, `name`, `source`, `format`, `version`, `created_at`, `deleted_at`.
- `public.notifications`: `id`, `organization_id`, `user_id`, `title`, `content`, `link`, `is_read`, `created_at`.
- `public.audit_logs`: registro histórico de cambios de fila (CDC de bajo nivel).

---

## 2. Estados Actuales por Entidad

| Entidad | Estados en el Sistema Actual |
|---|---|
| **Proyectos** (`projects`) | `draft`, `planning`, `active`, `on_hold`, `completed`, `cancelled` |
| **Tareas** (`tasks`) | `pending`, `in_progress`, `in_review`, `needs_changes`, `blocked`, `completed`, `cancelled` |
| **Solicitudes de Materiales** (`material_requests`) | `draft`, `pending`, `needs_changes`, `approved`, `reserved`, `partially_delivered`, `delivered`, `usage_reported`, `returned`, `closed`, `cancelled`, `rejected` |
| **Aprobaciones** (`approval_instances`) | `pending`, `approved`, `needs_changes`, `rejected` |
| **Documentos** (`documents`) | `pending`, `approved`, `needs_changes` |
| **Ampliaciones de Presupuesto** (`project_budget_requests`) | `pending`, `approved`, `rejected` |
| **Disponibilidad de Materiales** (`inventory_availability`) | `available`, `low_stock`, `out_of_stock` |

---

## 3. Catálogo de Procedimientos Almacenados (RPC)

### Procedimientos Públicos (`public.*`)
1. `nexo_material_flow(p_command text, p_payload jsonb)`: Flujo completo de solicitudes (`deliver`, `receive`, `return`, `usage`, `cancel`, `close`).
2. `nexo_material_command(p_command text, p_payload jsonb)`: Comandos de creación, envío, aprobación y reserva de solicitudes.
3. `nexo_material_entry(p_payload jsonb)`: Registro de compras e ingresos de materiales con token SHA-256.
4. `nexo_material_kardex(p_project_id uuid, p_material_id uuid)`: Consulta paginada del kardex de movimientos.
5. `nexo_budget_command(p_command text, p_payload jsonb)`: Fijar presupuesto, solicitar ampliación, valorizar compras históricas y decidir ampliaciones.
6. `nexo_project_balance(p_project_id uuid)`: Cálculo del presupuesto autorizado, gasto registrado, compras pendientes y saldo.
7. `nexo_import_materials(p_payload jsonb)`: Importación masiva desde Excel de materiales y existencias.
8. `nexo_task_command(p_command text, p_payload jsonb)`: Comandos de equipo, configuración, avance, entrega y revisión de tareas.
9. `nexo_task_reviewers()`: Consulta de miembros con capacidad de revisión de tareas.
10. `nexo_save_assigned_task(p_payload jsonb)`: Creación atómica de tarea con responsable y colaboradores.
11. `nexo_document_command(p_command text, p_payload jsonb)`: Crear documento, añadir versión, habilitar corrección y revisar.
12. `nexo_documents(p_organization_id uuid)`: Consulta de documentos con RLS y versiones.
13. `nexo_role_command(p_command text, p_payload jsonb)`: Guardar, asignar, revocar y sustituir roles.
14. `nexo_organization_command(p_command text, p_payload jsonb)`: Crear organización, renombrar y asignar jefe de proyecto.
15. `nexo_team_command(p_command text, p_payload jsonb)`: Asignación de equipo y responsables a proyectos.
16. `nexo_list_members(p_organization_id uuid)` / `nexo_list_project_users(p_project_id uuid)`: Listado de miembros.
17. `nexo_attach_registered_user(...)` / `nexo_attach_project_user(...)`: Vinculación tras creación con Auth Admin.
18. `nexo_update_personal_profile(p_display_name text, ...)`: Perfil del usuario.
19. `nexo_is_platform_admin()` / `nexo_platform_users()`: Superadministrador global.

---

## 4. Matriz de Permisos Registrados (`public.permissions`)

Actualmente existen 30 permisos base en el catálogo:
- **Organización**: `organization.view`, `organization.manage`
- **Usuarios y Accesos**: `user.invite`, `user.manage`, `access.manage`
- **Áreas**: `area.view`, `area.manage`
- **Proyectos**: `project.view`, `project.create`, `project.manage`, `project.manage_budget`
- **Tareas**: `task.view`, `task.create`, `task.manage`, `task.update_own`
- **Materiales**: `material.view`, `material.request`, `material.manage_catalog`, `material.manage_stock`, `material.approve`
- **Aprobaciones**: `approval.view`, `approval.decide`, `approval.manage`
- **Documentos**: `document.view`, `document.manage`
- **Diagramas**: `diagram.view`, `diagram.manage`
- **Reportes**: `report.view`, `report.export`
- **Auditoría**: `audit.view`

---

## 5. Inventario de Rutas y Páginas

- `/`: Resumen general con KPIs, métricas y panel de atención.
- `/iniciar-sesion`: Inicio de sesión mediante Supabase Auth.
- `/proyectos`: Lista de proyectos, creación y vista en tarjetas.
- `/tareas`: Tablero de tareas, Kanban, calendario, entregas y acta de inspección.
- `/materiales`: Catálogo, existencias, importador Excel, presupuesto y Kardex.
- `/solicitudes`: Bandeja y flujo de pedidos de materiales.
- `/aprobaciones`: Bandeja centralizada de decisiones de solicitudes.
- `/documentos`: Biblioteca documental restringida con versiones.
- `/diagramas`: Editor y visor interactivo Mermaid.
- `/reportes`: Reportes analíticos y exportador CSV seguro.
- `/administracion`: Gestión de miembros, invitaciones, roles y áreas.
- `/perfil`: Perfil personal y nombre a mostrar.
- `/sistema`: Panel de superadministrador para organizaciones.
- `/vista-previa`: Modo demostración offline con datos de muestra.

---

## 6. Mapeo: Qué ya existe vs. Qué se implementará en las Fases

| Elemento del Plan | Estado Actual en Código | Acción a realizar |
|---|---|---|
| **Auditoría append-only (`audit_events`)** | Solo existe `audit_logs` (CDC de bajo nivel de trigger). No existe `audit_events` a nivel de negocio. | **Crear en Fase 0**: `audit_events` con RLS, helper `log_audit_event()` y trigger que impide UPDATE/DELETE. |
| **Regla de rechazo con motivo (≥10 chars)** | Existe en algunas RPCs de materiales con validación básica. | **Estandarizar en Fase 0**: Todo rechazo/corrección/anulación exige `reason` no vacío (mínimo 10 caracteres). |
| **Menú reorganizado y ruta `/pendientes`** | Existe `/aprobaciones` plana con solicitudes. | **Crear en Fase 1**: `/pendientes` agrupada (Por revisar, Por aprobar, Por hacer, Bloqueadas), contadores y redirección. |
| **Flag `materials_enabled`** | No existe en `organizations`. | **Agregar en Fase 1** con valor por defecto `true`. |
| **5 plantillas de roles** | Hay roles manuales y roles por defecto básicos (`admin`, `project_manager`, `member`). | **Formalizar en Fase 1**: Administrador, Jefe de proyecto, Supervisor, Colaborador, Almacenero con permisos nuevos. |
| **Restricciones de avance de tareas** | `task_submissions` existe pero arrastrar en Kanban puede alterar estado. | **Reforzar en Fase 2**: Solo supervisor aprueba %; bloqueo de arrastre a `completed`; avance ponderado SQL único. |
| **Cronograma Gantt** | Solo hay calendario mensual (`TaskCalendar`). | **Crear en Fase 2**: Vista Gantt simple con CSS puro en `/cronograma`. |
| **Motor de Alertas calculadas** | Existen notificaciones manuales en `notifications`. | **Crear en Fase 3**: RPC `get_alerts()` con umbrales configurables y silenciado por usuario. |
| **Compras con comprobante (`material_purchases`)** | `nexo_material_entry` suma stock directo con referencia opcional. | **Reestructurar en Fase 4**: Cabecera/detalle de compras, bucket `material-vouchers`, comprobante obligatorio y verificación antes de mover stock. |
| **Vales de salida y código hash** | Códigos de entrega existen pero en parte en claro. | **Reforzar en Fase 5**: Hash del código, 5 intentos, vales numerados `VS-YYYY-NNNNNN`. |
| **Conciliación y cierre de solicitudes** | `material_request_item_balances` existe. | **Reforzar en Fase 6**: Cierre solo si diferencia es cero o con justificación aprobada. |
| **Ajustes y traslados de inventario** | No existen tablas formales de ajustes ni transferencias en tránsito. | **Crear en Fase 7**: `inventory_adjustments` y `warehouse_transfers`. |
| **Historial de presupuesto de proyecto** | Solo `project_budget_requests`. | **Crear en Fase 8**: `project_budget_history` append-only. |
| **Reportes auditables ampliados** | Existen 6 reportes. | **Completar en Fase 9**: 7 reportes adicionales con filtros y CSV seguro. |
