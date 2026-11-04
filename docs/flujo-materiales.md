# Flujo operativo de materiales — Nexo

Este documento describe el flujo completo, trazable y auditable de materiales en Nexo, implementado tras la reorganización integral del sistema.

---

## 1. Entrada de materiales: Compras con comprobante
- **Módulo:** `/materiales/compras`
- **Requisito mandatorio:** Ningún material ni costo ingresa al sistema sin comprobante de pago digital verificado (Factura, Boleta, Guía de Remisión o Recibo).
- **Validaciones:**
  * Serie y número de comprobante con validación anti-duplicados por proveedor (`supplier_tax_id`).
  * Hash SHA-256 del comprobante para impedir reutilización del mismo archivo en múltiples compras activas.
  * Compras históricas migradas se identifican explícitamente con `legacy_without_voucher = true`.
- **Verificación en dos pasos (Separación de Funciones - SoD):**
  * Quien registra la compra no puede aprobarla.
  * La aprobación es realizada por un Administrador o Jefe de Proyecto.
  * Al aprobarse, se actualiza el costo promedio/estándar del material, se genera el movimiento `purchase` y se imputa automáticamente al gasto ejecutado del proyecto (`project_material_costs`).
  * Si el monto de la compra excede el saldo presupuestal disponible del proyecto, la compra queda retenida en estado `blocked_budget` hasta que se apruebe una ampliación de presupuesto.

---

## 2. Solicitudes de materiales y vales de salida
- **Módulo:** `/solicitudes`
- **Registro:**
  * El colaborador o solicitante registra los ítems requeridos indicando si corresponden a una tarea del proyecto o a uso general de obra (justificación obligatoria $\ge 10$ caracteres).
  * No se permite auto-aprobación (SoD): el solicitante nunca puede aprobar su propia solicitud.
- **Aprobación y Reserva:**
  * El Jefe de Proyecto aprueba (pudiendo reducir cantidades según necesidad de obra).
  * La reserva de stock se ejecuta atómicamente con bloqueo transaccional (`FOR UPDATE`), asegurando que no se reserve más de lo físicamente disponible.
- **Despacho y Vale de salida correlativo:**
  * El almacenero despacha generando un **Vale de Salida** numerado atómico continuo (`VS-YYYY-NNNNNN`).
  * Se genera un código de confirmación secreto de 6 dígitos (cuyo hash se almacena en base de datos; nunca en texto plano).
  * Entrega con ventana de validez de 72 horas y bloqueo automático al 5to intento fallido.
  * Para materiales clasificados como retornables/herramientas, es obligatoria la fecha límite de devolución.

---

## 3. Consumo, Devoluciones y Conciliación
- **Módulos:** `/solicitudes` y `/materiales/devoluciones`
- **Informe de consumo:**
  * El solicitante declara el consumo real vinculado a la tarea.
  * Un supervisor ($\neq$ solicitante) verifica y aprueba el informe.
  * Validación: `consumo + ya_reportado <= entregado - devuelto`.
- **Devoluciones de obra:**
  * El solicitante registra la devolución y el almacenero verifica físicamente lo recibido, emitiendo un **Vale de Devolución** (`VD-YYYY-NNNNNN`).
  * **Material en buen estado:** se reintegra al stock disponible (`return_in`).
  * **Material dañado o inservible:** no vuelve al stock disponible; genera automáticamente un ajuste de baja pendiente de aprobación (`AJ-YYYY-NNNNNN`) con evidencia fotográfica obligatoria.
- **Regla de oro de la conciliación:**
  $$\text{Entregado} = \text{Consumido (verificado)} + \text{Devuelto buen estado} + \text{Devuelto dañado / merma aprobada}$$
  * Una solicitud solo se cierra cuando la diferencia no justificada es exactamente cero.
  * Si existe diferencia, la solicitud muestra "Pendiente de justificar: X unidades" y no puede cerrarse sin justificación formal aprobada por un Administrador.

---

## 4. Ajustes de inventario y traslados entre almacenes
- **Módulo:** `/materiales/ajustes`
- **Ajustes de inventario:**
  * Motivos: `physical_count`, `damage`, `loss`, `expiry`, `error_correction`, `return_damage`.
  * Evidencia documental o fotográfica **obligatoria** para bajas por daño, pérdida o vencimiento.
  * El stock disponible nunca puede quedar negativo.
  * Aprobación con SoD (aprobador $\neq$ solicitante).
  * Numeración correlativa oficial: `AJ-YYYY-NNNNNN`.
- **Traslados entre almacenes:**
  * Estado **en tránsito** (`in_transit`): al despachar desde el almacén origen, el stock se descuenta de origen pero no ingresa a destino hasta su recepción física, evitando que el material se duplique o desaparezca contablemente.
  * Numeración correlativa oficial: `TR-YYYY-NNNNNN`.
  * Recepción con discrepancias: si las cantidades recibidas difieren de las despachadas, el sistema genera automáticamente un ajuste pendiente por la merma en tránsito.

---

## 5. Presupuesto y ampliaciones de obra
- **Definiciones formales únicas:**
  * **Autorizado:** Presupuesto vigente del proyecto.
  * **Ejecutado:** Suma de compras aprobadas (`project_material_costs`) menos anulaciones.
  * **Disponible:** `Autorizado - Ejecutado`.
  * **Comprometido** (informativo): Valor de solicitudes aprobadas pendientes de entrega.
  * **Entregado a obra** (informativo): Valor de materiales entregados a tareas; **no duplica el gasto ejecutado**.
- **Historial append-only:**
  * Toda modificación de presupuesto deja registro inmutable en `project_budget_history` con usuario, montos y motivo $\ge 10$ caracteres.
- **Ampliaciones de presupuesto:**
  * Exigen documento de respaldo digital obligatorio (cotización, informe técnico de mercado).
  * Aprobación con SoD (Administrador $\neq$ solicitante).
  * **Reactivación automática:** Al aprobar una ampliación vinculada a una compra retenida por presupuesto (`blocked_budget`), la compra pasa automáticamente a `pending_verification` para su pronta atención.

---

## 6. Reportes auditables del flujo
- **Cronograma y atrasos:** Tareas vencidas, por vencer y proyectos con retraso.
- **Carga por responsable:** Tareas abiertas, avance promedio y carga por colaborador.
- **Compras con comprobante:** Listado fiscal completo con RUC, tipo/serie/número, verificador y archivo comprobante.
- **Compras sin comprobante:** Compras históricas marcadas `legacy_without_voucher`.
- **Conciliación de materiales:** Balance cuadratura por solicitud (entregado, consumido, devuelto, diferencias).
- **Retornables pendientes:** Quién tiene qué equipo o herramienta, desde cuándo y días de atraso.
- **Auditoría de aprobaciones:** Historial cronológico append-only con actor, fecha, motivo y decisión.
- **Exportación CSV segura:** Todas las exportaciones implementan protección contra inyección de fórmulas (`=`, `+`, `-`, `@`, `\t`, `\r`).
