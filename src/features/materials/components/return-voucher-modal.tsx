'use client';

import React from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { Dialog } from '@/features/workspace/components/dialog';
import { date, quantity } from '@/features/workspace/components/labels';
import { Icon } from '@/components/shared/icon';

interface ReturnVoucherModalProps {
  returnRecord: Row;
  request?: Row | null;
  data: WorkspaceData;
  onClose: () => void;
}

export function ReturnVoucherModal({
  returnRecord,
  request,
  data,
  onClose,
}: ReturnVoucherModalProps) {
  const voucherNumber = String(returnRecord.voucher_number || 'VD-BORRADOR');
  const org = data.organizations.find((o) => o.id === returnRecord.organization_id);
  const req = request ?? data.requests.find((r) => r.id === returnRecord.request_id);
  const project = req ? data.projects.find((p) => p.id === req.project_id) : null;
  const task = req?.task_id ? data.tasks.find((t) => t.id === req.task_id) : null;
  const warehouse = data.warehouses.find((w) => w.id === returnRecord.warehouse_id);

  const returnedMember = data.members.find((m) => m.id === returnRecord.returned_by_member_id);
  const returnedProfile = data.profiles.find((p) => p.id === returnedMember?.user_id);
  const returnedName = returnedProfile?.display_name || 'Solicitante';

  const verifiedMember = data.members.find(
    (m) => m.id === (returnRecord.verified_by_member_id || returnRecord.received_by_member_id)
  );
  const verifiedProfile = data.profiles.find((p) => p.id === verifiedMember?.user_id);
  const verifiedName = verifiedProfile?.display_name || (returnRecord.status === 'verified' ? 'Almacenero' : 'Pendiente de verificación');

  const items = data.returnItems.filter((i) => i.return_id === returnRecord.id);

  const handlePrint = () => {
    window.print();
  };

  return (
    <Dialog title={`Vale de Devolución ${voucherNumber}`} wide onClose={onClose}>
      <div className="voucher-container" id="printable-return-voucher">
        <style dangerouslySetInnerHTML={{ __html: `
          @media print {
            body * { visibility: hidden; }
            #printable-return-voucher, #printable-return-voucher * { visibility: visible; }
            #printable-return-voucher { position: fixed; left: 0; top: 0; width: 100%; padding: 24px; background: #fff; color: #000; font-family: sans-serif; }
            .voucher-actions { display: none !important; }
          }
          .voucher-container { padding: 8px 12px; display: flex; flex-direction: column; gap: 16px; font-size: 14px; }
          .voucher-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid var(--border-color, #e2e8f0); padding-bottom: 12px; }
          .voucher-title { font-size: 20px; font-weight: 700; margin: 0 0 4px; }
          .voucher-code { font-size: 16px; font-weight: 600; color: #059669; }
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
          .badge-return { display: inline-block; padding: 2px 8px; border-radius: 9999px; font-size: 11px; font-weight: 600; }
          .badge-verified { background: #dcfce7; color: #15803d; }
          .badge-registered { background: #fef3c7; color: #b45309; }
          .badge-rejected { background: #fee2e2; color: #b91c1c; }
        ` }} />

        <div className="voucher-header">
          <div>
            <h2 className="voucher-title">VALE DE DEVOLUCIÓN A ALMACÉN</h2>
            <div className="voucher-code">{voucherNumber}</div>
            <div style={{ marginTop: 4 }}>
              <span className={`badge-return badge-${returnRecord.status || 'registered'}`}>
                {returnRecord.status === 'verified'
                  ? 'Verificado en almacén'
                  : returnRecord.status === 'rejected'
                  ? 'Rechazado'
                  : 'Registrado (Pendiente de verificación)'}
              </span>
            </div>
            <small style={{ color: 'var(--text-muted, #64748b)', display: 'block', marginTop: 4 }}>
              Organización: <strong>{String(org?.name ?? 'Constructora')}</strong>
            </small>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div>Fecha: <strong>{date(returnRecord.returned_at || returnRecord.created_at)}</strong></div>
            {req && (
              <small style={{ color: 'var(--text-muted, #64748b)' }}>
                Solicitud origen: {String(req.request_number)}
              </small>
            )}
            {returnRecord.verified_at && (
              <div style={{ fontSize: 12, color: 'var(--text-muted, #64748b)', marginTop: 2 }}>
                Verificado el: {date(returnRecord.verified_at)}
              </div>
            )}
          </div>
        </div>

        <div className="voucher-grid">
          <div className="voucher-meta-item">
            <label>Proyecto</label>
            <strong>{String(project?.name ?? 'Uso general')}</strong>
          </div>
          <div className="voucher-meta-item">
            <label>Tarea / Frente</label>
            <strong>{task ? String(task.title) : 'Uso General del Proyecto'}</strong>
          </div>
          <div className="voucher-meta-item">
            <label>Almacén Receptor</label>
            <strong>{String(warehouse?.name ?? 'Almacén Principal')}</strong>
          </div>
          <div className="voucher-meta-item">
            <label>Entregado por (Obra)</label>
            <strong>{returnedName}</strong>
          </div>
          <div className="voucher-meta-item">
            <label>Verificado por (Almacén)</label>
            <strong>{verifiedName}</strong>
          </div>
        </div>

        {returnRecord.notes && (
          <div style={{ padding: '8px 12px', background: 'var(--bg-muted, #f8fafc)', borderRadius: 6, fontSize: 13 }}>
            <strong>Observaciones de entrega:</strong> {String(returnRecord.notes)}
          </div>
        )}

        {returnRecord.rejection_reason && (
          <div style={{ padding: '8px 12px', background: '#fee2e2', color: '#991b1b', borderRadius: 6, fontSize: 13 }}>
            <strong>Motivo de rechazo de almacén:</strong> {String(returnRecord.rejection_reason)}
          </div>
        )}

        <div className="voucher-table-wrap">
          <table className="voucher-table">
            <thead>
              <tr>
                <th>Material</th>
                <th>SKU</th>
                <th style={{ textAlign: 'right' }}>Declarado</th>
                <th style={{ textAlign: 'right' }}>Buen Estado</th>
                <th style={{ textAlign: 'right' }}>Dañado</th>
                <th style={{ textAlign: 'right' }}>Faltante</th>
                <th>Condición / Detalle</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const material = data.materials.find((m) => m.id === item.material_id);
                const reqItem = data.requestItems.find((ri) => ri.id === item.request_item_id);
                const name = String(material?.name ?? 'Material');
                const sku = String(material?.sku ?? '');
                const unit = String(material?.unit_of_measure ?? reqItem?.unit_of_measure ?? '');
                const declared = Number(item.qty_declared || item.quantity || 0);
                const good = Number(item.qty_received_good || (item.condition === 'good' && returnRecord.status === 'verified' ? item.quantity : 0));
                const damaged = Number(item.qty_received_damaged || (item.condition === 'damaged' && returnRecord.status === 'verified' ? item.quantity : 0));
                const missing = Number(item.qty_missing || 0);

                return (
                  <tr key={String(item.id)}>
                    <td>
                      <strong>{name}</strong>
                    </td>
                    <td>{sku}</td>
                    <td style={{ textAlign: 'right' }}>{quantity(declared)} {unit}</td>
                    <td style={{ textAlign: 'right', color: good > 0 ? '#15803d' : 'inherit' }}>
                      {good > 0 ? `${quantity(good)} ${unit}` : '-'}
                    </td>
                    <td style={{ textAlign: 'right', color: damaged > 0 ? '#b91c1c' : 'inherit' }}>
                      {damaged > 0 ? `${quantity(damaged)} ${unit}` : '-'}
                    </td>
                    <td style={{ textAlign: 'right', color: missing > 0 ? '#b45309' : 'inherit' }}>
                      {missing > 0 ? `${quantity(missing)} ${unit}` : '-'}
                    </td>
                    <td>
                      {item.condition_notes ? (
                        <span>{String(item.condition_notes)}</span>
                      ) : (
                        <span style={{ textTransform: 'capitalize' }}>
                          {item.condition === 'good' ? 'Buen estado' : item.condition === 'damaged' ? 'Dañado' : String(item.condition)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="voucher-signatures">
          <div className="voucher-sign-box">
            <strong>{returnedName}</strong>
            <small>Firma y DNI — Responsable que Devuelve (Obra)</small>
          </div>
          <div className="voucher-sign-box">
            <strong>{verifiedName}</strong>
            <small>Firma y Sello — Verificado en Almacén</small>
          </div>
        </div>

        <div className="voucher-actions">
          <button type="button" className="button secondary" onClick={onClose}>
            Cerrar
          </button>
          <button type="button" className="button primary" onClick={handlePrint}>
            <Icon name="check" size={16} /> Imprimir Vale
          </button>
        </div>
      </div>
    </Dialog>
  );
}
