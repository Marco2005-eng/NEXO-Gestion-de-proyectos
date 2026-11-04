# Arquitectura del Sistema Nexo

## 1. Principio rector y decisiones estructurales

Nexo está diseñado como un **monolito modular con Next.js (App Router, Turbopack), TypeScript y Supabase (PostgreSQL 15+)**.

- `src/app`: Rutas del sistema (`(dashboard)`, layout persistente y navegación principal).
- `src/components`: Componentes UI atómicos y reutilizables (iconos, diálogos, paginación, alertas).
- `src/features/<modulo>/domain`: Reglas de negocio puras, tipos, constantes y máquinas de estado.
- `src/features/<modulo>/application`: Casos de uso de servidor (`'use server'`), acciones y coordinación.
- `src/features/<modulo>/infrastructure`: Repositorios y adaptadores externos.
- `src/lib/supabase`: Clientes Supabase para navegador y entorno de servidor Next.js.
- `supabase/`: Migraciones SQL estructuradas y versionadas.

---

## 2. Principios de Seguridad y Separación de Funciones (SoD)

1. **Nunca confiar en el cliente UI**:
   - Todas las reglas de negocio, transiciones válidas, restricciones de formato (RUC, correlativos, comprobantes) y límites de cantidades se validan estrictamente dentro de la base de datos PostgreSQL mediante triggers, constraints y funciones PL/pgSQL con `set search_path = ''` y `SECURITY DEFINER`.
2. **Separación de Funciones (Separation of Duties - SoD)**:
   - Toda aprobación o verificación técnica o administrativa exige que el usuario aprobador sea distinto de quien registró o creó la entidad:
     * El autor de una entrega de tarea no puede calificar su propio avance.
     * Quien registra una compra de materiales no puede verificarla ni aprobarla.
     * El solicitante de materiales no puede aprobar su propio pedido.
     * Quien reporta consumo no puede validarlo.
     * Quien registra una devolución no puede confirmar la recepción física.
     * Quien solicita un traslado o un ajuste de baja no puede auto-aprobarlo.
     * Quien solicita una ampliación de presupuesto no puede auto-aprobarla.
     * El autor de una versión de documento no puede auto-revisar su propio archivo.
3. **Auditoría inmutable append-only (`public.audit_events`)**:
   - Cada cambio de estado, aprobación, observación, rechazo o anulación deja un registro inmutable en `audit_events`.
   - Se prohíbe terminantemente el `UPDATE` o `DELETE` mediante trigger en la base de datos.
4. **Motivo obligatorio en decisiones adversas**:
   - Todo rechazo, solicitud de corrección, cancelación o anulación exige obligatoriamente una justificación escrita de al menos 10 caracteres (`length(btrim(reason)) >= 10`).

---

## 3. Capas y Módulos del Sistema

| Módulo | Ruta | Responsabilidad |
|---|---|---|
| **Resumen Ejecutivo** | `/` | Indicadores de obra, proyectos activos, alertas del sistema y accesos rápidos. |
| **Mis Pendientes** | `/pendientes` | Bandeja consolidada unificada con todas las acciones pendientes de revisión/aprobación por rol, respetando SoD. |
| **Alertas Tempranas** | `/alertas` | Motor proactivo con 8 reglas calculadas en tiempo real y opción de silenciamiento (`snooze`). |
| **Proyectos** | `/proyectos` | Administración de proyectos, equipo, miembros, presupuesto y avance ponderado. |
| **Tareas y Avances** | `/tareas` | Tablero Kanban y lista con avance validado por supervisor (0–100%) y evidencia documental. |
| **Cronograma** | `/cronograma` | Vista Gantt CSS nativa y calendario mensual con tareas agrupadas, alertas de plazo y avance real. |
| **Compras de Materiales** | `/materiales/compras` | Entradas al inventario con comprobante obligatorio (factura/boleta/guía), hash anti-duplicados y retención presupuestal (`blocked_budget`). |
| **Solicitudes de Materiales** | `/solicitudes` | Pedidos vinculados a tareas o uso general, reserva atómica (`FOR UPDATE`), vales numerados (`VS-YYYY-NNNNNN`), código hash de confirmación y cierre por conciliación. |
| **Ajustes y Traslados** | `/materiales/ajustes` | Ajustes de inventario (`AJ-YYYY-NNNNNN`) con foto/evidencia obligatoria en daño/pérdida, y traslados (`TR-YYYY-NNNNNN`) con stock aislado en tránsito. |
| **Devoluciones** | `/materiales/devoluciones` | Reingreso físico (`VD-YYYY-NNNNNN`), aislamiento de material dañado y generación de ajuste de baja. |
| **Documentos** | `/documentos` | Repositorio privado y versionado con clasificación por categoría, vinculación de tarea, vencimiento y alerta `document_expiring`. |
| **Reportes Auditables** | `/reportes` | 13 reportes integrados con balance financiero, conciliación de obra, kardex y exportación CSV inmune a inyección de fórmulas. |
| **Administración** | `/administracion` | Gestión de áreas, colaboradores, asignación de roles con las 5 plantillas predefinidas y control de módulo `materials_enabled`. |

---

## 4. Estrategia de Pruebas Automatizadas

El sistema cuenta con una batería de **39 suites de pruebas continuas** ejecutadas sobre `PGlite` en memoria con `tsx --test`, simulando escenarios reales de concurrencia, permisos de usuario y violaciones de seguridad desde el cliente (RLS, SoD, inyección CSV y validación presupuestal).
