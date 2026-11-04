# NEXO — Plan de Reorganización para Antigravity

> **Para el agente (Antigravity):** este documento es tu guía de trabajo. Describe QUÉ debe hacer el sistema, CÓMO debe fluir y en QUÉ ORDEN implementarlo. Léelo completo antes de escribir código.
> **Para el dueño del proyecto:** pega este archivo en la raíz de la rama de prueba (por ejemplo `docs/PLAN_REORGANIZACION.md`) y pídele a Antigravity que lo ejecute fase por fase.

---

## 0. Reglas de trabajo (obligatorias)

1. **Rama de prueba.** Trabaja solo en la rama que el dueño ya creó. No toques `main`, no hagas push forzado.
2. **Primero reconoce, después codifica.** Este plan fue escrito a partir de la documentación (`DOCUMENTACION_SISTEMA_NEXO.md`), **no del código**. Antes de la Fase 0 lee: `docs/`, `supabase/migrations/` (01–22), `src/features/*`, `src/app/(dashboard)/*` y `tests/`. Si algo de este plan contradice el código real, **el código manda**: adapta el plan y deja la diferencia anotada en `docs/DECISIONES_REORGANIZACION.md`.
3. **Fases en orden.** Cada fase termina con: `npm run typecheck` ✔, `npm test` ✔ (las 28 suites existentes siguen pasando), `npm run build` ✔ y un commit propio (`feat(fase-N): descripción`).
4. **Migraciones nuevas, nunca editar las viejas.** Continúa la numeración existente (23, 24, …) respetando el patrón de nombres que ya usa `supabase/migrations/`. Toda tabla nueva lleva RLS activado y políticas explícitas.
5. **Las reglas críticas viven en la base de datos**, no solo en TypeScript: funciones RPC en PL/pgSQL con `SELECT ... FOR UPDATE`, validación de permisos dentro de la función y registro de auditoría en la misma transacción. TypeScript (`hasGrant()`) y la UI son capas adicionales, nunca la única defensa.
6. **Datos existentes se conservan.** Migraciones no destructivas con *backfill*. No borres tablas ni columnas; si algo queda en desuso, márcalo como obsoleto en comentarios.
7. **Sin dependencias nuevas pesadas.** El cronograma/Gantt se hace con CSS propio, como el resto del proyecto. Cualquier librería nueva requiere justificarla en `DECISIONES_REORGANIZACION.md`.
8. **Idioma y formato:** interfaz en español, zona horaria `America/Lima`, moneda por defecto `PEN`, comprobantes peruanos (factura, boleta, guía de remisión, RUC de 11 dígitos, IGV 18 %).
9. **Si una decisión no está cubierta aquí:** elige la opción más simple y segura, anótala en `DECISIONES_REORGANIZACION.md` y continúa. No te detengas a preguntar por detalles menores.

---

## 1. Objetivo y principios

**Objetivo del producto:** sistema de gestión de proyectos de construcción para empresas que tienen dificultad para controlar **tareas, responsables, avances y fechas**. Módulos núcleo: proyectos, tareas, responsables, cronograma, prioridades, avances, documentos, alertas y reportes. **Materiales es un módulo de apoyo** (opcional por organización), pero con control estricto.

**Problema actual:** hay 12 módulos al mismo nivel, "Aprobaciones" mezcla cosas distintas, el cronograma es solo un calendario, no hay alertas reales, el avance no tiene regla clara y el flujo de materiales no exige comprobantes ni verificaciones suficientes.

### Principios que gobiernan TODO el rediseño

| # | Principio | Significado práctico |
|---|---|---|
| P1 | **Una sola cadena** | Organización → Proyecto → Tarea → Entrega → Revisión → Avance. Todo lo demás cuelga de aquí. |
| P2 | **Nada sin responsable y sin fecha** | Una tarea sin responsable o sin fechas genera alerta y no puede pasar a "En progreso". |
| P3 | **El avance solo sube con aprobación** | Nadie edita el % a mano. Lo mueve una entrega aprobada por un supervisor. |
| P4 | **Todo ingreso de dinero o stock tiene comprobante** | Sin comprobante adjunto no hay compra, ni ingreso, ni costo. |
| P5 | **Quien crea, no aprueba** | Separación de funciones (SoD) en toda aprobación. |
| P6 | **Todo rechazo lleva motivo y todo cambio de estado queda auditado** | Tabla `audit_events` append-only. |
| P7 | **Lo aprobado no se edita ni se borra** | Se corrige con anulación / contra-movimiento, siempre con motivo y aprobación. |
| P8 | **Un solo lugar para "lo que espera mi acción"** | Pantalla **Mis pendientes**. |

---

## 2. Mapa de fases

| Fase | Contenido | Toca BD |
|---|---|---|
| 0 | Reconocimiento y base común (auditoría, utilidades de transición) | Sí |
| 1 | Navegación, roles predefinidos, **Mis pendientes** | Sí (mínimo) |
| 2 | Tareas: responsable, fechas, prioridad, avance, cronograma | Sí |
| 3 | Alertas | Sí (mínimo) |
| 4 | Materiales — **Compras con comprobante** y verificación | Sí |
| 5 | Materiales — **Solicitudes y salidas** (vale de salida) | Sí |
| 6 | Materiales — **Devoluciones, consumo, conciliación y cierre** | Sí |
| 7 | Materiales — **Ajustes de inventario y transferencias** | Sí |
| 8 | **Presupuesto** y ampliaciones | Sí |
| 9 | Documentos y reportes | Sí (mínimo) |
| 10 | Cierre: pruebas, documentación, limpieza | No |

---

## 3. Fase 0 — Reconocimiento y base común

