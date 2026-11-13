# Documentación Completa del Sistema NEXO
## Sistema de Información para la Gestión Empresarial y Control de Proyectos

---

## 1. Resumen Ejecutivo y Propósito del Sistema

**Nexo** es una plataforma integral de gestión empresarial (*Enterprise Project & Resource Management System*) diseñada especialmente para empresas de ingeniería, construcción, consultoría y servicios. Su propósito central es coordinar y auditar todo el ciclo de vida de los proyectos:

* **Planificación y Control**: Objetivos, presupuestos, fechas, áreas funcionales y asignación de responsables.
* **Supervisión de Campo y Calidad**: Tablero de tareas, entregas de avances con evidencias multimedia, asistente de revisión automática y actas de inspección física en obra.
* **Cadena de Suministros y Logística**: Catálogo de materiales (consumibles y retornables), múltiples almacenes, importación masiva desde Excel, kardex físico/valorizado en tiempo real y flujo completo de solicitudes con código de confirmación.
* **Gestión Financiera de Materiales**: Control estricto de inversión vs. presupuesto asignado al proyecto, aprobaciones de compras y solicitudes de ampliación presupuestal.
* **Gobierno Documental**: Biblioteca de documentos restringidos con control de versiones y circuitos de aprobación/corrección.
* **Modelado de Procesos**: Visor interactivo y exportador de diagramas de actividad con Mermaid.
* **Seguridad Multi-inquilino (Multi-tenant) y RBAC**: Soporte para múltiples organizaciones aisladas, roles jerárquicos y alcances por organización, área o proyecto.

---

## 2. Arquitectura de Software y Patrones de Diseño

El sistema está construido bajo el patrón de **Monolito Modular** con principios de **Clean Architecture** (Arquitectura Limpia) y separación estricta de responsabilidades:

```
┌──────────────────────────────────────────────────────────────┐
│                    CAPA DE PRESENTACIÓN                      │
│   Next.js 16 App Router (Rutas, Server Components, CSS)     │
└──────────────────────────────┬───────────────────────────────┘
                               │
┌──────────────────────────────▼───────────────────────────────┐
│                    CAPA DE APLICACIÓN                        │
│   Server Actions (`use server`), Gestión de Sesión, Outbox   │
└──────────────────────────────┬───────────────────────────────┘
                               │
┌──────────────────────────────▼───────────────────────────────┐
│                     CAPA DE DOMINIO                          │
│   Reglas puras, Máquinas de estados, Validaciones, Tipos     │
└──────────────────────────────┬───────────────────────────────┘
                               │
┌──────────────────────────────▼───────────────────────────────┐
│                  CAPA DE INFRAESTRUCTURA                     │
│   Supabase SSR, Clientes Admin/Anon, Consultas DB, Storage   │
└──────────────────────────────┬───────────────────────────────┘
                               │
┌──────────────────────────────▼───────────────────────────────┐
│               BASE DE DATOS Y TRANSACCIONES                  │
│    PostgreSQL + RLS (Políticas) + Procedimientos PL/pgSQL    │
└──────────────────────────────────────────────────────────────┘
```

### Principios Arquitectónicos Clave:
1. **Server-First con React Server Components (RSC)**: Los datos iniciales se resuelven en el servidor de forma segura con cookies de sesión autenticadas.
2. **Deduplicación de Consultas (`React.cache`)**: Las llamadas a la base de datos dentro del mismo ciclo de renderizado (layout y páginas) están memorizadas para evitar consultas SQL redundantes.
3. **Transaccionalidad en Base de Datos**: Las operaciones críticas (reserva de inventario, consumo, kardex, ampliación de presupuesto) se ejecutan mediante funciones almacenadas (`RPC`) en PostgreSQL con bloqueo de filas (`SELECT FOR UPDATE`), garantizando consistencia ACID e impidiendo condiciones de carrera.
4. **Seguridad en Profundidad (Defense in Depth)**:
   - Capa 1: Validación de permisos en TypeScript mediante `hasGrant()`.
   - Capa 2: Políticas RLS (*Row Level Security*) aplicadas automáticamente a nivel de fila en PostgreSQL.
   - Capa 3: Verificación de roles en las funciones almacenadas de Supabase.

