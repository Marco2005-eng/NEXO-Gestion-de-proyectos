# Modelo de roles y permisos - Nexo

El acceso efectivo de un usuario se obtiene combinando tres elementos:

```text
Rol + permisos funcionales + alcance asignado (organización / proyecto / área) = acceso efectivo
```

---

## 1. Cinco plantillas de rol predefinidas

Cada organización nueva o existente dispone de 5 roles estándar calibrados con el principio de mínimo privilegio y separación de funciones (SoD):

| Rol (Código) | Nombre legible | Alcance típico | Propósito y permisos clave |
|---|---|---|---|
| `admin` | Administrador de Organización | Organización | Control global de la organización, invitaciones, membresías, activación del módulo de materiales y consulta de auditoría completa. |
| `project_manager` | Jefe de Proyecto | Proyecto / Área | Creación y edición de proyectos y tareas, asignación de colaboradores, aprobación de solicitudes de materiales y solicitud de ampliaciones de presupuesto. |
| `supervisor` | Supervisor Técnico | Proyecto / Área | Revisión técnica de entregas de tareas (`task.review`), solicitud de correcciones y validación técnica de avance. |
| `member` | Colaborador / Operativo | Proyecto | Consulta de proyectos asignados, ejecución de tareas propias, envío de entregas con evidencia y solicitud de materiales para su trabajo. |
| `warehouse_manager` | Responsable de Almacén | Organización / Almacén | Gestión de catálogo, registro de compras, control de stock y kardex, entrega de pedidos aprobados, verificación de devoluciones y registro de ajustes físicos. |
| `auditor` | Auditor / Consulta | Organización | Solo lectura integral sin permisos de modificación ni aprobación en ningún módulo. |

---

## 2. Matriz de permisos funcionales

### Proyectos y Tareas
- `project.view`: Ver proyectos asignados.
- `project.create`: Crear nuevos proyectos.
- `project.manage`: Editar parámetros, hitos y colaboradores de proyectos.
- `project.manage_budget`: Modificar y aprobar presupuestos y ampliaciones.
- `budget.request`: Solicitar ampliaciones presupuestarias para el proyecto.
- `task.view`: Consultar tareas asignadas.
- `task.create`: Crear tareas en el proyecto.
- `task.manage`: Editar, asignar y coordinar tareas.
- `task.execute`: Registrar progreso y enviar entregas con evidencia.
- `task.review`: Revisar técnicamente entregas, solicitar cambios o validar el 100%.

### Materiales, Almacenes e Inventario
- `material.view`: Consultar catálogo y existencias en almacenes.
- `material.manage_catalog`: Crear y actualizar códigos SKU y fichas técnicas.
- `material.manage_stock`: Registrar movimientos de inventario y reservas.
- `material.request`: Solicitar materiales para ejecución de tareas.
- `material.approve`: Aprobar o rechazar solicitudes de materiales de terceros (SoD).
- `material.purchase`: Registrar órdenes y facturas de compra.
- `material.purchase_approve`: Aprobar compras de materiales antes del ingreso.
- `material.return_verify`: Verificar el estado físico de materiales devueltos de obra.
- `material.adjust`: Registrar mermas, desmedros o ajustes de inventario físico.
- `material.adjust_approve`: Validar ajustes de stock con impacto contable.

### Documentación, Auditoría y Sistema
- `document.view`: Consultar documentos vigentes y versiones.
- `document.manage`: Subir nuevas versiones y coordinar revisiones de documentos.
- `diagram.view`: Ver diagramas Mermaid del proyecto.
- `diagram.manage`: Crear y versionar diagramas de procesos y flujos.
- `report.view`: Consultar reportes ejecutivos e indicadores de avance.
- `report.export`: Exportar datos a hojas de cálculo y CSV seguro.
- `audit.view`: Consultar bitácora inmutable de eventos de auditoría (`audit_events`).
- `organization.view`: Consultar estructura de la organización.
- `organization.manage`: Modificar datos de la organización y activar/desactivar módulos opcionales (`materials_enabled`).
- `user.invite`: Invitar o registrar nuevos colaboradores.
- `user.manage`: Gestionar cuentas de usuario de la organización.
- `access.manage`: Asignar roles y alcances a los miembros.

---

## 3. Separación de funciones (SoD - Segregation of Duties)

El sistema impone reglas estrictas en PostgreSQL (triggers y RPCs con seguridad definer):

1. **Auto-aprobación prohibida:** El solicitante de materiales nunca puede aprobar su propia solicitud, ni siquiera si posee el rol de Administrador o Jefe de Proyecto.
2. **Auto-revisión técnica prohibida:** Quien envía una entrega de tarea con evidencia no puede figurar como revisor ni aprobar su propia entrega.
3. **Confirmación cruzada de almacén:** El recepcionista que recibe materiales en obra debe confirmar con código la recepción física; el encargado de almacén registra la salida pero no certifica la recepción.
4. **Devoluciones verificadas:** Quien devuelve sobrantes de obra no puede dar por verificado el reintegro al stock sin la inspección del responsable de almacén.

---

## 4. Estructura de almacenamiento en PostgreSQL

```text
public.roles                     (código, nombre, alcance, is_system, is_active)
public.permissions               (código, nombre, módulo, descripción)
public.role_permissions          (role_id, permission_id)
public.member_role_assignments   (member_id, role_id, scope_type, project_id, area_id, valid_from, valid_until)
```