### 3.1 Reconocimiento
- Inventaría tablas, columnas, estados y RPC existentes. Genera `docs/INVENTARIO_ACTUAL.md` con: tablas, estados actuales por entidad, funciones RPC, permisos y rutas.
- Identifica qué de este plan **ya existe** (por ejemplo, si ya hay una tabla de auditoría con permiso `audit.view`) y reutilízalo en lugar de duplicarlo.

### 3.2 Auditoría de eventos (`audit_events`)
Tabla **append-only** (sin políticas de UPDATE ni DELETE; agrega un trigger que lo impida incluso para el rol de servicio).

| Columna | Tipo | Nota |
|---|---|---|
| `id` | uuid PK | |
| `organization_id` | uuid | RLS por organización |
| `actor_id` | uuid | usuario que ejecuta |
| `entity_type` | text | `task`, `submission`, `purchase`, `material_request`, `delivery`, `return`, `usage_report`, `adjustment`, `transfer`, `budget_request`, `document` |
| `entity_id` | uuid | |
| `action` | text | `create`, `submit`, `approve`, `reject`, `request_correction`, `cancel`, `confirm`, `close`… |
| `from_status` / `to_status` | text | |
| `reason` | text | obligatorio en rechazos, correcciones y anulaciones |
| `metadata` | jsonb | cantidades, montos, hashes, etc. |
| `created_at` | timestamptz | default `now()` |

Crea el helper SQL `log_audit_event(...)` y úsalo **dentro de cada RPC de transición** (misma transacción). Visible con `audit.view`; además cada pantalla de detalle muestra una pestaña **Historial** con los eventos de esa entidad.

### 3.3 Regla general de rechazo
Toda función de rechazo / corrección / anulación exige `reason` no vacío (mínimo 10 caracteres) y falla con un error claro si falta.

### Criterios de aceptación Fase 0
- [ ] `INVENTARIO_ACTUAL.md` generado.
- [ ] `audit_events` creada, con RLS y bloqueo de UPDATE/DELETE (hay test que lo prueba).
- [ ] Helper `log_audit_event` disponible para las fases siguientes.

---

## 4. Fase 1 — Navegación, roles y "Mis pendientes"

### 4.1 Nueva navegación (barra lateral)

```
MI TRABAJO
  ├─ Inicio                 (/)
  ├─ Mis pendientes   [N]   (/pendientes)      ← reemplaza a /aprobaciones
  └─ Mis tareas             (/tareas?vista=mias)

PROYECTOS
  ├─ Proyectos              (/proyectos)
  ├─ Cronograma             (/cronograma)      ← nuevo (Fase 2)
  ├─ Alertas          [N]   (/alertas)         ← nuevo (Fase 3)
  └─ Reportes               (/reportes)

MATERIALES  (solo si el módulo está activo y el usuario tiene permiso)
  ├─ Inventario y kardex    (/materiales)
  ├─ Compras                (/materiales/compras)
  ├─ Solicitudes y salidas  (/solicitudes)
  ├─ Devoluciones           (/materiales/devoluciones)
  └─ Ajustes y traslados    (/materiales/ajustes)

APOYO
  ├─ Documentos             (/documentos)
  ├─ Diagramas              (/diagramas)
  └─ Administración         (/administracion)

(menú de usuario) Perfil · Apariencia · Cerrar sesión · Sistema (solo superadmin)
```

- Mantén **redirecciones** de las rutas antiguas (`/aprobaciones` → `/pendientes`) para no romper enlaces ni tests.
- Los números `[N]` son contadores (pendientes y alertas activas).
- Un usuario sin permiso de materiales **no ve** el grupo MATERIALES.

### 4.2 Módulo Materiales opcional
- Agrega `organizations.materials_enabled boolean not null default true` (default `true` para no romper organizaciones existentes).
- Lo activa/desactiva el Administrador desde Administración (y el superadmin desde `/sistema`).
- Cuando está desactivado: se oculta el grupo en la navegación, las rutas devuelven 404 y las RPC de materiales rechazan la operación.

### 4.3 Roles predefinidos
Mantén el motor RBAC existente (roles, permisos, alcances `organization/area/project`) y agrega **5 plantillas de rol** listas para asignar. Los roles personalizados quedan como opción avanzada.

| Rol | Alcance típico | Qué hace |
|---|---|---|
| **Administrador** | organización | Usuarios, organización, configuración, módulos, ampliaciones de presupuesto, aprobaciones finales |
| **Jefe de proyecto** | proyecto | Crea proyectos y tareas, asigna responsables, aprueba solicitudes de materiales, verifica compras, ve reportes |
| **Supervisor** | proyecto | Revisa entregas de tareas, verifica consumos, hace actas de inspección |
| **Colaborador** | proyecto | Ve sus tareas, envía entregas, solicita materiales, confirma recepción, reporta consumo y devuelve |
| **Almacenero** | organización/proyecto | Gestiona stock: registra compras, reserva, entrega, verifica devoluciones, registra ajustes y traslados |

**Permisos nuevos** (agregar a los existentes sin renombrarlos):

| Código | Para qué |
|---|---|
| `material.purchase` | Registrar compras / ingresos con comprobante |
| `material.purchase_approve` | Verificar y aprobar o rechazar compras |
| `material.return_verify` | Verificar físicamente devoluciones |
| `material.adjust` | Registrar ajustes de inventario y traslados |
| `material.adjust_approve` | Aprobar o rechazar ajustes y traslados |
| `budget.request` | Solicitar ampliación de presupuesto |

Entrega una migración que crea las plantillas y mapea cada rol a sus permisos. Documenta la matriz resultante en `docs/modelo-permisos.md`.