---

## 3. Stack Tecnológico Completo (Lo que utiliza)

### Frontend & Framework
* **Next.js 16.4.3**: Framework fullstack con App Router, Server Actions, Server Components y optimización de assets.
* **React 19.0.0 & React-DOM 19**: Biblioteca UI moderna utilizando hooks de última generación (`useTransition`, `useMemo`, `useCallback`, `useContext`, `useId`).
* **TypeScript 5.9.0**: Tipado estricto en todo el código base para prevenir errores en tiempo de compilación.
* **CSS Nativo Modularizado y Accesible**:
  - `globals.css`: Sistema de diseño global con variables CSS, animaciones Shimmer, TopBar de progreso y Skeleton Loaders.
  - `appearance.css`: Motor de personalización (tema claro, oscuro, sistema, acentos azul/verde/violeta, densidades y tamaños de fuente).
  - `calendar.css`: Cuadrícula responsiva para el calendario de entregas de tareas.
  - `organizations.css`: Estilos para gestión de organizaciones y superadministrador.
  - Compatibilidad completa con `prefers-reduced-motion` para accesibilidad motriz/visual.

### Backend, Base de Datos y Almacenamiento
* **Supabase (`@supabase/supabase-js` v2.0 & `@supabase/ssr` v0.8.0)**:
  - **Auth**: Autenticación segura mediante cookies `httpOnly`, soporte para administración de cuentas de usuario mediante API de administración (`createAdminClient`).
  - **PostgreSQL 15+**: Motor relacional robusto con 22 migraciones SQL estructuradas.
  - **Row Level Security (RLS)**: Aislamiento estricto de datos por usuario, miembro, proyecto y organización.
  - **Supabase Storage**: Buckets privados con generación de URLs firmadas temporales (`signedUrl`):
    - `restricted-documents`: Archivos de proyecto (Word, Excel, PDF, imágenes).
    - `task-evidence`: Evidencias de tareas de campo (fotos, videos, informes).

### Librerías Especializadas
* **`exceljs` (^4.4.0)**:
  - Lectura, procesamiento y validación de plantillas Excel XLSX.
  - Mapeo automático de columnas con sinónimos en español para importación masiva de materiales.
  - Detección de duplicados, cantidades y precios con hasta 4 decimales.
* **`mermaid` (^12.1.0)**:
  - Motor de renderizado dinámico de diagramas UML y de actividades.
  - Generación de SVG interactivo en el cliente con zoom, navegación por teclado y descarga directa en formato `.svg`.
* **`server-only` (^0.0.1)**:
  - Salvaguarda que impide que código con secretos o llamadas directas de servidor se filtre al bundle del cliente.

### Entorno de Pruebas y Desarrollo
* **`@electric-sql/pglite` (^0.5.8)**:
  - PostgreSQL ligero embebido en WebAssembly/Node.js para ejecutar pruebas de integración rápidas e independientes sin requerir un servidor remoto de Supabase.
* **`tsx` (^4.20.0)**: Ejecutor de TypeScript moderno para ejecutar la suite de pruebas unitarias (`tsx --test tests/*.test.ts`).

---

## 4. Estructura de Directorios del Proyecto

