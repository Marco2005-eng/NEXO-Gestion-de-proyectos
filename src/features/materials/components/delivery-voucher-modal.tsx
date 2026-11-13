'use client';

import React from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { date } from '@/features/workspace/components/labels';
import { VoucherModalShell, resolveMemberDisplayName } from './voucher-modal-shell';

interface DeliveryVoucherModalProps {
  delivery: Row;
  request: Row;
  data: WorkspaceData;
  onClose: () => void;
}

export function DeliveryVoucherModal({
  delivery,
  request,
  data,
  onClose,
}: DeliveryVoucherModalProps) {
  const voucherNumber = String(delivery.voucher_number || delivery.delivery_number || 'VS-BORRADOR');
  const org = data.organizations.find((o) => o.id === delivery.organization_id);
  const project = data.projects.find((p) => p.id === request.project_id);
  const task = request.task_id ? data.tasks.find((t) => t.id === request.task_id) : null;
  const warehouse = data.warehouses.find((w) => w.id === delivery.warehouse_id);

  const deliveredName = resolveMemberDisplayName(data, delivery.delivered_by_member_id, 'Almacenero');
  const receivedName = resolveMemberDisplayName(data, delivery.received_by_member_id, 'Solicitante');
  const items = data.deliveryItems.filter((i) => i.delivery_id === delivery.id);

  return (
    <VoucherModalShell
      dialogTitle={`Vale de Salida ${voucherNumber}`}
      printableId="printable-delivery-voucher"
      printLabel="Imprimir Vale de Salida"
      printIcon="attachment"
      onClose={onClose}
    >
      <div className="voucher-header">
        <div>
          <h2 className="voucher-title">VALE DE SALIDA DE MATERIALES</h2>
          <div className="voucher-code">{voucherNumber}</div>
          <small style={{ color: 'var(--text-muted, #64748b)' }}>
            Organización: <strong>{String(org?.name ?? 'Constructora')}</strong>
          </small>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div>Fecha: <strong>{date(delivery.delivered_at)}</strong></div>
          <small style={{ color: 'var(--text-muted, #64748b)' }}>
            Solicitud: {String(request.request_number)}
          </small>
        </div>
      </div>

      <div className="voucher-grid">
        <div className="voucher-meta-item">
          <label>Proyecto</label>
          <strong>{String(project?.name ?? 'Proyecto')}</strong>
        </div>
        <div className="voucher-meta-item">
          <label>Tarea / Frente</label>
          <strong>{task ? String(task.title) : 'Uso General del Proyecto'}</strong>
        </div>
        <div className="voucher-meta-item">
          <label>Almacén de Salida</label>
          <strong>{String(warehouse?.name ?? 'Almacén Principal')}</strong>
        </div>
        <div className="voucher-meta-item">
          <label>Despachado por (Almacén)</label>
          <strong>{deliveredName}</strong>
        </div>
        <div className="voucher-meta-item">
          <label>Solicitante / Receptor</label>
          <strong>{receivedName}</strong>
        </div>
        <div className="voucher-meta-item">
          <label>Estado de Recepción</label>
          <strong>
            {delivery.confirmed_at
              ? `Confirmado (${date(delivery.confirmed_at)})`
              : 'Pendiente de confirmación con código'}
          </strong>
        </div>
      </div>

      <div className="voucher-table-wrap">
        <table className="voucher-table">
          <thead>
            <tr>
              <th>#</th>
              <th>Cód. / SKU</th>
              <th>Material</th>
              <th>U.M.</th>
              <th style={{ textAlign: 'right' }}>Cantidad</th>
              <th>Tipo</th>
              <th>Límite Devolución</th>
              <th>Observaciones</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => {
              const material = data.materials.find((m) => m.id === item.material_id);
              const isReturnable = material?.material_kind === 'returnable';
              return (
                <tr key={String(item.id ?? idx)}>
                  <td>{idx + 1}</td>
                  <td><code>{String(material?.sku ?? '—')}</code></td>
                  <td><strong>{String(material?.name ?? 'Material')}</strong></td>
                  <td>{String(material?.unit_of_measure ?? 'und')}</td>
                  <td style={{ textAlign: 'right' }}><strong>{String(item.quantity)}</strong></td>
                  <td>
                    <span className={`badge ${isReturnable ? 'badge-warning' : 'badge-neutral'}`}>
                      {isReturnable ? 'Retornable' : 'Consumible'}
                    </span>
                  </td>
                  <td>
                    {item.returnable_due_date ? date(item.returnable_due_date) : (isReturnable ? 'Requerido' : '—')}
                  </td>
                  <td>{String(item.condition_notes ?? 'En buen estado')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {delivery.notes && (
        <div style={{ marginTop: '8px', fontSize: '13px' }}>
          <strong>Notas del despacho:</strong> {String(delivery.notes)}
        </div>
      )}

      <div className="voucher-signatures">
        <div className="voucher-sign-box">
          <strong>{deliveredName}</strong>
          <small>Firma y Huella / DNI — Despachado por (Almacén)</small>
        </div>
        <div className="voucher-sign-box">
          <strong>{receivedName}</strong>
          <small>Firma y Huella / DNI — Recibido Conforme (Solicitante)</small>
        </div>
      </div>
    </VoucherModalShell>
  );
}