### 4.4 Pantalla "Mis pendientes" (`/pendientes`)
**No es una tabla nueva.** Es un modelo de lectura: una RPC `get_my_pending_actions()` que une, para el usuario actual y respetando RLS y permisos, todo lo que espera su acción. Cada fila: `tipo`, `entity_id`, `título`, `proyecto`, `desde cuándo espera`, `fecha límite`, `severidad`, `enlace`.

Se agrupa en cuatro secciones:

| Sección | Contenido |
|---|---|
| **Por revisar** | Entregas de tareas en "En revisión" (supervisores), consumos por verificar |
| **Por aprobar** | Solicitudes de materiales, compras por verificar, ajustes, traslados, ampliaciones de presupuesto, documentos pendientes de revisión |
| **Por hacer** | Tareas asignadas que vencen pronto o están vencidas, entregas por confirmar con código, devoluciones por registrar, consumos por reportar |
| **Bloqueadas / con corrección** | Elementos que alguien devolvió con "corrección solicitada" y esperan al creador |

Reglas: ordenar por severidad y antigüedad; filtro por proyecto; contador total en la barra lateral; nunca mostrar elementos que el usuario no puede accionar (por ejemplo, su propia solicitud en "Por aprobar").

### Criterios de aceptación Fase 1
- [ ] Menú reorganizado; rutas antiguas redirigen.
- [ ] `organizations.materials_enabled` funciona y oculta/bloquea el módulo.
- [ ] 5 plantillas de rol creadas y documentadas.
- [ ] `/pendientes` muestra únicamente lo accionable por el usuario; contador correcto.
- [ ] Tests: un colaborador no ve "Por aprobar" de materiales; un jefe sí; nadie ve sus propios elementos como aprobables.

---

## 5. Fase 2 — Tareas, avance y cronograma

### 5.1 Campos de la tarea
Revisa `tasks` y agrega solo lo que falte:

| Campo | Regla |
|---|---|
| `responsible_id` (responsable principal) | **Exactamente uno.** Los demás van como colaboradores en `task_assignees`. |
| `start_date`, `due_date` | Obligatorias para pasar a "En progreso". `due_date >= start_date`. Deben caer dentro de las fechas del proyecto o mostrar aviso. |
| `priority` | `low`, `medium`, `high`, `critical`. Default `medium`. |
| `weight` | numeric > 0, default 1. Sirve para ponderar el avance del proyecto. |
| `requires_evidence` | boolean, default `true`. Si es `true`, la entrega exige al menos un archivo. |
| `progress` | 0–100. **Solo lo modifica la RPC de aprobación** (ver 5.3). |

### 5.2 Estados y transiciones permitidas

```mermaid
stateDiagram-v2
    [*] --> pending
    pending --> in_progress: responsable y fechas definidos
    in_progress --> in_review: entrega enviada
    in_review --> completed: supervisor aprueba 100%
    in_review --> in_progress: supervisor aprueba parcial
    in_review --> needs_changes: supervisor rechaza (motivo obligatorio)
    needs_changes --> in_progress: responsable retoma
    pending --> cancelled: motivo obligatorio
    in_progress --> cancelled: motivo obligatorio
    completed --> [*]
    cancelled --> [*]
```

**Kanban (arrastrar y soltar) — restricciones:**
- Libre solo entre `pending ↔ in_progress` (si cumple P2).
- A `in_review`: únicamente enviando una entrega (abre el formulario de entrega).
- A `completed`: **no permitido por arrastre**; solo vía aprobación del supervisor.
- A `cancelled`: pide motivo.
- Cualquier arrastre inválido se rechaza en la RPC con un mensaje claro y la tarjeta vuelve a su columna.

### 5.3 Entrega y revisión (regla de avance)
1. El responsable envía una entrega con: `% solicitado`, observaciones y evidencia (si `requires_evidence`).
2. Validaciones: `% solicitado > progreso actual` y `≤ 100`; formatos JPG/PNG/WEBP/PDF/MP4; máx. 50 MB; no se puede enviar otra entrega mientras haya una en revisión (puede retirarla).
3. **Asistente de revisión automática**: se conserva, pero es **solo consultivo** (muestra avisos al supervisor). Nunca aprueba ni rechaza.
4. El supervisor (que **no puede ser** quien envió la entrega) decide:
   - **Aprobar**: el supervisor puede confirmar el % solicitado o ajustarlo (con motivo si lo cambia). `task.progress` se actualiza dentro de la RPC. Si llega a 100 → `completed`.
   - **Rechazar / pedir cambios**: motivo obligatorio → `needs_changes`.
5. Cada acción se registra en `audit_events`.

### 5.4 Avance del proyecto
- `project_progress = Σ(weight × progress) / Σ(weight)` sobre las tareas **no canceladas**.
- Calcúlalo en una **vista o función SQL única** y úsala en tarjetas, resumen, reportes y alertas (sin cálculos duplicados en TypeScript).
- Nadie edita el % del proyecto manualmente.

### 5.5 Cronograma (`/cronograma`)
- Vista **Gantt simple con CSS propio**: una fila por tarea, barra de `start_date` a `due_date`, relleno según `progress`, línea vertical de "hoy".
- Colores por estado/riesgo: normal, por vencer (≤ 3 días), vencida (rojo), completada (verde).
- Agrupar por proyecto o por responsable; filtros por prioridad y estado; zoom semana / mes.
- Mantén el calendario mensual existente como vista alternativa.
- **Opcional al final de la fase:** `task_dependencies(task_id, depends_on_task_id)` con dependencia fin-a-inicio; solo **avisa** (no bloquea) si una tarea inicia antes de terminar su predecesora.

### 5.6 "Mis tareas"
Vista predeterminada del colaborador: solo sus tareas, ordenadas por vencimiento y luego prioridad; chips de filtro (Vencidas, Esta semana, Alta prioridad, En revisión).