```
├── .next/                               # Artefactos de compilación de Next.js
├── docs/                                # Documentación de diseño, flujos y arquitectura
│   ├── arquitectura.md                  # Especificación de arquitectura y decisiones
│   ├── flujo-materiales.md              # Diagrama de estados y transiciones de materiales
│   ├── modelo-permisos.md               # Matriz de permisos RBAC
│   └── ...                              # Guías operativas y capturas de referencia
├── public/                              # Archivos estáticos y plantillas descargables
│   └── plantilla-materiales-nexo.xlsx   # Plantilla oficial de importación de materiales
├── src/
│   ├── app/                             # Rutas de Next.js App Router
│   │   ├── (auth)/iniciar-sesion/       # Pantalla de inicio de sesión
│   │   ├── (dashboard)/                 # Rutas protegidas bajo el layout principal
│   │   │   ├── layout.tsx               # AppShell, Proveedor de selección y carga de datos
│   │   │   ├── loading.tsx              # Skeleton Shimmer de alto rendimiento
│   │   │   ├── page.tsx                 # Módulo: Resumen general
│   │   │   ├── proyectos/page.tsx       # Módulo: Proyectos
│   │   │   ├── tareas/page.tsx          # Módulo: Tareas y entregas
│   │   │   ├── materiales/page.tsx      # Módulo: Catálogo, almacenes, presupuesto y kardex
│   │   │   ├── solicitudes/page.tsx     # Módulo: Pedidos de materiales
│   │   │   ├── aprobaciones/page.tsx    # Módulo: Bandeja de aprobaciones
│   │   │   ├── documentos/page.tsx      # Módulo: Biblioteca documental
│   │   │   ├── diagramas/page.tsx       # Módulo: Visor de diagramas Mermaid
│   │   │   ├── reportes/page.tsx        # Módulo: Reportes analíticos y exportación
│   │   │   ├── administracion/page.tsx  # Módulo: Usuarios, equipos, roles y permisos
│   │   │   ├── perfil/page.tsx          # Módulo: Perfil personal del usuario
│   │   │   └── sistema/page.tsx         # Módulo: Superadministrador de Nexo
│   │   ├── vista-previa/page.tsx        # Modo demostración sin conexión a Supabase
│   │   ├── globals.css                  # Estilos globales y temas
│   │   ├── appearance.css               # Personalización de apariencia
│   │   ├── calendar.css                 # Estilos del calendario de tareas
│   │   └── layout.tsx                   # Layout raíz HTML con inyección de tema
│   ├── components/
│   │   ├── layout/app-shell.tsx         # Barra lateral de navegación, marca y menús
│   │   └── shared/                      # Iconos SVG nativos y listas compartidas
│   ├── features/                        # Módulos de negocio (Clean Architecture)
│   │   ├── administration/              # Gestión de usuarios, asignación de equipo y roles
│   │   ├── appearance/                  # Preferencias de tema, densidad y accesibilidad
│   │   ├── auth/                        # Sesión de usuario, login y logout
│   │   ├── documents/                   # Repositorio de documentos privados y versiones
│   │   ├── materials/                   # Lógica de almacenes, importador Excel, Kardex y presupuesto
│   │   ├── profile/                     # Actualización de perfil del usuario
│   │   ├── reports/                     # Generación y exportación de reportes
│   │   ├── tasks/                       # Entregas, supervisión, revisión automática y acta de campo
│   │   ├── workspace/                   # Agregador del espacio de trabajo, mutaciones y modales
│   │   └── shared/                      # Catálogo común de módulos del sistema
│   └── lib/
│       └── supabase/                    # Adaptadores de conexión Supabase (Server, Client, Admin)
├── supabase/
│   ├── migrations/                      # Migraciones versionadas en orden cronológico
│   └── *.sql                            # Scripts SQL de instalación, procedimientos y semillas
└── tests/                               # Suite de 28 pruebas unitarias e integración (pglite)
```

---

## 5. Modelo de Datos y Seguridad (Supabase / PostgreSQL)

La base de datos cuenta con más de **30 tablas relacionales** organizadas para garantizar trazabilidad e integridad referencial:

