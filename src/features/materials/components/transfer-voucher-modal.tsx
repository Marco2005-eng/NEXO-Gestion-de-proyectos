'use client';

import React from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { Dialog } from '@/features/workspace/components/dialog';
import { date, quantity } from '@/features/workspace/components/labels';
import { Icon } from '@/components/shared/icon';

interface TransferVoucherModalProps {
  transfer: Row;
  data: WorkspaceData;
  onClose: () => void;
}

export function TransferVoucherModal({
  transfer,
  data,
  onClose,
}: TransferVoucherModalProps) {
  const transferNumber = String(transfer.transfer_number || 'TR-BORRADOR');
  const org = data.organizations.find((o) => o.id === transfer.organization_id);
  const sourceWh = data.warehouses.find((w) => w.id === transfer.source_warehouse_id);
  const targetWh = data.warehouses.find((w) => w.id === transfer.target_warehouse_id);

  const reqMember = data.members.find((m) => m.id === transfer.requested_by_member_id);
  const reqProfile = data.profiles.find((p) => p.id === reqMember?.user_id);
  const requesterName = reqProfile?.display_name || 'Solicitante';

  const appMember = data.members.find((m) => m.id === transfer.approved_by_member_id);
  const appProfile = data.profiles.find((p) => p.id === appMember?.user_id);
  const approverName = appProfile?.display_name || (transfer.approved_at ? 'Aprobador' : 'Pendiente');

  const dispMember = data.members.find((m) => m.id === transfer.dispatched_by_member_id);
  const dispProfile = data.profiles.find((p) => p.id === dispMember?.user_id);
  const dispatcherName = dispProfile?.display_name || (transfer.dispatched_at ? 'Almacén Origen' : 'Pendiente');

  const recMember = data.members.find((m) => m.id === transfer.received_by_member_id);
  const recProfile = data.profiles.find((p) => p.id === recMember?.user_id);
  const receiverName = recProfile?.display_name || (transfer.received_at ? 'Almacén Destino' : 'Pendiente');

  const transferItems = (data.transferItems ?? []).filter((i) => i.transfer_id === transfer.id);

  const statusLabel: Record<string, { label: string; color: string }> = {
    requested: { label: 'Solicitado', color: '#d97706' },
    approved: { label: 'Aprobado', color: '#2563eb' },
    rejected: { label: 'Rechazado', color: '#dc2626' },
    in_transit: { label: 'En Tránsito', color: '#7c3aed' },
    received: { label: 'Recibido', color: '#059669' },
    with_discrepancy: { label: 'Con Discrepancia', color: '#ea580c' },
    closed: { label: 'Cerrado / Conforme', color: '#059669' },
  };

  const statusInfo = statusLabel[String(transfer.status)] ?? { label: String(transfer.status), color: '#64748b' };

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog title={`Guía de Traslado ${transferNumber}`} wide onClose={onClose}>
      <div className="voucher-container" id="printable-transfer-voucher">
        <style dangerouslySetInnerHTML={{ __html: `
          @media print {
            body * { visibility: hidden; }
            #printable-transfer-voucher, #printable-transfer-voucher * { visibility: visible; }
            #printable-transfer-voucher { position: fixed; left: 0; top: 0; width: 100%; padding: 24px; background: #fff; color: #000; font-family: sans-serif; }
            .voucher-actions { display: none !important; }
          }
          .voucher-container { padding: 8px 12px; display: flex; flex-direction: column; gap: 16px; font-size: 14px; }
          .voucher-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid var(--border-color, #e2e8f0); padding-bottom: 12px; }
          .voucher-title { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
          .voucher-code { font-size: 16px; font-weight: 600; color: #2563eb; }
          .voucher-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; background: var(--bg-muted, #f8fafc); padding: 12px; border-radius: 6px; }
          .voucher-meta-item label { display: block; font-size: 11px; text-transform: uppercase; color: var(--text-muted, #64748b); font-weight: 600; margin-bottom: 2px; }
          .voucher-meta-item span { font-weight: 500; }
          .voucher-table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px; }
          .voucher-table th, .voucher-table td { padding: 8px 10px; border-bottom: 1px solid var(--border-color, #e2e8f0); text-align: left; }
          .voucher-table th { background: var(--bg-muted, #f1f5f9); font-size: 11px; text-transform: uppercase; font-weight: 600; }
          .voucher-signatures { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-top: 36px; padding-top: 12px; text-align: center; }
          .voucher-sig-box { border-top: 1px dashed var(--border-color, #94a3b8); padding-top: 8px; font-size: 12px; }
          .voucher-sig-box .name { font-weight: 600; margin-bottom: 2px; }
          .voucher-sig-box .role { color: var(--text-muted, #64748b); font-size: 11px; }
          .voucher-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--border-color, #e2e8f0); }
        ` }} />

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
          <table className="voucher-table">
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
          </table>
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

        <div className="voucher-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cerrar
          </button>
          <button type="button" className="button primary" onClick={handlePrint}>
            <Icon name="file" size={16} /> Imprimir Guía de Traslado
          </button>
        </div>
      </div>
    </Dialog>
  );
}