### Criterios de aceptación Fase 2
- [ ] Una tarea sin responsable o sin fechas no pasa a `in_progress`.
- [ ] Arrastrar a `completed` es rechazado en BD.
- [ ] `task.progress` solo cambia desde la RPC de aprobación (test que intenta un `UPDATE` directo con rol de usuario y falla por RLS/trigger).
- [ ] El supervisor no puede aprobar su propia entrega.
- [ ] Avance de proyecto ponderado idéntico en tarjetas, resumen y reportes.
- [ ] Gantt muestra barras, progreso y línea de hoy.

---

## 6. Fase 3 — Alertas

Las alertas se **calculan** (RPC `get_alerts()` / vista), no se escriben a mano. Solo se guarda el "visto/silenciado" por usuario en `alert_acknowledgements(user_id, alert_key, snoozed_until)`.

| Clave | Regla | Severidad | Ve |
|---|---|---|---|
| `task_due_soon` | Tarea no completada con `due_date` en ≤ 3 días | aviso | responsable, jefe |
| `task_overdue` | `due_date` pasada y no completada | crítica | responsable, jefe |
| `task_unassigned` | Tarea sin responsable o sin fechas | aviso | jefe |
| `review_waiting` | Entrega en revisión > 48 h | aviso (crítica > 5 días) | supervisores, jefe |
| `project_delayed` | Avance real < avance esperado por tiempo transcurrido (margen 10 puntos) | crítica | jefe, admin |
| `document_pending` | Documento pendiente de revisión > 3 días | informativa | revisores |
| `document_expiring` | Documento con vencimiento en ≤ 15 días | aviso | dueño del documento |
| `budget_threshold` | Presupuesto ejecutado ≥ 80 % / 90 % / 100 % | aviso / crítica | jefe, admin |
| `stock_low` | Stock disponible < stock mínimo | aviso | almacenero |
| `reservation_stale` | Reserva sin entregar > 7 días | aviso | almacenero, solicitante |
| `returnable_overdue` | Retornable no devuelto pasada su fecha | crítica | solicitante, almacenero, jefe |
| `purchase_pending` | Compra pendiente de verificación > 48 h | aviso | verificadores |

Pantalla `/alertas`: lista agrupada por severidad con filtro por proyecto y enlace directo al elemento; contador en la barra lateral y en el Inicio. Los umbrales (3 días, 48 h, 7 días, 80/90/100 %) se definen como **constantes en un solo archivo de dominio** fácil de cambiar.

### Criterios de aceptación Fase 3
- [ ] Cada regla tiene test con datos que la disparan y datos que no.
- [ ] Cada rol ve solo las alertas que le corresponden.
- [ ] Silenciar una alerta la oculta hasta `snoozed_until`.

---

## 7. Fase 4 — Compras con comprobante (entradas de materiales)

### 7.1 Principio
Hoy una compra suma stock directamente. **Nuevo flujo:** la compra se registra **con comprobante**, un segundo usuario la **verifica**, y **solo al aprobarse** entra al stock y consume presupuesto.

### 7.2 Modelo de datos
**`material_purchases`** (cabecera)

| Columna | Regla |
|---|---|
| `organization_id`, `warehouse_id`, `project_id` (nullable) | Si hay `project_id`, afecta presupuesto de ese proyecto |
| `status` | ver 7.3 |
| `voucher_type` | `factura`, `boleta`, `guia_remision`, `recibo`, `otro` |
| `voucher_series`, `voucher_number` | obligatorios |
| `issue_date` | no futura |
| `supplier_name`, `supplier_tax_id` | RUC de 11 dígitos validado |
| `currency`, `subtotal`, `tax_amount`, `total` | `total = subtotal + tax_amount` |
| `voucher_file_path`, `voucher_file_sha256` | **obligatorios** para enviar a verificación |
| `created_by`, `submitted_at`, `verified_by`, `verified_at`, `rejection_reason` | |
| `legacy_without_voucher` | boolean; `true` solo para compras históricas migradas |

**`material_purchase_items`:** `purchase_id`, `material_id`, `quantity` (> 0), `unit_cost` (> 0, hasta 4 decimales), `line_total`.

**Storage:** bucket privado nuevo `material-vouchers` (PDF/JPG/PNG, máx. 20 MB), con URLs firmadas temporales y políticas por organización.

**Unicidad (anti-duplicados):**
```sql
-- No se puede registrar dos veces el mismo comprobante del mismo proveedor
create unique index uq_purchase_voucher
  on material_purchases (organization_id, supplier_tax_id, voucher_type, voucher_series, voucher_number)
  where status not in ('rejected','cancelled');

-- Ni reutilizar el mismo archivo en otra compra activa
create unique index uq_purchase_file_hash
  on material_purchases (organization_id, voucher_file_sha256)
  where status not in ('rejected','cancelled') and voucher_file_sha256 is not null;
```

Mantén el *token* SHA-256 anti doble clic ya existente en el registro.

### 7.3 Estados

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> pending_verification: enviar (comprobante adjunto)
    pending_verification --> approved: verificador aprueba
    pending_verification --> correction_requested: verificador pide corrección (motivo)
    pending_verification --> rejected: verificador rechaza (motivo)
    pending_verification --> blocked_budget: presupuesto insuficiente
    blocked_budget --> pending_verification: ampliación aprobada
    correction_requested --> pending_verification: creador corrige y reenvía
    approved --> cancelled: anulación con motivo y aprobación (contra-movimiento)
    rejected --> [*]
    cancelled --> [*]