### Tablas Principales
| Tabla | Descripción |
|---|---|
| `organizations` | Empresas/Entidades aisladas registradas en el sistema. |
| `organization_members` | Vínculo entre un usuario autenticado y una organización con estado activo/inactivo. |
| `areas` | Divisiones funcionales o departamentos de la organización. |
| `projects` | Proyectos con fechas estimadas, prioridad, estado y presupuesto inicial. |
| `project_members` | Integrantes asignados a un proyecto con indicador de Residente/Jefe. |
| `tasks` | Tareas de trabajo vinculadas a proyectos, con porcentaje de avance, fechas y criterios. |
| `task_assignees` | Asignaciones de miembros a tareas (responsable o colaborador). |
| `task_submissions` | Entregas de trabajo enviadas por los colaboradores con % solicitado y observaciones. |
| `task_evidence` | Archivos adjuntos vinculados a una entrega de tarea en Supabase Storage. |
| `task_reviewers` | Usuarios con rol asignado para aprobar o revisar entregas de tareas. |
| `materials` | Catálogo de materiales con SKU único, tipo (consumible/retornable) y stock mínimo. |
| `warehouses` | Almacenes físicos de la organización o específicos de cada proyecto. |
| `inventory_availability` | Vista/tabla calculada con stock físico (`on_hand`), reservado y disponible. |
| `stock_movements` | Historial inmutable de movimientos de almacén (entradas, salidas, reservas, devoluciones). |
| `material_requests` | Cabecera de solicitudes de pedido de materiales. |
| `material_request_items` | Ítems solicitados con cantidad requerida, aprobada, reservada y entregada. |
| `material_deliveries` | Entregas de almacén con código de confirmación y firma de recepción. |
| `material_returns` | Devoluciones de excedentes o equipos retornables al almacén. |
| `material_usage_reports` | Informes de consumo real de materiales en la tarea/obra. |
| `project_material_costs` | Historial de gastos de inversión de compras que afectan el presupuesto del proyecto. |
| `budget_requests` | Solicitudes formales de ampliación presupuestal del proyecto. |
| `documents` & `document_versions` | Repositorio de documentos privados con historial de versiones físicas. |
| `activity_diagrams` | Diagramas de proceso almacenados en texto Mermaid con versión. |
| `roles`, `permissions`, `role_permissions`, `member_role_assignments` | Motor RBAC completo. |

### Matriz de Permisos (RBAC) y Alcances
Los permisos se estructuran jerárquicamente en tres niveles de alcance (`scope`):
1. **Organización (`organization`)**: Aplica a toda la empresa (Administrador, Gerente).
2. **Área (`area`)**: Aplica a todos los proyectos de una gerencia o área específica.
3. **Proyecto (`project`)**: Aplica únicamente al proyecto donde se asignó el rol (Jefe de Proyecto, Residente).

**Códigos de Permiso Clave:**
- `project.create`, `project.manage`, `project.view`, `project.manage_budget`
- `task.create`, `task.manage`, `task.view`, `task.review`
- `material.view`, `material.manage_catalog`, `material.manage_stock`, `material.request`, `material.approve`
- `document.view`, `document.manage`, `document.review`
- `report.view`, `audit.view`, `access.manage`, `user.invite`, `organization.manage`

---

## 6. Módulos y Funcionalidades Detalladas (Todo lo que tiene)

### 1. Resumen (Dashboard)
* Indicadores clave de rendimiento (KPIs): proyectos activos, tasa de finalización de tareas, solicitudes pendientes de aprobación y alertas de stock bajo.
* **Bandeja de Revisiones Rápidas (`ReviewQueue`)**: Notifica a supervisores si hay entregas de tareas esperando evaluación.
* Gráfico tipo dona con distribución de tareas por estado.
* Lista de próximas tareas por vencer y accesos directos a los proyectos principales.

### 2. Proyectos
* Creación y edición de proyectos con presupuesto, moneda, código, área y fechas estimadas.
* Visualización en tarjetas con barra de progreso ponderada, jefe asignado y presupuesto consumido.
* Integración con áreas organizacionales para clasificar proyectos por departamento.

### 3. Tareas, Supervisión y Calidad
* **Modos de visualización**:
  * **Tarjetas y Tablero Kanban**: Columnas por estado (`pending`, `in_progress`, `in_review`, `needs_changes`, `completed`, `cancelled`). Arrastre y cambio de estado directo.
  * **Calendario Mensual Interactivo (`TaskCalendar`)**: Agrupación visual por fecha límite con zona horaria peruana (`America/Lima`) y navegación mes a mes.
