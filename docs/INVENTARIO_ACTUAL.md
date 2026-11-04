# Nexo — Inventario Actual del Sistema Reorganizado
## Consolidado Post-Reorganización (Fases 0 a 10)

Este inventario documenta el estado completo de la base de datos, procedimientos, vistas, tablas, permisos y módulos de la aplicación Nexo tras la ejecución de las fases de reorganización en la rama `reorganizacion-nexo`.

---

## 1. Migraciones del Sistema

Las migraciones de Nexo se estructuran en dos bloques:
1. **Migraciones base históricas (`01` a `22`)**: preservadas íntegramente sin modificaciones destructivas.
2. **Migraciones de la Reorganización (`23` a `32`)**:
   - `supabase/23_auditoria_eventos.sql` (`20261104000000_audit_events.sql`): Auditoría append-only `audit_events` y helper `log_audit_event`.
   - `supabase/24_roles_plantillas_y_pendientes.sql` (`20261104010000_roles_plantillas_y_pendientes.sql`): 5 plantillas de rol predefinidas, interruptor `materials_enabled` y vista unificada `get_my_pending_actions`.
   - `supabase/25_tareas_avance_y_cronograma.sql` (`20261104020000_task_progress_and_cronograma.sql`): Responsable único, avance por supervisor, ponderación de proyecto y vista Gantt.
   - `supabase/26_alertas_sistema.sql` (`20261104030000_alerts_system.sql`): Motor de alertas tempranas calculadas `get_system_alerts` y silenciamiento `nexo_snooze_alert`.
   - `supabase/27_compras_con_comprobante.sql` (`20261104040000_material_purchases.sql`): Entradas de materiales con comprobante tributario obligatorio, hash anti-duplicados, SoD y retención `blocked_budget`.
   - `supabase/28_solicitudes_y_vales_salida.sql` (`20261104050000_material_requests_vouchers.sql`): Solicitudes de materiales, vales numerados `VS-YYYY-NNNNNN`, código hash de confirmación y bloqueo por intentos.
   - `supabase/29_devoluciones_consumo_conciliacion.sql` (`20261104060000_returns_usage_reconciliation.sql`): Informes de consumo, devoluciones `VD-YYYY-NNNNNN`, conciliación matemática de ítems y cierre con diferencia cero.
   - `supabase/30_ajustes_y_traslados.sql` (`20261104070000_inventory_adjustments_transfers.sql`): Ajustes con correlativo `AJ-YYYY-NNNNNN`, evidencia obligatoria en daño/pérdida/vencimiento, y traslados `TR-YYYY-NNNNNN` con stock en tránsito.
   - `supabase/31_presupuesto_y_ampliaciones.sql` (`20261104080000_project_budget_enhancements.sql`): Historial append-only `project_budget_history`, ampliaciones con documento de respaldo obligatorio y reactivación de compras bloqueadas.
   - `supabase/32_documentos_y_alertas_vencimiento.sql` (`20261104090000_documents_and_reports.sql`): Documentos con categoría, vinculación de tarea, vencimiento, alerta `document_expiring` y 7 reportes auditables.

---

## 2. Inventario de Tablas y Vistas Principales

### Auditoría y Control Append-Only
- `public.audit_events`: Registro inmutable (bloqueo por trigger de `UPDATE`/`DELETE`) de todas las transiciones de estado, rechazos, aprobaciones y justificaciones con actor y metadata.
- `public.project_budget_history`: Historial inmutable de modificaciones presupuestales con variación (`delta_amount`), motivo $\ge 10$ caracteres y usuario.
- `public.alert_acknowledgements`: Silenciamiento de alertas por usuario (`snoozed_until`).

### Compras y Comprobantes
- `public.material_purchases`: Compras con RUC (11 dígitos), serie, correlativo, archivo comprobante digital, hash SHA-256 anti-duplicados, estados (`draft`, `pending_verification`, `approved`, `correction_requested`, `rejected`, `blocked_budget`, `cancelled`) y verificación en dos pasos.
- `public.material_purchase_items`: Detalle valorizado por ítem y costo unitario.

### Vales Correlativos
- `public.delivery_voucher_counters`: Numerador correlativo atómico `VS-YYYY-NNNNNN`.
- `public.return_voucher_counters`: Numerador correlativo atómico `VD-YYYY-NNNNNN`.
- `public.inventory_adjustment_counters`: Numerador correlativo atómico `AJ-YYYY-NNNNNN`.
- `public.transfer_counters`: Numerador correlativo atómico `TR-YYYY-NNNNNN`.