```

### 7.4 Verificaciones

**Bloqueantes** (la RPC no deja enviar ni aprobar si fallan):
- Comprobante adjunto y de formato permitido.
- Comprobante no duplicado (serie/número/proveedor y hash de archivo).
- RUC válido, fecha no futura, al menos un ítem.
- Quien aprueba **≠** quien registró (SoD).
- Tiene permiso `material.purchase_approve` en el alcance correcto.

**Advertencias** (se muestran al verificador; puede aprobar con nota):
- `Σ(cantidad × costo unitario)` difiere del total del comprobante más de 0.5 % o S/ 1.00.
- Fecha de emisión con más de 90 días de antigüedad.
- Costo unitario muy distinto al histórico del mismo material (± 30 %).
- Presupuesto disponible insuficiente → no es advertencia, es bloqueo: pasa a `blocked_budget` y ofrece "Solicitar ampliación" (ver Fase 8).

### 7.5 Efecto de aprobar (todo en una sola transacción, con bloqueo de filas)
1. Genera `stock_movements` de tipo `purchase_in` por cada ítem (aumenta `on_hand`).
2. Si hay `project_id`, inserta en `project_material_costs` y actualiza la inversión del proyecto.
3. Registra `audit_events`.
4. Las entregas a tareas **no** vuelven a sumar costo (regla vigente, se mantiene).

### 7.6 Anulación
Una compra aprobada **no se edita ni se borra**. Se anula con motivo + aprobación de otro usuario; genera movimientos inversos (`purchase_reversal`) y revierte el costo. Si anular dejaría el stock negativo, la RPC falla.

### 7.7 Importación Excel
Se mantiene la importación masiva del catálogo (SKU, unidad, stock mínimo). La **carga de cantidades y precios por Excel ya no suma stock directamente**: crea una compra en `draft` que exige comprobante y pasa por verificación. Importar solo catálogo (sin cantidades) sigue siendo directo.

### 7.8 Migración de datos existentes
Las compras previas se migran a `approved` con `legacy_without_voucher = true`. Aparecen en el reporte "Compras sin comprobante (históricas)". Toda compra nueva exige comprobante.

### Criterios de aceptación Fase 4
- [ ] No se puede enviar una compra sin archivo de comprobante.
- [ ] Mismo comprobante o mismo archivo dos veces → error claro.
- [ ] El registrante no puede aprobar su propia compra.
- [ ] Aprobar sube stock y costo una sola vez (test de doble clic / concurrencia).
- [ ] Rechazo y corrección exigen motivo.
- [ ] Anular genera contra-movimientos y deja el kardex consistente.
- [ ] Compra con presupuesto insuficiente queda en `blocked_budget`.

---

## 8. Fase 5 — Solicitudes y salidas de materiales

### 8.1 Estados de la solicitud

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> pending: enviar
    pending --> approved: jefe aprueba (puede reducir cantidades)
    pending --> correction_requested: pide corrección (motivo)
    pending --> rejected: rechaza (motivo)
    correction_requested --> pending: solicitante corrige
    approved --> reserved: almacén reserva stock
    reserved --> partially_delivered: entrega parcial
    reserved --> delivered: entrega total
    partially_delivered --> delivered: entrega restante
    delivered --> received: solicitante confirma con código
    received --> in_use
    in_use --> closed: conciliación en cero (Fase 6)
    draft --> cancelled
    pending --> cancelled
    approved --> cancelled: libera reservas
    rejected --> [*]
    closed --> [*]
    cancelled --> [*]
```

> Si el código actual ya usa nombres de estado distintos, **conserva los nombres existentes** y solo agrega los que falten (`correction_requested`, `in_use`, `closed`). Documenta el mapeo.

### 8.2 Reglas de la solicitud
- Obligatorio: proyecto, almacén de origen, al menos un ítem y **tarea vinculada** (o marcar "uso general del proyecto" con justificación escrita). Así el costo por tarea queda trazable.
- `cantidad aprobada ≤ cantidad solicitada`. El aprobador puede reducir, nunca aumentar.
- Solo se aprueba lo que hay disponible; la reserva descuenta de `available`, no de `on_hand`.
- El aprobador **≠** el solicitante, con permiso `material.approve` en el alcance del proyecto.
- Rechazo y corrección: motivo obligatorio.

### 8.3 Vale de salida y confirmación con código
Cada entrega genera un **vale de salida** numerado por organización y año (`VS-2026-000123`).

| Campo | Regla |
|---|---|
| `voucher_number` | secuencia por organización y año, sin huecos reutilizables |
| `delivered_by` | almacenero que entrega |
| `confirmation_code_hash` | guarda **hash**, no el código en claro; el código se muestra una sola vez al almacenero |
| `code_expires_at` | 72 horas; el almacenero puede regenerarlo (queda auditado) |
| `code_attempts` | máximo 5 intentos; luego se bloquea y exige regenerar |
| `received_by`, `received_at` | quien confirma; debe ser el solicitante o su delegado autorizado |
| `returnable_due_date` | obligatoria por ítem si el material es **retornable** |

- Vale imprimible (PDF/HTML de impresión) con ítems, cantidades, solicitante, almacenero y espacio de firma.
- Entrega parcial permitida: genera un vale por entrega.
- La entrega descuenta stock físico (`stock_movement` tipo `delivery_out`) y consume la reserva, todo en una transacción con `FOR UPDATE`.

### 8.4 Reservas vencidas
Reserva sin entregar en 7 días → alerta `reservation_stale`; el almacenero o el jefe pueden liberarla con motivo.

### Criterios de aceptación Fase 5
- [ ] El solicitante no puede aprobar su propia solicitud.
- [ ] No se puede aprobar más de lo solicitado ni reservar más de lo disponible (test de concurrencia con dos reservas simultáneas).
- [ ] Cada entrega genera vale con número único.
- [ ] Código erróneo 5 veces bloquea; código vencido exige regeneración; el código no se guarda en claro.
- [ ] Rechazo y corrección exigen motivo.
- [ ] Retornables exigen fecha de devolución.