* **Flujo de Entrega y Supervisión (`TaskDelivery`)**:
  * El responsable reporta avance indicando % solicitado y observaciones.
  * Carga de evidencias en formatos JPG, PNG, WEBP, PDF y MP4 (hasta 50 MB por archivo).
* **Asistente de Revisión Automática (`automaticReview`)**:
  * Analiza la descripción contrastándola contra los criterios de aceptación guardados.
  * Filtra palabras vacías (*stopwords*) y normaliza acentos.
  * Detecta incoherencias en porcentajes o archivos fuera de formato para alertar al supervisor antes de emitir un veredicto.
* **Acta de Inspección de Campo (`FieldInspectionSheet`)**:
  * Hoja técnica para supervisores y residentes de obra.
  * Permite evaluar in-situ cada tarea (Conforme, Observado, No ejecutado), calcular conformidad global y generar un acta con firmas lista para imprimir o archivar.

### 4. Materiales, Presupuesto y Kardex
* **Catálogo y Disponibilidad**: Consulta de existencias físicas, reservas comprometidas y stock libre para solicitar por almacén.
* **Registro de Compras / Ingresos**: Modal para sumar stock registrando el costo histórico unitario. Emplea un *token criptográfico SHA-256* para evitar duplicidades por doble clic.
* **Importador Masivo de Excel (`MaterialImport`)**:
  * Detecta automáticamente las columnas en archivos `.xlsx` (`Código`, `Material`, `Unidad`, `Cantidad`, `Precio`, `Stock Mínimo`, `Tipo`).
  * Valida hasta 1,000 registros por tanda y rechaza SKUs duplicados.
* **Presupuesto y Balance Financiero (`ProjectBudget`)**:
  * Control del presupuesto total autorizado vs. compras registradas.
  * Las entregas de materiales a las cuadrillas no duplican el gasto financiero.
  * Flujo de solicitud y aprobación de ampliaciones presupuestales.
* **Kardex de Movimientos (`MaterialKardex`)**:
  * Auditoría completa del saldo acumulado y reservas tras cada transacción.

### 5. Solicitudes de Materiales
* Flujo guiado de pedido seleccionando ítems del catálogo con cálculo automático de importes.
* Separación de funciones (SoD): Quien crea el pedido no puede auto-aprobarse la solicitud.
* Entrega en almacén con generación de un código seguro que el solicitante debe ingresar para confirmar la recepción física.
* Registro de devoluciones y reportes de consumo para el cierre definitivo de la solicitud.

### 6. Aprobaciones
* Centro unificado de control donde jefes y administradores validan solicitudes de compra y entregas.
* Al rechazar o pedir correcciones, el sistema exige obligatoriamente una justificación técnica.

### 7. Documentos Privados
* Repositorio con permisos granulares: se puede otorgar acceso a personas específicas, a toda un área o a los aprobadores de materiales.
* Versionado continuo: Cada nueva carga conserva el historial anterior sin sobreescribir.
* Circuito de revisión con estados: *Pendiente de revisión*, *Aprobado* o *Corrección solicitada*.

### 8. Diagramas de Actividades
* Modelador basado en **Mermaid.js**.
* Vista gráfica con nodos clickeables para resaltar etapas del proceso y vista de código fuente Mermaid.
* Botón de descarga directa del diagrama en archivo vectorial `.svg`.

### 9. Reportes y Analítica
* Generación de seis tipos de reportes:
  1. *Inversión de materiales* (afectación presupuestal).
  2. *Movimientos de inventario* (entradas/salidas).
  3. *Costos entregados por solicitud*.
  4. *Avance y situación de tareas*.
  5. *Existencias valorizadas en almacenes*.
  6. *Historial de solicitudes*.
* Filtro por rango de fechas y proyectos.
* Exportación a CSV protegido contra inyección de fórmulas de hojas de cálculo (`=`, `+`, `-`, `@`).

### 10. Administración y Equipo
* Gestión de miembros y cargos en la organización.
* Registro de usuarios mediante correo y contraseña usando Supabase Auth Admin.
* Asignación de colaboradores a proyectos y delegación del rol de Jefe de Proyecto.
* Configuración de roles personalizados y asignación de alcances específicos.
* **Consola de Superadministrador (`/sistema`)**: Creación de nuevas organizaciones y asignación de administradores globales.