### Ajustes y Traslados
- `public.inventory_adjustments` e `inventory_adjustment_items`: Ajustes físicos y de baja con evidencia obligatoria en daño/pérdida/vencimiento y SoD.
- `public.warehouse_transfers` y `warehouse_transfer_items`: Traslados entre almacenes con estado `in_transit`, despacho en origen, recepción en destino y auto-ajuste de discrepancias.

### Vistas Consolidadas
- `public.inventory_availability`: Existencias por almacén con stock físico (`on_hand`), reservado (`reserved`), disponible (`available`) y estado.
- `public.material_request_item_balances`: Conciliación formal por ítem de solicitud comparando cantidad entregada, confirmada, usada verificada, devuelta en buen estado, devuelta dañada y diferencia no justificada (`quantity_unjustified`).

---

## 3. Catálogo de Procedimientos Almacenados (RPCs)

1. `public.log_audit_event(...)`: Registro seguro y centralizado en `audit_events`.
2. `public.get_my_pending_actions(...)`: Bandeja unificada de acciones accionables según rol y SoD.
3. `public.get_system_alerts(...)`: Motor de 8 reglas de alertas tempranas con umbrales y severidad.
4. `public.nexo_snooze_alert(...)`: Silenciamiento temporal de alertas por usuario.
5. `public.nexo_save_purchase(...)`: Registro y envío de compras a verificación.
6. `public.nexo_verify_purchase(...)`: Aprobación, observación o rechazo de compra con SoD y balance presupuestal.
7. `public.nexo_cancel_purchase(...)`: Anulación de compra aprobada con contra-movimientos compensatorios.
8. `public.nexo_material_command(...)`: Creación, aprobación y reserva de solicitudes con SoD y validación de stock concurrente.
9. `public.nexo_material_flow(...)`: Despacho con vale correlativo, código de confirmación hash, informe de consumo, devoluciones verificadas y cierre de solicitud.
10. `public.nexo_inventory_adjustment(...)`: Registro y aprobación de ajustes de inventario con evidencia obligatoria.
11. `public.nexo_warehouse_transfer(...)`: Circuito de traslados (solicitud, aprobación, despacho en tránsito, recepción y resolución de discrepancias).
12. `public.nexo_budget_command(...)`: Fijación de presupuesto, solicitud de ampliación con documento de respaldo y reactivación de compras bloqueadas.
13. `public.nexo_project_balance(...)`: Balance presupuestal con definiciones formales (Autorizado, Ejecutado, Disponible, Comprometido, Entregado a obra).
14. `public.nexo_document_command(...)`: Gestión y revisión de documentos con categoría, vencimiento, SoD y auditoría.
15. `public.nexo_documents(...)`: Consulta de biblioteca de documentos privados.

---

## 4. Catálogo de Reportes del Sistema (13 Reportes)

1. **Inversión y compras** (`investment`): Ingresos valorizados y costo histórico.
2. **Movimientos** (`movements`): Kardex físico de entradas, salidas y reservas.
3. **Materiales entregados** (`costs`): Costo guardado en solicitudes entregadas.
4. **Avances y plazos** (`tasks`): Estado, avance validado (%) y situación de plazos.
5. **Inventario** (`inventory`): Existencias físicas y valoración actual de almacenes.
6. **Solicitudes** (`requests`): Pedidos de obra, montos estimados y justificaciones.
7. **Cronograma y atrasos** (`schedule_delays`): Tareas vencidas, por vencer ($\le 7$ días) y proyectos con retraso.
8. **Carga por responsable** (`workload_assignee`): Tareas abiertas, vencidas y avance promedio por colaborador.
9. **Compras con comprobante** (`purchases_with_voucher`): Listado fiscal auditable de compras con comprobante.
10. **Compras sin comprobante** (`purchases_legacy`): Compras históricas registradas con `legacy_without_voucher = true`.
11. **Conciliación de materiales** (`material_reconciliation`): Conciliación cuadratura por solicitud (`entregado = consumido + devuelto + merma`).
12. **Retornables pendientes** (`pending_returnables`): Herramientas y equipos en obra con custodio y días de atraso.
13. **Auditoría de aprobaciones** (`audit_approvals`): Historial append-only de decisiones y justificaciones.

Todos los reportes cuentan con exportación CSV con protección contra inyección de fórmulas y filtrado por alcance de proyecto.