---

## 9. Fase 6 — Devoluciones, consumo, conciliación y cierre

### 9.1 Regla de oro: la conciliación
Para cada ítem de una solicitud debe cumplirse:

```
entregado = consumido (verificado) + devuelto en buen estado (verificado)
          + merma/pérdida aprobada
```

Una solicitud **solo se cierra cuando la diferencia es cero** para todos sus ítems. Si no cuadra, la pantalla muestra "Pendiente de justificar: X unidades".

### 9.2 Informe de consumo
- Lo registra el solicitante, vinculado a la tarea, con cantidad por ítem y observación.
- Validación: `consumo + ya reportado ≤ entregado − devuelto`.
- **Verificación:** un supervisor (≠ quien reporta) aprueba o rechaza (motivo). Rechazado vuelve al solicitante.
- Estados: `pending_verification → verified | rejected`.

### 9.3 Devoluciones
**Flujo:** el solicitante registra la devolución → el almacenero verifica físicamente → recién ahí se mueve el stock.

```mermaid
stateDiagram-v2
    [*] --> registered: solicitante declara qué devuelve
    registered --> verified: almacenero confirma lo recibido
    registered --> rejected: almacenero rechaza (motivo)
    verified --> [*]
    rejected --> registered: solicitante corrige
```

- `material_returns` + ítems con `qty_declared`, `qty_received_good`, `qty_received_damaged`, `qty_missing`, `condition_notes`.
- Vale de devolución numerado (`VD-2026-000045`).
- **Buen estado** → vuelve al stock (`return_in`).
- **Dañado** → no entra al stock disponible; genera un **ajuste de baja pendiente de aprobación** (Fase 7) con foto de evidencia obligatoria.
- **Faltante** → queda como diferencia pendiente de justificar en la conciliación.
- Límite: `devolución ≤ entregado − consumido verificado − ya devuelto`.
- El verificador **≠** quien registró la devolución.

### 9.4 Herramientas y equipos retornables
- Se sabe **quién los tiene** (por vale de salida) y hasta cuándo.
- Vencida la fecha → alerta crítica `returnable_overdue`.
- Pérdida o daño → baja con motivo + evidencia + aprobación (Fase 7). No se pueden dar por "consumidos".

### 9.5 Cierre
- Cierre automático cuando la conciliación llega a cero y no hay verificaciones pendientes.
- Si no cuadra, el jefe puede cerrar con **diferencia justificada**: genera un ajuste de pérdida que requiere aprobación de un Administrador (≠ jefe que lo propone). Todo con motivo y auditoría.
- Una solicitud cerrada es de solo lectura.

### Criterios de aceptación Fase 6
- [ ] No se puede consumir ni devolver más de lo entregado.
- [ ] Devolución solo mueve stock tras verificación del almacenero.
- [ ] Material dañado no vuelve al stock disponible.
- [ ] Solicitud con diferencia no se cierra sin justificación aprobada.
- [ ] Retornable vencido genera alerta y aparece en el reporte de retornables pendientes.
- [ ] Verificador ≠ registrante en consumo y devolución (tests).

---

## 10. Fase 7 — Ajustes de inventario y traslados

### 10.1 Ajustes (`inventory_adjustments` + `inventory_adjustment_items`)
| Campo | Regla |
|---|---|
| `reason` | `physical_count`, `damage`, `loss`, `expiry`, `error_correction`, `return_damage` |
| `qty_delta` | positivo o negativo; no puede dejar el stock negativo |
| `evidence_file_path` | **obligatoria** para `damage`, `loss`, `expiry` |
| `status` | `pending → approved | rejected` |
| Aprobador | `material.adjust_approve`, **≠** quien registra |

Al aprobar: genera `stock_movements` tipo `adjustment` y auditoría. Rechazo con motivo. Un ajuste aprobado no se edita.

### 10.2 Traslados entre almacenes (`warehouse_transfers`)
Para que el stock **nunca "desaparezca"** en el camino existe el estado **en tránsito**:

```mermaid
stateDiagram-v2
    [*] --> requested
    requested --> approved: aprueba (≠ solicitante)
    requested --> rejected: motivo
    approved --> in_transit: almacén origen despacha (sale de origen)
    in_transit --> received: almacén destino confirma cantidades (entra a destino)
    received --> closed: sin diferencias
    received --> with_discrepancy: cantidades distintas → ajuste a aprobar
```

- El stock en tránsito no está disponible en ninguno de los dos almacenes.
- El traslado también lleva número (`TR-2026-000010`) y vale imprimible.

### Criterios de aceptación Fase 7
- [ ] Ajustes con pérdida/daño/vencimiento no se pueden enviar sin evidencia.
- [ ] El aprobador es distinto del registrante.
- [ ] Un traslado en tránsito descuenta de origen y no suma en destino hasta la recepción.
- [ ] Diferencias en recepción generan ajuste pendiente de aprobación.

---

## 11. Fase 8 — Presupuesto y ampliaciones

### 11.1 Definiciones (usar siempre las mismas en toda la UI y reportes)
| Concepto | Cálculo |
|---|---|
| **Autorizado** | Presupuesto vigente del proyecto |
| **Ejecutado** | Σ compras **aprobadas** asignadas al proyecto (menos anulaciones) |
| **Disponible** | Autorizado − Ejecutado |
| **Comprometido** (informativo) | Valor de solicitudes aprobadas aún no entregadas |
| **Entregado a obra** (informativo) | Valor de materiales entregados a tareas; **no suma al ejecutado** |