### 11. Apariencia y Accesibilidad
* Modal accesible para alternar temas (Claro, Oscuro, Sistema), colores de realce (Azul, Verde, Violeta), densidades de pantalla y tamaños de tipografía.
* Estado persistente en `localStorage` con inyección temprana en el `<head>` para evitar parpadeos visuales (FOUC).

---

## 7. Flujos de Negocio Principales (Cómo funciona paso a paso)

### Flujo A: Ciclo de Vida de una Tarea y Control de Calidad
```mermaid
flowchart TD
    A["1. Crear Tarea en Proyecto"] --> B["2. Asignar Responsable y Criterios"]
    B --> C["3. En Progreso"]
    C --> D["4. Colaborador envía Entrega con Fotos/PDFs"]
    D --> E["5. Tarea pasa a Estado 'En Revisión'"]
    E --> F{"6. Asistente Automático analiza palabras y evidencias"}
    F --> G["7. Supervisor revisa en Cola de Revisiones"]
    G -->|Requiere Cambios| H["Estado 'Necesita Cambios' (Vuelve a paso 3)"]
    G -->|Conforme| I["8. Tarea 'Completada' y Avance consolidado"]
    I --> J["9. Emisión de Acta de Inspección de Campo"]
```

### Flujo B: Cadena de Suministro de Materiales
```mermaid
flowchart TD
    M1["1. Colaborador crea Solicitud de Materiales (Borrador)"] --> M2["2. Envío a Aprobación (Pendiente)"]
    M2 --> M3{"3. Jefe aprueba la solicitud"}
    M3 -->|Rechazado| M4["Fin con Justificación"]
    M3 -->|Aprobado| M5["4. Almacén Reserva el Stock Físico"]
    M5 --> M6["5. Almacén registra Entrega y emite Código"]
    M6 --> M7["6. Solicitante ingresa Código y Confirma Recepción"]
    M7 --> M8["7. Cuadrilla ejecuta la tarea"]
    M8 --> M9["8. Reporte de Consumo Real y Devolución de Sobrantes"]
    M9 --> M10["9. Cierre Definitivo de la Solicitud"]
```

### Flujo C: Control Presupuestal de Compras
```mermaid
flowchart TD
    B1["1. Definir Presupuesto Base del Proyecto"] --> B2["2. Registro de Compra / Importación Excel"]
    B2 --> B3{"¿Saldo Disponible Suficiente?"}
    B3 -->|Sí| B4["Actualiza Stock e incrementa Inversión del Proyecto"]
    B3 -->|No| B5["Operación Bloqueada por Déficit Presupuestal"]
    B5 --> B6["3. Residente solicita Ampliación Presupuestal"]
    B6 --> B7{"4. Administrador evalúa ampliación"}
    B7 -->|Aprobada| B8["Se eleva el Presupuesto Autorizado y se libera la compra"]
    B7 -->|Rechazada| B9["Se cancela la compra"]
```

---

## 8. Pruebas Automatizadas y Aseguramiento de Calidad

El proyecto dispone de un banco de pruebas exhaustivo ejecutado mediante `tsx --test` sobre `PGlite` en memoria:

* **39 suites de pruebas automatizadas pasando al 100%**:
  - `interface-workflows.test.ts`: Validación de PostgreSQL embebido (`pglite`), permisos, aprobación, reservas y transacciones atómicas.
  - `material-flow.test.ts`: Flujo completo de entrega parcial, recepción con código, reporte de consumo, devoluciones y kardex.
  - `material-investment.test.ts`: Comprobación de que las compras consumen presupuesto y las entregas a tareas no duplican costos.
  - `material-import.test.ts`: Mapeo inteligente de cabeceras en español, límites de 1,000 filas y precisión de 4 decimales.
  - `automatic-review.test.ts`: Detección de palabras clave contra criterios, tolerancia a acentos y revisión de tamaño de adjuntos.
  - `document-access.test.ts`: Acceso restringido por destinatarios y control estricto de versiones.
  - `workspace-selection.test.ts`: Persistencia de selección de proyectos y tolerancia a configuraciones dañadas.
  - `report-rows.test.ts` & `common-areas.test.ts`: Cálculo de métricas y sanitización de CSV frente a ataques de inyección.
  - `audit-events.test.ts`: Verificación de tabla append-only, inmutabilidad y registro de transiciones de estado.
  - `roles-templates.test.ts`: 5 plantillas predefinidas de rol y control del interruptor `materials_enabled`.
  - `task-progress.test.ts`: Responsable único, avance por supervisor, Kanban seguro, SoD y ponderación del proyecto.
  - `alerts.test.ts`: Motor de 8 reglas de alertas tempranas con umbrales calculados y silenciamiento (`snooze`).
  - `pending-actions.test.ts`: Bandeja unificada de pendientes con SoD y aislamiento por rol.
  - `purchase-voucher.test.ts`: Comprobantes tributarios obligatorios, anti-duplicados por serie/número y hash SHA-256, SoD, retención por déficit presupuestal y anulación compensatoria.
  - `material-request-flow.test.ts`: Solicitudes, vales correlativos `VS-YYYY-NNNNNN`, código hash de confirmación y bloqueo por 5 reintentos.
  - `material-return-usage.test.ts`: Informes de consumo, vales de devolución `VD-YYYY-NNNNNN`, conciliación matemática e inmutabilidad tras cierre.
  - `inventory-adjustments.test.ts`: Ajustes `AJ-YYYY-NNNNNN` con evidencia obligatoria en daño/pérdida, y traslados `TR-YYYY-NNNNNN` con stock en tránsito.
  - `budget-phase8.test.ts`: Historial append-only de presupuesto, ampliaciones con sustento obligatorio y reactivación de compras bloqueadas.
  - `documents-reports-phase9.test.ts`: Documentos con categoría, vinculación de tarea, vencimiento, alerta `document_expiring` y 7 nuevos reportes auditables con protección anti-fórmulas.

---

## 9. Guía de Puesta en Marcha y Despliegue

### Requisitos Previos
* Node.js v20+ o v24+
* Proyecto activo en [Supabase](https://supabase.com) (o instancia local de Supabase).

### Variables de Entorno (`.env.local`)
```env
# Claves públicas para el cliente Next.js
NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=tu-clave-anonima-publica

# Clave secreta administrativa (para creación de usuarios y operaciones maestras)
SUPABASE_SECRET_KEY=tu-clave-service-role
```

### Pasos de Instalación
```bash
# 1. Instalar dependencias
npm install

# 2. Verificar tipos de TypeScript (0 errores)
npm run typecheck

# 3. Ejecutar las 39 suites de pruebas unitarias y de integración
npm test

# 4. Iniciar servidor de desarrollo
npm run dev

# 5. Compilar para producción con Turbopack
npm run build
npm start
```

### Configuración de la Base de Datos
En el SQL Editor de Supabase, ejecutar en orden cronológico:
1. Migraciones históricas base: `supabase/sql/01_instalar_nexo.sql` hasta `supabase/sql/22_materiales_flujo_completo.sql`.
2. Migraciones de la Reorganización:
   - `supabase/sql/23_auditoria_eventos.sql`
   - `supabase/sql/24_roles_plantillas_y_pendientes.sql`
   - `supabase/sql/25_tareas_avance_y_cronograma.sql`
   - `supabase/sql/26_alertas_sistema.sql`
   - `supabase/sql/27_compras_con_comprobante.sql`
   - `supabase/sql/28_solicitudes_y_vales_salida.sql`
   - `supabase/sql/29_devoluciones_consumo_conciliacion.sql`
   - `supabase/sql/30_ajustes_y_traslados.sql`
   - `supabase/sql/31_presupuesto_y_ampliaciones.sql`
   - `supabase/sql/32_documentos_y_alertas_vencimiento.sql`

