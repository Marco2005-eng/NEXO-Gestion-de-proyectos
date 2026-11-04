'use client';

import React, { useState } from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { mutateWorkspace } from '@/features/workspace/application/actions';
import { Dialog } from '@/features/workspace/components/dialog';
import { TransferVoucherModal } from './transfer-voucher-modal';
import { date, quantity } from '@/features/workspace/components/labels';
import { Icon } from '@/components/shared/icon';
import Link from 'next/link';

interface AdjustmentsViewProps {
  data: WorkspaceData;
}

interface NewAdjustmentItem {
  material_id: string;
  qty_delta: string;
  notes: string;
}

interface NewTransferItem {
  material_id: string;
  qty_requested: string;
  notes: string;
}

export function AdjustmentsView({ data }: AdjustmentsViewProps) {
  const [activeTab, setActiveTab] = useState<'adjustments' | 'transfers'>('adjustments');

  // Filtros
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [warehouseFilter, setWarehouseFilter] = useState<string>('all');
  const [search, setSearch] = useState('');

  // Modales
  const [showNewAdjustmentModal, setShowNewAdjustmentModal] = useState(false);
  const [showNewTransferModal, setShowNewTransferModal] = useState(false);
  const [activeTransferVoucher, setActiveTransferVoucher] = useState<Row | null>(null);
  const [rejectingAdjustment, setRejectingAdjustment] = useState<Row | null>(null);
  const [rejectingTransfer, setRejectingTransfer] = useState<Row | null>(null);
  const [receivingTransfer, setReceivingTransfer] = useState<Row | null>(null);

  // Estados de carga y feedback
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Formulario Nuevo Ajuste
  const [adjWarehouseId, setAdjWarehouseId] = useState('');
  const [adjReason, setAdjReason] = useState<'physical_count' | 'damage' | 'loss' | 'expiry' | 'error_correction' | 'return_damage'>('physical_count');
  const [adjNotes, setAdjNotes] = useState('');
  const [adjEvidencePath, setAdjEvidencePath] = useState('');
  const [adjItems, setAdjItems] = useState<NewAdjustmentItem[]>([
    { material_id: '', qty_delta: '', notes: '' },
  ]);

  // Formulario Nuevo Traslado
  const [trSourceWh, setTrSourceWh] = useState('');
  const [trTargetWh, setTrTargetWh] = useState('');
  const [trNotes, setTrNotes] = useState('');
  const [trItems, setTrItems] = useState<NewTransferItem[]>([
    { material_id: '', qty_requested: '', notes: '' },
  ]);

  // Formulario de Rechazo (Ajuste o Traslado)
  const [rejectionReason, setRejectionReason] = useState('');

  // Formulario de Recepción de Traslado
  const [receivedQtys, setReceivedQtys] = useState<Record<string, string>>({});

  const currentMember = data.members.find((m) => m.user_id === data.userId);
  const currentOrgId = data.organizations[0]?.id ? String(data.organizations[0].id) : '';

  const canManageStock = data.platformAdmin || data.grants.some((g) =>
    g.codes.includes('material.manage_stock') ||
    g.codes.includes('material.adjust') ||
    g.codes.includes('organization.manage')
  );

  const canApproveAdjustments = data.platformAdmin || data.grants.some((g) =>
    g.codes.includes('material.adjust_approve') ||
    g.codes.includes('organization.manage')
  );

  // Listas de datos
  const adjustments = (data.adjustments ?? []).filter((a) => {
    if (statusFilter !== 'all' && a.status !== statusFilter) return false;
    if (warehouseFilter !== 'all' && a.warehouse_id !== warehouseFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const num = String(a.adjustment_number || '').toLowerCase();
      const reason = String(a.reason || '').toLowerCase();
      if (!num.includes(q) && !reason.includes(q)) return false;
    }
    return true;
  });

  const transfers = (data.transfers ?? []).filter((t) => {
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (warehouseFilter !== 'all' && t.source_warehouse_id !== warehouseFilter && t.target_warehouse_id !== warehouseFilter) {
      return false;
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      const num = String(t.transfer_number || '').toLowerCase();
      if (!num.includes(q)) return false;
    }
    return true;
  });

  // Helper para obtener stock actual de un material en un almacén
  const getStockOnHand = (matId: string, whId: string): number => {
    if (!matId || !whId) return 0;
    const inv = data.inventory.find(
      (i) => String(i.material_id) === matId && String(i.warehouse_id) === whId
    );
    return Number(inv?.on_hand ?? 0);
  };

  // Helper de motivos de ajuste
  const reasonLabels: Record<string, string> = {
    physical_count: 'Conteo Físico / Inventario',
    damage: 'Merma / Deterioro',
    loss: 'Pérdida / Faltante',
    expiry: 'Vencimiento',
    error_correction: 'Corrección de Error',
    return_damage: 'Daño en Devolución',
  };

  // Helper de estados
  const statusBadges: Record<string, { label: string; color: string }> = {
    pending: { label: 'Pendiente', color: '#d97706' },
    approved: { label: 'Aprobado', color: '#2563eb' },
    rejected: { label: 'Rechazado', color: '#dc2626' },
    requested: { label: 'Solicitado', color: '#d97706' },
    in_transit: { label: 'En Tránsito', color: '#7c3aed' },
    received: { label: 'Recibido', color: '#059669' },
    with_discrepancy: { label: 'Con Discrepancia', color: '#ea580c' },
    closed: { label: 'Cerrado', color: '#059669' },
  };

  // Handlers para Crear Ajuste
  const handleAddAdjustmentItem = () => {
    setAdjItems([...adjItems, { material_id: '', qty_delta: '', notes: '' }]);
  };

  const handleRemoveAdjustmentItem = (idx: number) => {
    if (adjItems.length <= 1) return;
    setAdjItems(adjItems.filter((_, i) => i !== idx));
  };

  const handleAdjItemChange = (idx: number, field: keyof NewAdjustmentItem, value: string) => {
    const updated = [...adjItems];
    updated[idx][field] = value;
    setAdjItems(updated);
  };

  const submitCreateAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjWarehouseId) {
      setError('Selecciona un almacén.');
      return;
    }
    if (['damage', 'loss', 'expiry'].includes(adjReason) && !adjEvidencePath.trim()) {
      setError('Para mermas, pérdidas o vencimientos es obligatorio adjuntar un archivo de evidencia.');
      return;
    }
    const validItems = adjItems.filter((i) => i.material_id && Number(i.qty_delta) !== 0);
    if (validItems.length === 0) {
      setError('Ingresa al menos un material con variación distinta de cero.');
      return;
    }

    // Validar que el stock resultante no sea negativo
    for (const item of validItems) {
      const current = getStockOnHand(item.material_id, adjWarehouseId);
      const delta = Number(item.qty_delta);
      if (current + delta < 0) {
        setError(`El ajuste de ${delta} dejaría el stock en negativo (stock actual: ${current}).`);
        return;
      }
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const res = await mutateWorkspace('adjustment.create', {
        organization_id: currentOrgId,
        warehouse_id: adjWarehouseId,
        reason: adjReason,
        notes: adjNotes.trim() || null,
        evidence_file_path: adjEvidencePath.trim() || null,
        evidence_file_sha256: adjEvidencePath.trim() ? 'evidence-sha256' : null,
        items: validItems.map((i) => ({
          material_id: i.material_id,
          qty_delta: Number(i.qty_delta),
          notes: i.notes.trim() || null,
        })),
      });

      if (!res.ok) {
        setError(res.message);
      } else {
        setSuccess('Ajuste de inventario registrado y pendiente de aprobación.');
        setShowNewAdjustmentModal(false);
        setAdjWarehouseId('');
        setAdjReason('physical_count');
        setAdjNotes('');
        setAdjEvidencePath('');
        setAdjItems([{ material_id: '', qty_delta: '', notes: '' }]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  // Handlers para Decidir Ajuste (Aprobar / Rechazar)
  const handleApproveAdjustment = async (adj: Row) => {
    if (adj.created_by_member_id === currentMember?.id && !data.platformAdmin) {
      setError('Separación de Funciones (SoD): El aprobador debe ser distinto de quien registró el ajuste.');
      return;
    }
    if (!confirm(`¿Estás seguro de aprobar el ajuste ${adj.adjustment_number}? Las existencias se actualizarán de inmediato.`)) {
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const res = await mutateWorkspace('adjustment.decide', {
        id: adj.id,
        decision: 'approved',
      });
      if (!res.ok) setError(res.message);
      else setSuccess('Ajuste aprobado correctamente.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  const submitRejectAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingAdjustment) return;
    if (rejectionReason.trim().length < 10) {
      setError('El motivo de rechazo debe tener al menos 10 caracteres.');
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const res = await mutateWorkspace('adjustment.decide', {
        id: rejectingAdjustment.id,
        decision: 'rejected',
        reason: rejectionReason.trim(),
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        setSuccess('Ajuste rechazado.');
        setRejectingAdjustment(null);
        setRejectionReason('');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  // Handlers para Crear Traslado
  const handleAddTransferItem = () => {
    setTrItems([...trItems, { material_id: '', qty_requested: '', notes: '' }]);
  };

  const handleRemoveTransferItem = (idx: number) => {
    if (trItems.length <= 1) return;
    setTrItems(trItems.filter((_, i) => i !== idx));
  };

  const handleTrItemChange = (idx: number, field: keyof NewTransferItem, value: string) => {
    const updated = [...trItems];
    updated[idx][field] = value;
    setTrItems(updated);
  };

  const submitCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!trSourceWh || !trTargetWh) {
      setError('Selecciona almacén origen y destino.');
      return;
    }
    if (trSourceWh === trTargetWh) {
      setError('El almacén de origen y destino no pueden ser el mismo.');
      return;
    }
    const validItems = trItems.filter((i) => i.material_id && Number(i.qty_requested) > 0);
    if (validItems.length === 0) {
      setError('Ingresa al menos un material con cantidad mayor a cero.');
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const res = await mutateWorkspace('transfer.request', {
        organization_id: currentOrgId,
        source_warehouse_id: trSourceWh,
        target_warehouse_id: trTargetWh,
        notes: trNotes.trim() || null,
        items: validItems.map((i) => ({
          material_id: i.material_id,
          qty_requested: Number(i.qty_requested),
          notes: i.notes.trim() || null,
        })),
      });

      if (!res.ok) {
        setError(res.message);
      } else {
        setSuccess('Traslado solicitado con éxito.');
        setShowNewTransferModal(false);
        setTrSourceWh('');
        setTrTargetWh('');
        setTrNotes('');
        setTrItems([{ material_id: '', qty_requested: '', notes: '' }]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  // Handlers para Decidir Traslado
  const handleApproveTransfer = async (tr: Row) => {
    if (tr.requested_by_member_id === currentMember?.id && !data.platformAdmin) {
      setError('Separación de Funciones (SoD): El aprobador debe ser distinto de quien solicitó el traslado.');
      return;
    }
    if (!confirm(`¿Aprobar el traslado ${tr.transfer_number}?`)) return;

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const res = await mutateWorkspace('transfer.decide', {
        transfer_id: tr.id,
        decision: 'approved',
      });
      if (!res.ok) setError(res.message);
      else setSuccess('Traslado aprobado.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  const submitRejectTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingTransfer) return;
    if (rejectionReason.trim().length < 10) {
      setError('El motivo de rechazo debe tener al menos 10 caracteres.');
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const res = await mutateWorkspace('transfer.decide', {
        transfer_id: rejectingTransfer.id,
        decision: 'rejected',
        reason: rejectionReason.trim(),
      });
      if (!res.ok) {
        setError(res.message);
      } else {
        setSuccess('Traslado rechazado.');
        setRejectingTransfer(null);
        setRejectionReason('');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  // Handler para Despachar Traslado
  const handleDispatchTransfer = async (tr: Row) => {
    if (!confirm(`¿Despachar el traslado ${tr.transfer_number}? El inventario saldrá del almacén de origen y entrará en tránsito.`)) {
      return;
    }

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const res = await mutateWorkspace('transfer.dispatch', {
        transfer_id: tr.id,
      });
      if (!res.ok) setError(res.message);
      else setSuccess('Traslado despachado. El stock se encuentra ahora en tránsito.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  // Handler para Iniciar Recepción de Traslado
  const startReceivingTransfer = (tr: Row) => {
    setReceivingTransfer(tr);
    setError('');
    const items = (data.transferItems ?? []).filter((i) => i.transfer_id === tr.id);
    const initial: Record<string, string> = {};
    for (const item of items) {
      initial[String(item.id)] = String(item.qty_dispatched || item.qty_requested || 0);
    }
    setReceivedQtys(initial);
  };

  const submitReceiveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingTransfer) return;

    const items = (data.transferItems ?? []).filter((i) => i.transfer_id === receivingTransfer.id);
    const payloadItems = items.map((item) => ({
      item_id: item.id,
      material_id: item.material_id,
      qty_received: Number(receivedQtys[String(item.id)] ?? item.qty_dispatched),
    }));

    setBusy(true);
    setError('');
    setSuccess('');

    try {
      const res = await mutateWorkspace('transfer.receive', {
        transfer_id: receivingTransfer.id,
        items: payloadItems,
      });

      if (!res.ok) {
        setError(res.message);
      } else {
        setSuccess(
          res.data?.status === 'with_discrepancy'
            ? 'Recepción confirmada con discrepancias. Se ha generado un ajuste automático de pérdida.'
            : 'Recepción confirmada conforme. Traslado cerrado exitosamente.'
        );
        setReceivingTransfer(null);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="adjustments-view" style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Notificaciones */}
      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', padding: '10px 14px', borderRadius: 6, fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{error}</span>
          <button type="button" onClick={() => setError('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#991b1b', fontWeight: 700 }}>✕</button>
        </div>
      )}
      {success && (
        <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', color: '#166534', padding: '10px 14px', borderRadius: 6, fontSize: 13, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{success}</span>
          <button type="button" onClick={() => setSuccess('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#166534', fontWeight: 700 }}>✕</button>
        </div>
      )}

      {/* Barra de pestañas y botones de acción */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, borderBottom: '1px solid var(--border-color, #e2e8f0)', paddingBottom: 12 }}>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            className={`button ${activeTab === 'adjustments' ? 'primary' : 'secondary'}`}
            onClick={() => { setActiveTab('adjustments'); setStatusFilter('all'); }}
          >
            <Icon name="grid" size={16} /> Ajustes de Inventario ({(data.adjustments ?? []).length})
          </button>
          <button
            type="button"
            className={`button ${activeTab === 'transfers' ? 'primary' : 'secondary'}`}
            onClick={() => { setActiveTab('transfers'); setStatusFilter('all'); }}
          >
            <Icon name="file" size={16} /> Traslados entre Almacenes ({(data.transfers ?? []).length})
          </button>
        </div>

        <div>
          {activeTab === 'adjustments' && canManageStock && (
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setShowNewAdjustmentModal(true);
                setError('');
              }}
            >
              + Nuevo Ajuste
            </button>
          )}
          {activeTab === 'transfers' && canManageStock && (
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setShowNewTransferModal(true);
                setError('');
              }}
            >
              + Nuevo Traslado
            </button>
          )}
        </div>
      </div>

      {/* Filtros de búsqueda */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="search"
          placeholder="Buscar por código o número..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 240, padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-color, #cbd5e1)', fontSize: 13 }}
        />

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-color, #cbd5e1)', fontSize: 13 }}
        >
          <option value="all">Todos los estados</option>
          {activeTab === 'adjustments' ? (
            <>
              <option value="pending">Pendientes de aprobación</option>
              <option value="approved">Aprobados</option>
              <option value="rejected">Rechazados</option>
            </>
          ) : (
            <>
              <option value="requested">Solicitados</option>
              <option value="approved">Aprobados</option>
              <option value="in_transit">En tránsito</option>
              <option value="with_discrepancy">Con discrepancia</option>
              <option value="closed">Cerrados</option>
              <option value="rejected">Rechazados</option>
            </>
          )}
        </select>

        <select
          value={warehouseFilter}
          onChange={(e) => setWarehouseFilter(e.target.value)}
          style={{ padding: '6px 12px', borderRadius: 6, border: '1px solid var(--border-color, #cbd5e1)', fontSize: 13 }}
        >
          <option value="all">Todos los almacenes</option>
          {data.warehouses.map((w) => (
            <option key={String(w.id)} value={String(w.id)}>
              {String(w.name)}
            </option>
          ))}
        </select>
      </div>

      {/* TABLA DE AJUSTES */}
      {activeTab === 'adjustments' && (
        <div className="panel" style={{ overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: 'var(--bg-muted, #f8fafc)', borderBottom: '1px solid var(--border-color, #e2e8f0)', textAlign: 'left' }}>
                <th style={{ padding: '10px 12px' }}>N° Ajuste</th>
                <th style={{ padding: '10px 12px' }}>Fecha</th>
                <th style={{ padding: '10px 12px' }}>Almacén</th>
                <th style={{ padding: '10px 12px' }}>Motivo</th>
                <th style={{ padding: '10px 12px' }}>Estado</th>
                <th style={{ padding: '10px 12px' }}>Registrado por</th>
                <th style={{ padding: '10px 12px' }}>Evidencia</th>
                <th style={{ padding: '10px 12px', textAlign: 'right' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {adjustments.length === 0 ? (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted, #64748b)' }}>
                    No se encontraron ajustes de inventario con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                adjustments.map((adj) => {
                  const wh = data.warehouses.find((w) => w.id === adj.warehouse_id);
                  const creatorMember = data.members.find((m) => m.id === adj.created_by_member_id);
                  const creatorProfile = data.profiles.find((p) => p.id === creatorMember?.user_id);
                  const badge = statusBadges[String(adj.status)] ?? { label: String(adj.status), color: '#64748b' };
                  const isCreator = adj.created_by_member_id === currentMember?.id;

                  return (
                    <tr key={String(adj.id)} style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
                      <td style={{ padding: '10px 12px' }}>
                        <strong><code>{String(adj.adjustment_number)}</code></strong>
                      </td>
                      <td style={{ padding: '10px 12px' }}>{date(adj.created_at)}</td>
                      <td style={{ padding: '10px 12px' }}>{wh?.name ? String(wh.name) : '-'}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{ fontWeight: 500 }}>
                          {reasonLabels[String(adj.reason)] ?? String(adj.reason)}
                        </span>
                        {adj.notes && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted, #64748b)' }}>
                            {String(adj.notes)}
                          </div>
                        )}
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: 4,
                            fontSize: 11,
                            fontWeight: 600,
                            backgroundColor: `${badge.color}15`,
                            color: badge.color,
                            border: `1px solid ${badge.color}40`,
                          }}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        {creatorProfile?.display_name ? String(creatorProfile.display_name) : 'Usuario'}
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        {adj.evidence_file_path ? (
                          <span style={{ fontSize: 11, color: '#2563eb', display: 'flex', alignItems: 'center', gap: 4 }}>
                            <Icon name="file" size={12} /> Adjunta
                          </span>
                        ) : (
                          <span style={{ fontSize: 11, color: 'var(--text-muted, #94a3b8)' }}>No requerida</span>
                        )}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        {adj.status === 'pending' && canApproveAdjustments && (
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              type="button"
                              className="button primary small"
                              disabled={busy || (isCreator && !data.platformAdmin)}
                              title={isCreator && !data.platformAdmin ? 'No puedes auto-aprobar tu propio ajuste (SoD)' : 'Aprobar ajuste'}
                              onClick={() => handleApproveAdjustment(adj)}
                            >
                              Aprobar
                            </button>
                            <button
                              type="button"
                              className="button secondary small"
                              disabled={busy}
                              onClick={() => {
                                setRejectingAdjustment(adj);
                                setRejectionReason('');
                                setError('');
                              }}
                            >
                              Rechazar
                            </button>
                          </div>
                        )}
                        {adj.status === 'rejected' && adj.rejection_reason && (
                          <span style={{ fontSize: 11, color: '#dc2626' }} title={String(adj.rejection_reason)}>
                            Motivo registrado
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TABLA DE TRASLADOS */}
      {activeTab === 'transfers' && (
        <div className="panel" style={{ overflowX: 'auto' }}>
          <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
            <thead>
              <tr style={{ background: 'var(--bg-muted, #f8fafc)', borderBottom: '1px solid var(--border-color, #e2e8f0)', textAlign: 'left' }}>
                <th style={{ padding: '10px 12px' }}>N° Guía</th>
                <th style={{ padding: '10px 12px' }}>Fecha</th>
                <th style={{ padding: '10px 12px' }}>Origen</th>
                <th style={{ padding: '10px 12px' }}>Destino</th>
                <th style={{ padding: '10px 12px' }}>Estado</th>
                <th style={{ padding: '10px 12px' }}>Solicitado por</th>
                <th style={{ padding: '10px 12px', textAlign: 'right' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {transfers.length === 0 ? (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 32, color: 'var(--text-muted, #64748b)' }}>
                    No se encontraron traslados de almacén con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                transfers.map((tr) => {
                  const sourceWh = data.warehouses.find((w) => w.id === tr.source_warehouse_id);
                  const targetWh = data.warehouses.find((w) => w.id === tr.target_warehouse_id);
                  const reqMember = data.members.find((m) => m.id === tr.requested_by_member_id);
                  const reqProfile = data.profiles.find((p) => p.id === reqMember?.user_id);
                  const badge = statusBadges[String(tr.status)] ?? { label: String(tr.status), color: '#64748b' };
                  const isRequester = tr.requested_by_member_id === currentMember?.id;

                  return (
                    <tr key={String(tr.id)} style={{ borderBottom: '1px solid var(--border-color, #e2e8f0)' }}>
                      <td style={{ padding: '10px 12px' }}>
                        <strong><code>{String(tr.transfer_number)}</code></strong>
                      </td>
                      <td style={{ padding: '10px 12px' }}>{date(tr.created_at)}</td>
                      <td style={{ padding: '10px 12px' }}>{sourceWh?.name ? String(sourceWh.name) : '-'}</td>
                      <td style={{ padding: '10px 12px' }}>{targetWh?.name ? String(targetWh.name) : '-'}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <span
                          style={{
                            display: 'inline-block',
                            padding: '2px 8px',
                            borderRadius: 4,
                            fontSize: 11,
                            fontWeight: 600,
                            backgroundColor: `${badge.color}15`,
                            color: badge.color,
                            border: `1px solid ${badge.color}40`,
                          }}
                        >
                          {badge.label}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        {reqProfile?.display_name ? String(reqProfile.display_name) : 'Solicitante'}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: 6 }}>
                          <button
                            type="button"
                            className="button secondary small"
                            onClick={() => setActiveTransferVoucher(tr)}
                          >
                            <Icon name="file" size={12} /> Guía
                          </button>

                          {/* Acciones para requested */}
                          {tr.status === 'requested' && canManageStock && (
                            <>
                              <button
                                type="button"
                                className="button primary small"
                                disabled={busy || (isRequester && !data.platformAdmin)}
                                title={isRequester && !data.platformAdmin ? 'No puedes auto-aprobar tu solicitud (SoD)' : 'Aprobar traslado'}
                                onClick={() => handleApproveTransfer(tr)}
                              >
                                Aprobar
                              </button>
                              <button
                                type="button"
                                className="button secondary small"
                                disabled={busy}
                                onClick={() => {
                                  setRejectingTransfer(tr);
                                  setRejectionReason('');
                                  setError('');
                                }}
                              >
                                Rechazar
                              </button>
                            </>
                          )}

                          {/* Acciones para approved: Despacho */}
                          {tr.status === 'approved' && canManageStock && (
                            <button
                              type="button"
                              className="button primary small"
                              disabled={busy}
                              style={{ background: '#7c3aed', borderColor: '#7c3aed' }}
                              onClick={() => handleDispatchTransfer(tr)}
                            >
                              Despachar
                            </button>
                          )}

                          {/* Acciones para in_transit: Recepción en destino */}
                          {tr.status === 'in_transit' && canManageStock && (
                            <button
                              type="button"
                              className="button primary small"
                              disabled={busy}
                              onClick={() => startReceivingTransfer(tr)}
                            >
                              Recibir en Destino
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL: NUEVO AJUSTE DE INVENTARIO */}
      {showNewAdjustmentModal && (
        <Dialog title="Registrar Ajuste de Inventario" wide onClose={() => setShowNewAdjustmentModal(false)}>
          <form onSubmit={submitCreateAdjustment} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Almacén a Ajustar *
                </label>
                <select
                  required
                  value={adjWarehouseId}
                  onChange={(e) => setAdjWarehouseId(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="">-- Seleccionar almacén --</option>
                  {data.warehouses.map((w) => (
                    <option key={String(w.id)} value={String(w.id)}>
                      {String(w.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Motivo del Ajuste *
                </label>
                <select
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value as any)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="physical_count">Conteo Físico / Inventario</option>
                  <option value="damage">Merma / Deterioro (Evidencia requerida)</option>
                  <option value="loss">Pérdida / Faltante (Evidencia requerida)</option>
                  <option value="expiry">Vencimiento (Evidencia requerida)</option>
                  <option value="error_correction">Corrección de Error</option>
                  <option value="return_damage">Daño en Devolución</option>
                </select>
              </div>
            </div>

            {/* Evidencia obligatoria para merma, pérdida o vencimiento */}
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Archivo de Evidencia Fotográfica / Documental {['damage', 'loss', 'expiry'].includes(adjReason) && <span style={{ color: '#dc2626' }}>* (Obligatorio)</span>}
              </label>
              <input
                type="text"
                placeholder={['damage', 'loss', 'expiry'].includes(adjReason) ? 'Ruta o nombre de comprobante/acta fotográfica...' : 'Opcional para otros motivos...'}
                value={adjEvidencePath}
                required={['damage', 'loss', 'expiry'].includes(adjReason)}
                onChange={(e) => setAdjEvidencePath(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
              <span style={{ fontSize: 11, color: 'var(--text-muted, #64748b)' }}>
                Se almacenará en el bucket seguro <code>adjustment-evidence</code>.
              </span>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Notas / Justificación del Ajuste
              </label>
              <textarea
                rows={2}
                placeholder="Detalle o circunstancia del ajuste..."
                value={adjNotes}
                onChange={(e) => setAdjNotes(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Materiales y Variaciones (+ / -) *</label>
                <button type="button" className="button secondary small" onClick={handleAddAdjustmentItem}>
                  + Añadir Ítem
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {adjItems.map((item, idx) => {
                  const currentStock = adjWarehouseId ? getStockOnHand(item.material_id, adjWarehouseId) : 0;
                  const deltaNum = Number(item.qty_delta || 0);
                  const resultingStock = currentStock + deltaNum;
                  const isNegative = resultingStock < 0;

                  return (
                    <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 2fr auto', gap: 8, alignItems: 'center', background: '#f8fafc', padding: 8, borderRadius: 6 }}>
                      <select
                        required
                        value={item.material_id}
                        onChange={(e) => handleAdjItemChange(idx, 'material_id', e.target.value)}
                        style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                      >
                        <option value="">-- Material --</option>
                        {data.materials.map((m) => (
                          <option key={String(m.id)} value={String(m.id)}>
                            {String(m.name)} ({String(m.sku)})
                          </option>
                        ))}
                      </select>

                      <div style={{ fontSize: 12, textAlign: 'center' }}>
                        <span style={{ color: '#64748b' }}>Actual:</span> <strong>{currentStock}</strong>
                      </div>

                      <div>
                        <input
                          type="number"
                          step="any"
                          required
                          placeholder="+ / - Cant."
                          value={item.qty_delta}
                          onChange={(e) => handleAdjItemChange(idx, 'qty_delta', e.target.value)}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                        />
                        <div style={{ fontSize: 10, marginTop: 2, color: isNegative ? '#dc2626' : '#059669', fontWeight: 600 }}>
                          Resultante: {resultingStock}
                        </div>
                      </div>

                      <input
                        type="text"
                        placeholder="Nota ítem..."
                        value={item.notes}
                        onChange={(e) => handleAdjItemChange(idx, 'notes', e.target.value)}
                        style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                      />

                      <button
                        type="button"
                        onClick={() => handleRemoveAdjustmentItem(idx)}
                        disabled={adjItems.length <= 1}
                        style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', padding: 4 }}
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" className="button secondary" onClick={() => setShowNewAdjustmentModal(false)}>
                Cancelar
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? 'Registrando...' : 'Registrar Ajuste'}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: NUEVO TRASLADO */}
      {showNewTransferModal && (
        <Dialog title="Solicitar Traslado de Almacén" wide onClose={() => setShowNewTransferModal(false)}>
          <form onSubmit={submitCreateTransfer} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Almacén de Origen *
                </label>
                <select
                  required
                  value={trSourceWh}
                  onChange={(e) => setTrSourceWh(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="">-- Seleccionar origen --</option>
                  {data.warehouses.map((w) => (
                    <option key={String(w.id)} value={String(w.id)}>
                      {String(w.name)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                  Almacén de Destino *
                </label>
                <select
                  required
                  value={trTargetWh}
                  onChange={(e) => setTrTargetWh(e.target.value)}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
                >
                  <option value="">-- Seleccionar destino --</option>
                  {data.warehouses.map((w) => (
                    <option key={String(w.id)} value={String(w.id)} disabled={String(w.id) === trSourceWh}>
                      {String(w.name)} {String(w.id) === trSourceWh ? '(Mismo que origen)' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Motivo / Justificación del Traslado
              </label>
              <textarea
                rows={2}
                placeholder="Razón del traslado entre almacenes..."
                value={trNotes}
                onChange={(e) => setTrNotes(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
            </div>

            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <label style={{ fontSize: 12, fontWeight: 600 }}>Materiales a Trasladar *</label>
                <button type="button" className="button secondary small" onClick={handleAddTransferItem}>
                  + Añadir Ítem
                </button>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {trItems.map((item, idx) => {
                  const stockOrigin = trSourceWh ? getStockOnHand(item.material_id, trSourceWh) : 0;
                  const qtyReq = Number(item.qty_requested || 0);
                  const exceeds = qtyReq > stockOrigin;

                  return (
                    <div key={idx} style={{ display: 'grid', gridTemplateColumns: '2fr 1fr 1fr 2fr auto', gap: 8, alignItems: 'center', background: '#f8fafc', padding: 8, borderRadius: 6 }}>
                      <select
                        required
                        value={item.material_id}
                        onChange={(e) => handleTrItemChange(idx, 'material_id', e.target.value)}
                        style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                      >
                        <option value="">-- Material --</option>
                        {data.materials.map((m) => (
                          <option key={String(m.id)} value={String(m.id)}>
                            {String(m.name)} ({String(m.sku)})
                          </option>
                        ))}
                      </select>

                      <div style={{ fontSize: 12, textAlign: 'center' }}>
                        <span style={{ color: '#64748b' }}>Disp. Origen:</span> <strong>{stockOrigin}</strong>
                      </div>

                      <div>
                        <input
                          type="number"
                          step="any"
                          min="0.0001"
                          required
                          placeholder="Cantidad"
                          value={item.qty_requested}
                          onChange={(e) => handleTrItemChange(idx, 'qty_requested', e.target.value)}
                          style={{ width: '100%', padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                        />
                        {exceeds && (
                          <div style={{ fontSize: 10, color: '#dc2626', fontWeight: 600 }}>
                            Excede stock ({stockOrigin})
                          </div>
                        )}
                      </div>

                      <input
                        type="text"
                        placeholder="Nota..."
                        value={item.notes}
                        onChange={(e) => handleTrItemChange(idx, 'notes', e.target.value)}
                        style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                      />

                      <button
                        type="button"
                        onClick={() => handleRemoveTransferItem(idx)}
                        disabled={trItems.length <= 1}
                        style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', padding: 4 }}
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" className="button secondary" onClick={() => setShowNewTransferModal(false)}>
                Cancelar
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? 'Solicitando...' : 'Solicitar Traslado'}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: RECHAZAR AJUSTE */}
      {rejectingAdjustment && (
        <Dialog title={`Rechazar Ajuste ${rejectingAdjustment.adjustment_number}`} onClose={() => setRejectingAdjustment(null)}>
          <form onSubmit={submitRejectAdjustment} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 13, color: 'var(--text-muted, #64748b)' }}>
              Indica la justificación formal del rechazo. Este motivo quedará registrado en auditoría inmutable.
            </p>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Motivo de Rechazo * (mínimo 10 caracteres)
              </label>
              <textarea
                required
                rows={3}
                minLength={10}
                placeholder="Explica la razón del rechazo..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
              <span style={{ fontSize: 11, color: rejectionReason.trim().length >= 10 ? '#059669' : '#dc2626' }}>
                {rejectionReason.trim().length} / 10 caracteres mínimos
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" className="button secondary" onClick={() => setRejectingAdjustment(null)}>
                Cancelar
              </button>
              <button type="submit" className="button secondary" style={{ color: '#dc2626', borderColor: '#fca5a5' }} disabled={busy || rejectionReason.trim().length < 10}>
                Confirmar Rechazo
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: RECHAZAR TRASLADO */}
      {rejectingTransfer && (
        <Dialog title={`Rechazar Traslado ${rejectingTransfer.transfer_number}`} onClose={() => setRejectingTransfer(null)}>
          <form onSubmit={submitRejectTransfer} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <p style={{ fontSize: 13, color: 'var(--text-muted, #64748b)' }}>
              Indica la justificación formal del rechazo. Este motivo quedará registrado en auditoría inmutable.
            </p>
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                Motivo de Rechazo * (mínimo 10 caracteres)
              </label>
              <textarea
                required
                rows={3}
                minLength={10}
                placeholder="Explica la razón del rechazo..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1' }}
              />
              <span style={{ fontSize: 11, color: rejectionReason.trim().length >= 10 ? '#059669' : '#dc2626' }}>
                {rejectionReason.trim().length} / 10 caracteres mínimos
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" className="button secondary" onClick={() => setRejectingTransfer(null)}>
                Cancelar
              </button>
              <button type="submit" className="button secondary" style={{ color: '#dc2626', borderColor: '#fca5a5' }} disabled={busy || rejectionReason.trim().length < 10}>
                Confirmar Rechazo
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: RECIBIR TRASLADO EN DESTINO */}
      {receivingTransfer && (
        <Dialog title={`Confirmar Recepción de Traslado ${receivingTransfer.transfer_number}`} wide onClose={() => setReceivingTransfer(null)}>
          <form onSubmit={submitReceiveTransfer} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p style={{ fontSize: 13, color: 'var(--text-muted, #64748b)' }}>
              Confirma las cantidades efectivamente recibidas en el almacén de destino. Si existe algún faltante o sobrante, el sistema registrará una discrepancia y creará un ajuste de pérdida automático para conciliar.
            </p>

            <table className="data-table" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0' }}>
                  <th style={{ padding: 8, textAlign: 'left' }}>Material</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Despachado</th>
                  <th style={{ padding: 8, textAlign: 'right', width: 140 }}>Cant. Recibida</th>
                  <th style={{ padding: 8, textAlign: 'right' }}>Diferencia</th>
                </tr>
              </thead>
              <tbody>
                {(data.transferItems ?? [])
                  .filter((i) => i.transfer_id === receivingTransfer.id)
                  .map((item) => {
                    const mat = data.materials.find((m) => m.id === item.material_id);
                    const disp = Number(item.qty_dispatched || item.qty_requested || 0);
                    const rec = Number(receivedQtys[String(item.id)] ?? disp);
                    const diff = disp - rec;

                    return (
                      <tr key={String(item.id)} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td style={{ padding: 8 }}>
                          <strong>{mat?.name ? String(mat.name) : 'Material'}</strong>
                          <div style={{ fontSize: 11, color: '#64748b' }}>SKU: {mat?.sku ? String(mat.sku) : '-'}</div>
                        </td>
                        <td style={{ padding: 8, textAlign: 'right' }}>{quantity(disp)}</td>
                        <td style={{ padding: 8, textAlign: 'right' }}>
                          <input
                            type="number"
                            step="any"
                            min="0"
                            required
                            value={receivedQtys[String(item.id)] ?? String(disp)}
                            onChange={(e) =>
                              setReceivedQtys({
                                ...receivedQtys,
                                [String(item.id)]: e.target.value,
                              })
                            }
                            style={{ width: 110, padding: '4px 8px', borderRadius: 4, border: '1px solid #cbd5e1', textAlign: 'right' }}
                          />
                        </td>
                        <td style={{ padding: 8, textAlign: 'right', color: diff !== 0 ? '#dc2626' : 'inherit', fontWeight: diff !== 0 ? 600 : 'normal' }}>
                          {diff !== 0 ? `-${quantity(Math.abs(diff))}` : '0'}
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
              <button type="button" className="button secondary" onClick={() => setReceivingTransfer(null)}>
                Cancelar
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? 'Confirmando...' : 'Confirmar Recepción'}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: GUÍA DE TRASLADO IMPRIMIBLE */}
      {activeTransferVoucher && (
        <TransferVoucherModal
          transfer={activeTransferVoucher}
          data={data}
          onClose={() => setActiveTransferVoucher(null)}
        />
      )}
    </div>
  );
}