### 11.2 Historial de presupuesto
No se edita el presupuesto "en silencio". Cada cambio es un registro en `project_budget_history(project_id, previous_amount, new_amount, reason, budget_request_id, changed_by, created_at)` append-only.

### 11.3 Solicitud de ampliación (`budget_requests`)
- Campos: monto solicitado, justificación (obligatoria), **documento de respaldo obligatorio** (cotización, informe técnico o similar), `purchase_id` opcional si nace de una compra bloqueada.
- Estados: `pending → approved | rejected`; rechazo con motivo.
- Aprobador: permiso `project.manage_budget` en el alcance, **≠** solicitante.
- Al aprobar: actualiza el autorizado, escribe en el historial y, si hay `purchase_id`, devuelve esa compra a `pending_verification` y avisa al verificador.

### 11.4 Alertas de presupuesto
Se disparan al 80 %, 90 % y 100 % del autorizado (regla `budget_threshold`).

### Criterios de aceptación Fase 8
- [ ] Cada cambio de presupuesto deja registro en el historial con motivo.
- [ ] Ampliación sin documento de respaldo no se puede enviar.
- [ ] Aprobar una ampliación vinculada reactiva la compra bloqueada.
- [ ] Ejecutado no se duplica al entregar materiales a tareas.

---

## 12. Fase 9 — Documentos y reportes

### 12.1 Documentos
- Se mantiene el repositorio privado, el versionado y el circuito (*pendiente de revisión / aprobado / corrección solicitada*).
- Agregar: `category` (`contrato`, `plano`, `informe`, `acta`, `cotizacion`, `otro`), vínculo opcional a `project_id` y `task_id`, y `expires_at` opcional (alimenta la alerta `document_expiring`).
- El revisor **≠** quien subió la versión; corrección y rechazo con motivo.
- Los comprobantes de compra viven en su bucket propio, pero se **enlazan** desde el detalle de la compra y del proyecto.

### 12.2 Reportes
Conserva los 6 reportes actuales y agrega:

| Reporte nuevo | Contenido |
|---|---|
| Cronograma y atrasos | Tareas vencidas, por vencer y proyectos atrasados |
| Carga por responsable | Tareas abiertas, vencidas y avance por persona |
| Compras con comprobante | Listado auditable: proveedor, tipo/serie/número, monto, verificador, estado |
| Compras sin comprobante (históricas) | Las marcadas `legacy_without_voucher` |
| Conciliación de materiales | Por solicitud: entregado, consumido, devuelto, merma, diferencia |
| Retornables pendientes | Quién tiene qué y desde cuándo, vencidos primero |
| Auditoría de aprobaciones | Aprobaciones y rechazos con actor, fecha y motivo |

Reglas: filtros por proyecto y rango de fechas; respetan RLS y permisos; exportación CSV con la **protección contra inyección de fórmulas ya existente** (`=`, `+`, `-`, `@`).

### Criterios de aceptación Fase 9
- [ ] Documentos con vencimiento disparan alerta.
- [ ] Los 7 reportes nuevos existen, filtran y exportan sin romper la sanitización CSV.
- [ ] Un usuario no ve reportes de proyectos fuera de su alcance.

---

## 13. Matriz resumen de verificaciones (quién crea / quién verifica)

| Entidad | Crea | Verifica / aprueba | Debe ser distinto | Motivo obligatorio en… | Respaldo obligatorio |
|---|---|---|---|---|---|
| Entrega de tarea | Responsable | Supervisor | Sí | Rechazo, ajuste de % | Evidencia (si `requires_evidence`) |
| Compra | Almacenero | Jefe / Administrador | Sí | Rechazo, corrección, anulación | **Comprobante** |
| Solicitud de materiales | Colaborador | Jefe de proyecto | Sí | Rechazo, corrección, reducción | Tarea vinculada o justificación |
| Entrega de almacén (vale) | Almacenero | Solicitante (código) | — | Regeneración de código | Vale numerado |
| Informe de consumo | Solicitante | Supervisor | Sí | Rechazo | Tarea vinculada |
| Devolución | Solicitante | Almacenero | Sí | Rechazo, daño | Foto si hay daño |
| Ajuste de inventario | Almacenero | Administrador / Jefe | Sí | Rechazo | Evidencia en daño/pérdida/vencimiento |
| Traslado | Almacenero | Aprobador ≠ solicitante; recibe almacén destino | Sí | Rechazo, diferencias | Vale de traslado |
| Ampliación de presupuesto | Jefe / Residente | Administrador | Sí | Rechazo | **Documento de respaldo** |
| Documento | Autor | Revisor | Sí | Corrección, rechazo | — |

---

## 14. Estados de referencia (resumen)

| Entidad | Estados |
|---|---|
| Tarea | `pending`, `in_progress`, `in_review`, `needs_changes`, `completed`, `cancelled` |
| Compra | `draft`, `pending_verification`, `correction_requested`, `blocked_budget`, `approved`, `rejected`, `cancelled` |
| Solicitud | `draft`, `pending`, `correction_requested`, `approved`, `reserved`, `partially_delivered`, `delivered`, `received`, `in_use`, `closed`, `rejected`, `cancelled` |
| Consumo | `pending_verification`, `verified`, `rejected` |
| Devolución | `registered`, `verified`, `rejected` |
| Ajuste | `pending`, `approved`, `rejected` |
| Traslado | `requested`, `approved`, `in_transit`, `received`, `with_discrepancy`, `closed`, `rejected` |
| Ampliación de presupuesto | `pending`, `approved`, `rejected` |

Cada transición válida debe estar definida **una sola vez** en la capa de dominio (`src/features/*/domain`) como tabla de transiciones permitidas, y replicada en la RPC SQL correspondiente. Un test debe verificar que ambas coinciden.

