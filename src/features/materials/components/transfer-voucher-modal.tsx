'use client';

import React from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { date, quantity } from '@/features/workspace/components/labels';
import { VoucherModalShell, resolveMemberDisplayName } from './voucher-modal-shell';

interface TransferVoucherModalProps {
  transfer: Row;
  data: WorkspaceData;
  onClose: () => void;
}

const STATUS_LABEL: Record<string, { label: string; color: string }> = {
  requested: { label: 'Solicitado', color: '#d97706' },
  approved: { label: 'Aprobado', color: '#2563eb' },
  rejected: { label: 'Rechazado', color: '#dc2626' },
  in_transit: { label: 'En Tránsito', color: '#7c3aed' },
  received: { label: 'Recibido', color: '#059669' },
  with_discrepancy: { label: 'Con Discrepancia', color: '#ea580c' },
  closed: { label: 'Cerrado / Conforme', color: '#059669' },
};

export function TransferVoucherModal({
  transfer,
  data,
  onClose,
}: TransferVoucherModalProps) {
  const transferNumber = String(transfer.transfer_number || 'TR-BORRADOR');
  const org = data.organizations.find((o) => o.id === transfer.organization_id);
  const sourceWh = data.warehouses.find((w) => w.id === transfer.source_warehouse_id);
  const targetWh = data.warehouses.find((w) => w.id === transfer.target_warehouse_id);

  const requesterName = resolveMemberDisplayName(data, transfer.requested_by_member_id, 'Solicitante');
  const approverName = resolveMemberDisplayName(
    data,
    transfer.approved_by_member_id,
    transfer.approved_at ? 'Aprobador' : 'Pendiente'
  );
  const dispatcherName = resolveMemberDisplayName(
    data,
    transfer.dispatched_by_member_id,
    transfer.dispatched_at ? 'Almacén Origen' : 'Pendiente'
  );
  const receiverName = resolveMemberDisplayName(
    data,
    transfer.received_by_member_id,
    transfer.received_at ? 'Almacén Destino' : 'Pendiente'
  );

  const transferItems = (data.transferItems ?? []).filter((i) => i.transfer_id === transfer.id);
  const statusInfo = STATUS_LABEL[String(transfer.status)] ?? {
    label: String(transfer.status),
    color: '#64748b',
  };

  return (
    <VoucherModalShell
      dialogTitle={`Guía de Traslado ${transferNumber}`}
      printableId="printable-transfer-voucher"
      signatureColumns={4}
      printLabel="Imprimir Guía de Traslado"
      printIcon="file"
      onClose={onClose}
    >
      <div className="voucher-header">
        <div>
          <div style={{ fontSize: 13, textTransform: 'uppercase', color: 'var(--text-muted, #64748b)', fontWeight: 600 }}>
            {org?.name ? String(org.name) : 'NEXO GESTIÓN'}
          </div>
          <h2 className="voucher-title">GUÍA DE TRASLADO ENTRE ALMACENES</h2>
          <div className="voucher-code">{transferNumber}</div>
        </div>
        <div style={{ textAlign: 'right' }}>
          <span
            style={{
              display: 'inline-block',
              padding: '4px 10px',
              borderRadius: 4,
              backgroundColor: `${statusInfo.color}15`,
              color: statusInfo.color,
              fontWeight: 600,
              fontSize: 12,
              border: `1px solid ${statusInfo.color}40`,
            }}
          >
            {statusInfo.label}
          </span>
          <div style={{ fontSize: 12, color: 'var(--text-muted, #64748b)', marginTop: 4 }}>
            Emitido: {date(transfer.created_at)}
          </div>
        </div>
      </div>

      <div className="voucher-grid">
        <div className="voucher-meta-item">
          <label>Almacén de Origen</label>
          <span>{sourceWh?.name ? String(sourceWh.name) : 'Almacén Origen'}</span>
        </div>
        <div className="voucher-meta-item">
          <label>Almacén de Destino</label>
          <span>{targetWh?.name ? String(targetWh.name) : 'Almacén Destino'}</span>
        </div>
        <div className="voucher-meta-item">
          <label>Fecha de Despacho</label>
          <span>{transfer.dispatched_at ? date(transfer.dispatched_at) : 'Pendiente de despacho'}</span>
        </div>
        <div className="voucher-meta-item">
          <label>Fecha de Recepción</label>
          <span>{transfer.received_at ? date(transfer.received_at) : 'Pendiente de llegada'}</span>
        </div>
      </div>

      {transfer.notes && (
        <div style={{ background: '#fffbeb', border: '1px solid #fef3c7', padding: '8px 12px', borderRadius: 4, fontSize: 13, color: '#92400e' }}>
          <strong>Notas del traslado:</strong> {String(transfer.notes)}
        </div>
      )}

      {transfer.rejection_reason && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', padding: '8px 12px', borderRadius: 4, fontSize: 13, color: '#991b1b' }}>
          <strong>Motivo de rechazo:</strong> {String(transfer.rejection_reason)}
        </div>
      )}

      {transfer.discrepancy_adjustment_id && (
        <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', padding: '8px 12px', borderRadius: 4, fontSize: 13, color: '#c2410c' }}>
          <strong>Discrepancia detectada:</strong> Se ha generado un ajuste automático de inventario pendiente de aprobación con ID <code>{String(transfer.discrepancy_adjustment_id)}</code>.
        </div>
      )}

      <div>
        <h4 style={{ margin: '0 0 6px', fontSize: 13, textTransform: 'uppercase', color: 'var(--text-muted, #64748b)' }}>
          Detalle de Materiales Trasladados
        </h4>
        <div className="voucher-table-wrap"><table className="voucher-table">
          <thead>
            <tr>
              <th>Código / SKU</th>
              <th>Material</th>
              <th>Unidad</th>
              <th style={{ textAlign: 'right' }}>Cant. Solicitada</th>
              <th style={{ textAlign: 'right' }}>Cant. Despachada</th>
              <th style={{ textAlign: 'right' }}>Cant. Recibida</th>
              <th style={{ textAlign: 'right' }}>Diferencia</th>
            </tr>
          </thead>
          <tbody>
            {transferItems.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', color: '#64748b', padding: 16 }}>
                  No hay materiales registrados en este traslado.
                </td>
              </tr>
            ) : (
              transferItems.map((item) => {
                const mat = data.materials.find((m) => m.id === item.material_id);
                const diff = Number(item.qty_discrepancy || 0);
                return (
                  <tr key={String(item.id)}>
                    <td><code>{mat?.sku ? String(mat.sku) : '-'}</code></td>
                    <td><strong>{mat?.name ? String(mat.name) : 'Material'}</strong></td>
                    <td>{mat?.unit_of_measure ? String(mat.unit_of_measure) : 'und'}</td>
                    <td style={{ textAlign: 'right' }}>{quantity(item.qty_requested)}</td>
                    <td style={{ textAlign: 'right' }}>{quantity(item.qty_dispatched)}</td>
                    <td style={{ textAlign: 'right' }}>{quantity(item.qty_received)}</td>
                    <td style={{ textAlign: 'right', color: diff !== 0 ? '#dc2626' : 'inherit', fontWeight: diff !== 0 ? 600 : 'normal' }}>
                      {diff !== 0 ? `-${quantity(Math.abs(diff))}` : '0'}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table></div>
      </div>

      <div className="voucher-signatures">
        <div className="voucher-sig-box">
          <div className="name">{requesterName}</div>
          <div className="role">Solicitado por</div>
        </div>
        <div className="voucher-sig-box">
          <div className="name">{approverName}</div>
          <div className="role">Aprobado por</div>
        </div>
        <div className="voucher-sig-box">
          <div className="name">{dispatcherName}</div>
          <div className="role">Despachado (Origen)</div>
        </div>
        <div className="voucher-sig-box">
          <div className="name">{receiverName}</div>
          <div className="role">Recibido (Destino)</div>
        </div>
      </div>
    </VoucherModalShell>
  );
}
