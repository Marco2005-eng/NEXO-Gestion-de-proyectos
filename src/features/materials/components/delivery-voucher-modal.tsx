'use client';

import React from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { Dialog } from '@/features/workspace/components/dialog';
import { date } from '@/features/workspace/components/labels';
import { Icon } from '@/components/shared/icon';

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

  const deliveredMember = data.members.find((m) => m.id === delivery.delivered_by_member_id);
  const deliveredProfile = data.profiles.find((p) => p.id === deliveredMember?.user_id);
  const deliveredName = deliveredProfile?.display_name || 'Almacenero';

  const receivedMember = data.members.find((m) => m.id === delivery.received_by_member_id);
  const receivedProfile = data.profiles.find((p) => p.id === receivedMember?.user_id);
  const receivedName = receivedProfile?.display_name || 'Solicitante';

  const items = data.deliveryItems.filter((i) => i.delivery_id === delivery.id);

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog title={`Vale de Salida ${voucherNumber}`} wide onClose={onClose}>
      <div className="voucher-container" id="printable-delivery-voucher">
        <style dangerouslySetInnerHTML={{ __html: `
          @media print {
            body * { visibility: hidden; }
            #printable-delivery-voucher, #printable-delivery-voucher * { visibility: visible; }
            #printable-delivery-voucher { position: fixed; left: 0; top: 0; width: 100%; padding: 24px; background: #fff; color: #000; font-family: sans-serif; }
            .voucher-actions { display: none !important; }
          }
          .voucher-container { padding: 8px 12px; display: flex; flex-direction: column; gap: 16px; font-size: 14px; }
          .voucher-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid var(--border-color, #e2e8f0); padding-bottom: 12px; }
          .voucher-title { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
          .voucher-code { font-size: 16px; font-weight: 600; color: #2563eb; }
          .voucher-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; background: var(--bg-muted, #f8fafc); padding: 12px; border-radius: 6px; }
          .voucher-meta-item label { display: block; font-size: 11px; text-transform: uppercase; color: var(--text-muted, #64748b); font-weight: 600; margin-bottom: 2px; }
          .voucher-meta-item strong { font-size: 13px; color: var(--text-color, #0f172a); }
          .voucher-table-wrap { overflow-x: auto; margin-top: 8px; }
          .voucher-table { width: 100%; border-collapse: collapse; text-align: left; }
          .voucher-table th, .voucher-table td { padding: 8px 10px; border-bottom: 1px solid var(--border-color, #e2e8f0); }
          .voucher-table th { background: var(--bg-muted, #f1f5f9); font-size: 12px; font-weight: 600; text-transform: uppercase; }
          .voucher-signatures { display: grid; grid-template-columns: 1fr 1fr; gap: 32px; margin-top: 40px; padding-top: 20px; }
          .voucher-sign-box { border-top: 1px solid #64748b; padding-top: 8px; text-align: center; }
          .voucher-sign-box strong { display: block; font-size: 13px; }
          .voucher-sign-box small { color: var(--text-muted, #64748b); font-size: 11px; }
          .voucher-actions { display: flex; justify-content: flex-end; gap: 10px; margin-top: 16px; border-top: 1px solid var(--border-color, #e2e8f0); padding-top: 12px; }
        ` }} />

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
                    <td>
                      <strong>{String(material?.name ?? 'Material')}</strong>
                    </td>
                    <td>{String(material?.unit_of_measure ?? 'und')}</td>
                    <td style={{ textAlign: 'right' }}>
                      <strong>{String(item.quantity)}</strong>
                    </td>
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

        <div className="voucher-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cerrar
          </button>
          <button type="button" className="button primary" onClick={handlePrint}>
            <Icon name="attachment" size={16} />
            Imprimir Vale de Salida
          </button>
        </div>
      </div>
    </Dialog>
  );
}