---

## 15. Pruebas requeridas (con `pglite` y `tsx --test`)

Agrega suites nuevas en `tests/` sin romper las 28 existentes:

| Archivo sugerido | Debe probar |
|---|---|
| `audit-events.test.ts` | Append-only; cada transición deja evento con actor y motivo |
| `task-progress.test.ts` | Avance solo por aprobación; Kanban no permite `completed`; SoD en revisión; ponderación del proyecto |
| `alerts.test.ts` | Cada regla dispara y no dispara correctamente; alcance por rol; silenciar |
| `pending-actions.test.ts` | Cada rol ve solo lo accionable; nunca lo propio |
| `purchase-voucher.test.ts` | Sin comprobante no avanza; duplicados por número y por hash; SoD; aprobación única bajo concurrencia; anulación con contra-movimiento; bloqueo por presupuesto |
| `material-request-flow.test.ts` | Reserva concurrente, SoD, reducción de cantidades, vale numerado, código con hash/expiración/intentos |
| `material-return-usage.test.ts` | Límites de devolución/consumo, verificación de almacén, dañado fuera del stock, conciliación y cierre |
| `inventory-adjustments.test.ts` | Evidencia obligatoria, SoD, stock nunca negativo, traslado en tránsito |
| `budget-history.test.ts` | Historial, respaldo obligatorio, reactivación de compra bloqueada, sin doble conteo |
| `roles-templates.test.ts` | Las 5 plantillas otorgan exactamente los permisos de la matriz |
| `reports-new.test.ts` | Nuevos reportes, filtros y sanitización CSV |

Toda prueba de seguridad debe intentar **saltarse la regla desde el cliente** (UPDATE directo, rol equivocado, usuario de otra organización) y comprobar que la base de datos lo impide.

---

## 16. Qué NO hacer

- No editar migraciones antiguas ni borrar tablas o columnas existentes.
- No confiar en la UI para permisos ni para reglas de negocio: todo se valida en la BD.
- No guardar códigos de confirmación en texto plano.
- No permitir `UPDATE` directo de `tasks.progress`, `stock_movements`, `audit_events` ni de compras aprobadas.
- No usar `localStorage` para datos de negocio (solo preferencias de apariencia, como hoy).
- No agregar librerías pesadas de Gantt, UI o estado.
- No mostrar claves, hashes ni secretos en logs o mensajes de error.
- No mezclar en una misma pantalla "pendientes" de tipos distintos fuera de `/pendientes`.
- No implementar "mejoras futuras" no listadas aquí (aprobación multinivel por montos, órdenes de compra a proveedor, notificaciones por correo/WhatsApp). Déjalas anotadas en `DECISIONES_REORGANIZACION.md`.

---

## 17. Definición de terminado (DoD) global

- [ ] `npm run typecheck`, `npm test` y `npm run build` pasan sin errores.
- [ ] Las 28 suites previas y las suites nuevas pasan.
- [ ] Todas las tablas nuevas tienen RLS y políticas probadas.
- [ ] Cada transición de estado queda en `audit_events`.
- [ ] No existe ninguna forma de ingresar stock o costo sin comprobante verificado.
- [ ] No existe ninguna aprobación en la que quien crea pueda aprobar.
- [ ] Cada rechazo, corrección y anulación exige motivo.
- [ ] Una solicitud de materiales no se cierra con diferencia sin justificar.
- [ ] El menú nuevo está activo y las rutas viejas redirigen.
- [ ] Documentación actualizada: `docs/arquitectura.md`, `docs/flujo-materiales.md`, `docs/modelo-permisos.md`, `docs/INVENTARIO_ACTUAL.md`, `docs/DECISIONES_REORGANIZACION.md`.
- [ ] `DOCUMENTACION_SISTEMA_NEXO.md` actualizado con los flujos nuevos.

---

## 18. Flujo de materiales completo (visión de conjunto)

```mermaid
flowchart TD
    A["Compra registrada<br/>+ COMPROBANTE"] --> B{"Verificación<br/>(≠ registrante)"}
    B -->|Rechaza / corrige| A
    B -->|Presupuesto insuficiente| BB["Ampliación de presupuesto<br/>+ respaldo"] --> B
    B -->|Aprueba| C["Stock + costo del proyecto"]
    C --> D["Solicitud de materiales<br/>(tarea vinculada)"]
    D --> E{"Aprobación<br/>(≠ solicitante)"}
    E -->|Rechaza / corrige| D
    E -->|Aprueba| F["Reserva de stock"]
    F --> G["Entrega con VALE DE SALIDA<br/>+ código hasheado"]
    G --> H["Solicitante confirma recepción"]
    H --> I["Uso en obra"]
    I --> J["Informe de consumo<br/>verificado por supervisor"]
    I --> K["Devolución<br/>verificada por almacén"]
    K -->|Buen estado| C
    K -->|Dañado / faltante| L["Ajuste de baja<br/>+ evidencia + aprobación"]
    J --> M{"¿Entregado = consumido<br/>+ devuelto + merma aprobada?"}
    K --> M
    L --> M
    M -->|Sí| N["Solicitud CERRADA"]
    M -->|No| O["Pendiente de justificar"] --> M
```

---

### Orden de ejecución recomendado para Antigravity

1. Fase 0 → 1 → 2 → 3 (el núcleo de proyectos, tareas y alertas queda sólido primero).
2. Fase 4 → 5 → 6 → 7 → 8 (materiales, cada fase sobre la anterior).
3. Fase 9 → 10 (documentos, reportes y cierre).

Al terminar cada fase, deja un resumen breve en `docs/DECISIONES_REORGANIZACION.md`: qué se hizo, qué difería del plan y por qué, y qué quedó pendiente.
