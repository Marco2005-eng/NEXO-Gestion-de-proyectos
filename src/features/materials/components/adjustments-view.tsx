'use client';

import React, { useState } from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { mutateWorkspace } from '@/features/workspace/application/actions';
import {
  getAdjustmentEvidenceUrlAction,
  uploadAdjustmentEvidenceAction,
} from '@/features/purchases/application/actions';
import { Dialog } from '@/features/workspace/components/dialog';
import { TransferVoucherModal } from './transfer-voucher-modal';
import { date, quantity } from '@/features/workspace/components/labels';
import { Icon } from '@/components/shared/icon';
import { useWorkspaceSelection } from '@/features/workspace/components/selection-provider';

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
  const [adjReason, setAdjReason] = useState<
    'physical_count' | 'damage' | 'loss' | 'expiry' | 'error_correction' | 'return_damage'
  >('physical_count');
  const [adjNotes, setAdjNotes] = useState('');
  const [adjEvidenceFile, setAdjEvidenceFile] = useState<File | null>(null);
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

  const { organizationId: selectedOrgId, projectId: selectedProjectId } = useWorkspaceSelection();
  const currentOrgId = selectedOrgId || (data.organizations[0]?.id ? String(data.organizations[0].id) : '');
  const projectWarehouses = data.warehouses.filter(w => w.organization_id === currentOrgId && w.project_id && w.is_active !== false);
  const scopedWarehouses = projectWarehouses.filter(w => selectedProjectId === 'all' || w.project_id === selectedProjectId);
  const currentMember = data.members.find(m => m.user_id === data.userId && (!currentOrgId || m.organization_id === currentOrgId));

  const canManageStock =
    data.platformAdmin ||
    data.grants.some(
      g =>
        g.codes.includes('material.manage_stock') ||
        g.codes.includes('material.adjust') ||
        g.codes.includes('organization.manage')
    );

  const canApproveAdjustments =
    data.platformAdmin ||
    data.grants.some(
      g => g.codes.includes('material.adjust_approve') || g.codes.includes('organization.manage')
    );

  // Listas de datos
  const adjustments = (data.adjustments ?? []).filter(a => {
    if (!scopedWarehouses.some(w => w.id === a.warehouse_id)) return false;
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

  const transfers = (data.transfers ?? []).filter(t => {
    if (!scopedWarehouses.some(w => w.id === t.source_warehouse_id || w.id === t.target_warehouse_id)) return false;
    if (statusFilter !== 'all' && t.status !== statusFilter) return false;
    if (
      warehouseFilter !== 'all' &&
      t.source_warehouse_id !== warehouseFilter &&
      t.target_warehouse_id !== warehouseFilter
    ) {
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
      i => String(i.material_id) === matId && String(i.warehouse_id) === whId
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
    if (['damage', 'loss', 'expiry'].includes(adjReason) && !adjEvidenceFile) {
      setError('Para mermas, pérdidas o vencimientos es obligatorio adjuntar una foto o PDF de evidencia.');
      return;
    }
    const validItems = adjItems.filter(i => i.material_id && Number(i.qty_delta) !== 0);
    if (validItems.length === 0) {
      setError('Ingresa al menos un material con variación distinta de cero.');
      return;
    }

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
      let evidencePath: string | null = null;
      let evidenceHash: string | null = null;

      if (adjEvidenceFile) {
        const fd = new FormData();
        fd.append('file', adjEvidenceFile);
        fd.append('organization_id', currentOrgId);
        const uploadRes = await uploadAdjustmentEvidenceAction(fd);
        if (!uploadRes.ok) {
          setError(uploadRes.message || 'No se pudo subir el archivo de evidencia.');
          setBusy(false);
          return;
        }
        evidencePath = uploadRes.path || null;
        evidenceHash = uploadRes.sha256 || null;
      }

      const res = await mutateWorkspace('adjustment.create', {
        organization_id: currentOrgId,
        warehouse_id: adjWarehouseId,
        reason: adjReason,
        notes: adjNotes.trim() || null,
        evidence_file_path: evidencePath,
        evidence_file_sha256: evidenceHash,
        items: validItems.map(i => ({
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
        setAdjEvidenceFile(null);
        setAdjItems([{ material_id: '', qty_delta: '', notes: '' }]);
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Error inesperado.');
    } finally {
      setBusy(false);
    }
  };

  const handleApproveAdjustment = async (adj: Row) => {
    if (adj.created_by_member_id === currentMember?.id && !data.platformAdmin) {
      setError('Separación de Funciones (SoD): El aprobador debe ser distinto de quien registró el ajuste.');
      return;
    }
    if (
      !confirm(
        `¿Estás seguro de aprobar el ajuste ${adj.adjustment_number}? Las existencias se actualizarán de inmediato.`
      )
    ) {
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
    const validItems = trItems.filter(i => i.material_id && Number(i.qty_requested) > 0);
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
        items: validItems.map(i => ({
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

  const handleDispatchTransfer = async (tr: Row) => {
    if (
      !confirm(
        `¿Despachar el traslado ${tr.transfer_number}? El inventario saldrá del almacén de origen y entrará en tránsito.`
      )
    ) {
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

  const startReceivingTransfer = (tr: Row) => {
    setReceivingTransfer(tr);
    setError('');
    const items = (data.transferItems ?? []).filter(i => i.transfer_id === tr.id);
    const initial: Record<string, string> = {};
    for (const item of items) {
      initial[String(item.id)] = String(item.qty_dispatched || item.qty_requested || 0);
    }
    setReceivedQtys(initial);
  };

  const submitReceiveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingTransfer) return;

    const items = (data.transferItems ?? []).filter(i => i.transfer_id === receivingTransfer.id);
    const payloadItems = items.map(item => ({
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
    <div className="adjustments-view" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* Notificaciones */}
      {error && (
        <div
          className="notice"
          role="alert"
          style={{
            background: '#fef2f2',
            borderColor: '#fecaca',
            color: '#991b1b',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 0,
          }}
        >
          <strong>{error}</strong>
          <button
            type="button"
            className="icon-button"
            onClick={() => setError('')}
            aria-label="Cerrar alerta"
          >
            ✕
          </button>
        </div>
      )}
      {success && (
        <div
          className="notice team-success"
          role="status"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 0,
          }}
        >
          <strong>{success}</strong>
          <button
            type="button"
            className="icon-button"
            onClick={() => setSuccess('')}
            aria-label="Cerrar aviso"
          >
            ✕
          </button>
        </div>
      )}

      {/* Barra de pestañas y botones de acción */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div className="tabs" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={activeTab === 'adjustments' ? 'selected' : ''}
            onClick={() => {
              setActiveTab('adjustments');
              setStatusFilter('all');
            }}
          >
            Ajustes de Inventario ({(data.adjustments ?? []).length})
          </button>
          <button
            type="button"
            className={activeTab === 'transfers' ? 'selected' : ''}
            onClick={() => {
              setActiveTab('transfers');
              setStatusFilter('all');
            }}
          >
            Traslados entre Almacenes ({(data.transfers ?? []).length})
          </button>
        </div>

        <div className="page-actions">
          {activeTab === 'adjustments' && canManageStock && (
            <button
              type="button"
              className="button primary"
              onClick={() => {
                setShowNewAdjustmentModal(true);
                setError('');
              }}
            >
              <Icon name="plus" size={17} /> Nuevo Ajuste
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
              <Icon name="plus" size={17} /> Nuevo Traslado
            </button>
          )}
        </div>
      </div>

      {/* Filtros de búsqueda */}
      <div className="toolbar" style={{ margin: 0 }}>
        <label className="search-field">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder="Buscar por código o motivo…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>

        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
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

        <select value={warehouseFilter} onChange={e => setWarehouseFilter(e.target.value)}>
          <option value="all">Todos los almacenes</option>
          {scopedWarehouses.map(w => (
            <option key={String(w.id)} value={String(w.id)}>
              {String(w.name)}
            </option>
          ))}
        </select>
      </div>

      {/* TABLA DE AJUSTES */}
      {activeTab === 'adjustments' && (
        <div className="panel table-panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>N° Ajuste</th>
                  <th>Fecha</th>
                  <th>Almacén</th>
                  <th>Motivo</th>
                  <th>Estado</th>
                  <th>Registrado por</th>
                  <th>Evidencia</th>
                  <th style={{ textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {adjustments.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 36 }} className="muted">
                      No se encontraron ajustes de inventario con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  adjustments.map(adj => {
                    const wh = data.warehouses.find(w => w.id === adj.warehouse_id);
                    const creatorMember = data.members.find(m => m.id === adj.created_by_member_id);
                    const creatorProfile = data.profiles.find(p => p.id === creatorMember?.user_id);
                    const badge = statusBadges[String(adj.status)] ?? {
                      label: String(adj.status),
                      color: '#64748b',
                    };
                    const isCreator = adj.created_by_member_id === currentMember?.id;

                    return (
                      <tr key={String(adj.id)}>
                        <td>
                          <strong style={{ color: 'var(--text)' }}>
                            <code>{String(adj.adjustment_number)}</code>
                          </strong>
                        </td>
                        <td>{date(adj.created_at)}</td>
                        <td>{wh?.name ? String(wh.name) : '-'}</td>
                        <td>
                          <strong style={{ color: 'var(--text)' }}>
                            {reasonLabels[String(adj.reason)] ?? String(adj.reason)}
                          </strong>
                          {adj.notes && (
                            <small className="table-subtitle">{String(adj.notes)}</small>
                          )}
                        </td>
                        <td>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '3px 9px',
                              borderRadius: 6,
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
                        <td>
                          {creatorProfile?.display_name
                            ? String(creatorProfile.display_name)
                            : 'Usuario'}
                        </td>
                        <td>
                          {adj.evidence_file_path ? (
                            <button
                              type="button"
                              className="button secondary small"
                              onClick={async () => {
                                const res = await getAdjustmentEvidenceUrlAction(String(adj.evidence_file_path));
                                if (res.ok && res.url) window.open(res.url, '_blank', 'noopener,noreferrer');
                                else setError(res.message || 'No se pudo abrir la evidencia.');
                              }}
                            >
                              <Icon name="documents" size={14} /> Ver evidencia
                            </button>
                          ) : (
                            <span className="muted">No requerida</span>
                          )}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          {adj.status === 'pending' && canApproveAdjustments && (
                            <div style={{ display: 'inline-flex', gap: 6 }}>
                              <button
                                type="button"
                                className="button primary small"
                                disabled={busy || (isCreator && !data.platformAdmin)}
                                title={
                                  isCreator && !data.platformAdmin
                                    ? 'No puedes auto-aprobar tu propio ajuste (SoD)'
                                    : 'Aprobar ajuste'
                                }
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
                            <span
                              style={{ fontSize: 11, color: '#dc2626', fontWeight: 600 }}
                              title={String(adj.rejection_reason)}
                            >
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
        </div>
      )}

      {/* TABLA DE TRASLADOS */}
      {activeTab === 'transfers' && (
        <div className="panel table-panel">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>N° Guía</th>
                  <th>Fecha</th>
                  <th>Origen</th>
                  <th>Destino</th>
                  <th>Estado</th>
                  <th>Solicitado por</th>
                  <th style={{ textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {transfers.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: 36 }} className="muted">
                      No se encontraron traslados de almacén con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  transfers.map(tr => {
                    const sourceWh = data.warehouses.find(w => w.id === tr.source_warehouse_id);
                    const targetWh = data.warehouses.find(w => w.id === tr.target_warehouse_id);
                    const reqMember = data.members.find(m => m.id === tr.requested_by_member_id);
                    const reqProfile = data.profiles.find(p => p.id === reqMember?.user_id);
                    const badge = statusBadges[String(tr.status)] ?? {
                      label: String(tr.status),
                      color: '#64748b',
                    };
                    const isRequester = tr.requested_by_member_id === currentMember?.id;

                    return (
                      <tr key={String(tr.id)}>
                        <td>
                          <strong style={{ color: 'var(--text)' }}>
                            <code>{String(tr.transfer_number)}</code>
                          </strong>
                        </td>
                        <td>{date(tr.created_at)}</td>
                        <td>{sourceWh?.name ? String(sourceWh.name) : '-'}</td>
                        <td>{targetWh?.name ? String(targetWh.name) : '-'}</td>
                        <td>
                          <span
                            style={{
                              display: 'inline-block',
                              padding: '3px 9px',
                              borderRadius: 6,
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
                        <td>
                          {reqProfile?.display_name
                            ? String(reqProfile.display_name)
                            : 'Solicitante'}
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <div style={{ display: 'inline-flex', gap: 6 }}>
                            <button
                              type="button"
                              className="button secondary small"
                              onClick={() => setActiveTransferVoucher(tr)}
                            >
                              <Icon name="documents" size={14} /> Guía
                            </button>

                            {tr.status === 'requested' && canManageStock && (
                              <>
                                <button
                                  type="button"
                                  className="button primary small"
                                  disabled={busy || (isRequester && !data.platformAdmin)}
                                  title={
                                    isRequester && !data.platformAdmin
                                      ? 'No puedes auto-aprobar tu solicitud (SoD)'
                                      : 'Aprobar traslado'
                                  }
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

                            {tr.status === 'approved' && canManageStock && (
                              <button
                                type="button"
                                className="button primary small"
                                disabled={busy}
                                onClick={() => handleDispatchTransfer(tr)}
                              >
                                Despachar
                              </button>
                            )}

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
        </div>
      )}

      {/* MODAL: NUEVO AJUSTE DE INVENTARIO */}
      {showNewAdjustmentModal && (
        <Dialog
          title="Registrar Ajuste de Inventario"
          wide
          onClose={() => setShowNewAdjustmentModal(false)}
        >
          <form className="editor-form" onSubmit={submitCreateAdjustment}>
            <div className="form-grid">
              <div className="form-section-header full">
                <span className="request-step">01</span>
                <div>
                  <h3>Almacén, motivo y sustento</h3>
                  <p>Selecciona el almacén donde se aplicará la corrección e indica el motivo auditado.</p>
                </div>
              </div>

              <label>
                <span>
                  Almacén a ajustar <span className="required">*</span>
                </span>
                <select
                  required
                  value={adjWarehouseId}
                  onChange={e => setAdjWarehouseId(e.target.value)}
                >
                  <option value="">Selecciona un almacén</option>
                  {scopedWarehouses.map(w => (
                    <option key={String(w.id)} value={String(w.id)}>
                      {String(w.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>
                  Motivo del ajuste <span className="required">*</span>
                </span>
                <select
                  required
                  value={adjReason}
                  onChange={e => setAdjReason(e.target.value as any)}
                >
                  <option value="physical_count">Conteo Físico / Inventario</option>
                  <option value="damage">Merma / Deterioro (Evidencia requerida)</option>
                  <option value="loss">Pérdida / Faltante (Evidencia requerida)</option>
                  <option value="expiry">Vencimiento (Evidencia requerida)</option>
                  <option value="error_correction">Corrección de Error</option>
                  <option value="return_damage">Daño en Devolución</option>
                </select>
              </label>

              <div className="full">
                <label className="document-upload-box">
                  <span className="document-upload-icon">
                    <Icon name="documents" size={22} />
                  </span>
                  <strong>
                    Foto o acta de evidencia{' '}
                    {['damage', 'loss', 'expiry'].includes(adjReason) && (
                      <span className="required">* (Obligatorio)</span>
                    )}
                  </strong>
                  <span>
                    {adjEvidenceFile
                      ? `✓ ${adjEvidenceFile.name} (${Math.max(1, Math.round(adjEvidenceFile.size / 1024))} KB)`
                      : 'Haz clic para adjuntar foto o PDF (JPG, PNG, WEBP, PDF · máx. 20 MB)'}
                  </span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    onChange={e => setAdjEvidenceFile(e.target.files?.[0] ?? null)}
                  />
                </label>
                {adjEvidenceFile && (
                  <div style={{ marginTop: 6, display: 'flex', justifyContent: 'flex-end' }}>
                    <button
                      type="button"
                      className="button secondary small"
                      onClick={() => setAdjEvidenceFile(null)}
                    >
                      Quitar archivo
                    </button>
                  </div>
                )}
              </div>

              <label className="full">
                <span>Notas y justificación del ajuste</span>
                <textarea
                  rows={2}
                  placeholder="Detalla la circunstancia o hallazgo de almacén…"
                  value={adjNotes}
                  onChange={e => setAdjNotes(e.target.value)}
                />
              </label>

              <div className="form-section-header full">
                <span className="request-step">02</span>
                <div style={{ flex: 1 }}>
                  <h3>Materiales y variaciones (+ / -)</h3>
                  <p>Ingresa números positivos para sobrantes o negativos para faltantes/mermas.</p>
                </div>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={handleAddAdjustmentItem}
                >
                  <Icon name="plus" size={14} /> Añadir ítem
                </button>
              </div>

              <div className="full" style={{ display: 'grid', gap: 10 }}>
                {adjItems.map((item, idx) => {
                  const currentStock = adjWarehouseId
                    ? getStockOnHand(item.material_id, adjWarehouseId)
                    : 0;
                  const deltaNum = Number(item.qty_delta || 0);
                  const resultingStock = currentStock + deltaNum;
                  const isNegative = resultingStock < 0;

                  return (
                    <div key={idx} className="form-item-card">
                      <div className="form-item-grid-4">
                        <label>
                          <span>Material</span>
                          <select
                            required
                            value={item.material_id}
                            onChange={e =>
                              handleAdjItemChange(idx, 'material_id', e.target.value)
                            }
                          >
                            <option value="">Seleccionar material…</option>
                            {data.materials.map(m => (
                              <option key={String(m.id)} value={String(m.id)}>
                                {String(m.name)} ({String(m.sku)})
                              </option>
                            ))}
                          </select>
                        </label>

                        <label>
                          <span>Variación (+ / -)</span>
                          <input
                            type="number"
                            step="any"
                            required
                            placeholder="Ej.: -2 o +5"
                            value={item.qty_delta}
                            onChange={e => handleAdjItemChange(idx, 'qty_delta', e.target.value)}
                          />
                        </label>

                        <label>
                          <span>Observación del ítem</span>
                          <input
                            type="text"
                            placeholder="Detalle opcional…"
                            value={item.notes}
                            onChange={e => handleAdjItemChange(idx, 'notes', e.target.value)}
                          />
                        </label>

                        {adjItems.length > 1 && (
                          <button
                            type="button"
                            className="icon-button"
                            onClick={() => handleRemoveAdjustmentItem(idx)}
                            style={{ color: '#c64b49', alignSelf: 'end', marginBottom: 4 }}
                          >
                            <Icon name="close" size={16} />
                          </button>
                        )}
                      </div>
                      <div className="request-item-meta">
                        <span>
                          Stock actual: <strong>{currentStock}</strong>
                        </span>
                        <span style={{ color: isNegative ? '#dc2626' : '#059669' }}>
                          Stock resultante: <strong>{resultingStock}</strong>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                onClick={() => setShowNewAdjustmentModal(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                <Icon name="check" size={17} />
                <span>{busy ? 'Registrando…' : 'Registrar ajuste'}</span>
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: NUEVO TRASLADO */}
      {showNewTransferModal && (
        <Dialog
          title="Solicitar Traslado entre Almacenes"
          wide
          onClose={() => setShowNewTransferModal(false)}
        >
          <form className="editor-form" onSubmit={submitCreateTransfer}>
            <div className="form-grid">
              <div className="form-section-header full">
                <span className="request-step">01</span>
                <div>
                  <h3>Almacén de origen y destino</h3>
                  <p>Define el movimiento logístico entre almacenes de tu organización.</p>
                </div>
              </div>

              <label>
                <span>
                  Almacén de origen <span className="required">*</span>
                </span>
                <select
                  required
                  value={trSourceWh}
                  onChange={e => setTrSourceWh(e.target.value)}
                >
                  <option value="">Selecciona almacén origen</option>
                  {scopedWarehouses.map(w => (
                    <option key={String(w.id)} value={String(w.id)}>
                      {String(w.name)}
                    </option>
                  ))}
                </select>
              </label>

              <label>
                <span>
                  Almacén de destino <span className="required">*</span>
                </span>
                <select
                  required
                  value={trTargetWh}
                  onChange={e => setTrTargetWh(e.target.value)}
                >
                  <option value="">Selecciona almacén destino</option>
                  {projectWarehouses.map(w => (
                    <option
                      key={String(w.id)}
                      value={String(w.id)}
                      disabled={String(w.id) === trSourceWh}
                    >
                      {String(w.name)} {String(w.id) === trSourceWh ? '(Mismo que origen)' : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className="full">
                <span>Motivo o guía de referencia</span>
                <textarea
                  rows={2}
                  placeholder="Indica el motivo del traslado o frente de obra que lo solicita…"
                  value={trNotes}
                  onChange={e => setTrNotes(e.target.value)}
                />
              </label>

              <div className="form-section-header full">
                <span className="request-step">02</span>
                <div style={{ flex: 1 }}>
                  <h3>Materiales a trasladar</h3>
                  <p>Especifica las cantidades a despachar desde el almacén de origen.</p>
                </div>
                <button
                  type="button"
                  className="button secondary small"
                  onClick={handleAddTransferItem}
                >
                  <Icon name="plus" size={14} /> Añadir ítem
                </button>
              </div>

              <div className="full" style={{ display: 'grid', gap: 10 }}>
                {trItems.map((item, idx) => {
                  const stockOrigin = trSourceWh
                    ? getStockOnHand(item.material_id, trSourceWh)
                    : 0;
                  const qtyReq = Number(item.qty_requested || 0);
                  const exceeds = qtyReq > stockOrigin;

                  return (
                    <div key={idx} className="form-item-card">
                      <div className="form-item-grid-4">
                        <label>
                          <span>Material</span>
                          <select
                            required
                            value={item.material_id}
                            onChange={e =>
                              handleTrItemChange(idx, 'material_id', e.target.value)
                            }
                          >
                            <option value="">Seleccionar material…</option>
                            {data.materials.map(m => (
                              <option key={String(m.id)} value={String(m.id)}>
                                {String(m.name)} ({String(m.sku)})
                              </option>
                            ))}
                          </select>
                        </label>

                        <label>
                          <span>Cantidad solicitada</span>
                          <input
                            type="number"
                            step="any"
                            min="0.0001"
                            required
                            placeholder="0.00"
                            value={item.qty_requested}
                            onChange={e =>
                              handleTrItemChange(idx, 'qty_requested', e.target.value)
                            }
                          />
                        </label>

                        <label>
                          <span>Nota del ítem</span>
                          <input
                            type="text"
                            placeholder="Opcional…"
                            value={item.notes}
                            onChange={e => handleTrItemChange(idx, 'notes', e.target.value)}
                          />
                        </label>

                        {trItems.length > 1 && (
                          <button
                            type="button"
                            className="icon-button"
                            onClick={() => handleRemoveTransferItem(idx)}
                            style={{ color: '#c64b49', alignSelf: 'end', marginBottom: 4 }}
                          >
                            <Icon name="close" size={16} />
                          </button>
                        )}
                      </div>
                      <div className="request-item-meta">
                        <span>
                          Disponible en origen: <strong>{stockOrigin}</strong>
                        </span>
                        {exceeds && (
                          <span style={{ color: '#dc2626', fontWeight: 600 }}>
                            ⚠ Excede el stock disponible ({stockOrigin})
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                onClick={() => setShowNewTransferModal(false)}
              >
                Cancelar
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                <Icon name="check" size={17} />
                <span>{busy ? 'Solicitando…' : 'Solicitar traslado'}</span>
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: RECHAZAR AJUSTE */}
      {rejectingAdjustment && (
        <Dialog
          title={`Rechazar Ajuste ${rejectingAdjustment.adjustment_number}`}
          onClose={() => setRejectingAdjustment(null)}
        >
          <form className="editor-form" onSubmit={submitRejectAdjustment}>
            <div className="form-grid">
              <p className="form-help full" style={{ margin: 0 }}>
                Indica la justificación formal del rechazo. Este motivo quedará registrado en auditoría inmutable.
              </p>
              <label className="full">
                <span>
                  Motivo de rechazo <span className="required">* (mín. 10 caracteres)</span>
                </span>
                <textarea
                  required
                  rows={3}
                  minLength={10}
                  placeholder="Explica la razón del rechazo…"
                  value={rejectionReason}
                  onChange={e => setRejectionReason(e.target.value)}
                />
                <small className="form-help">
                  {rejectionReason.trim().length} / 10 caracteres mínimos
                </small>
              </label>
            </div>
            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                onClick={() => setRejectingAdjustment(null)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="button danger"
                disabled={busy || rejectionReason.trim().length < 10}
              >
                Confirmar rechazo
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: RECHAZAR TRASLADO */}
      {rejectingTransfer && (
        <Dialog
          title={`Rechazar Traslado ${rejectingTransfer.transfer_number}`}
          onClose={() => setRejectingTransfer(null)}
        >
          <form className="editor-form" onSubmit={submitRejectTransfer}>
            <div className="form-grid">
              <p className="form-help full" style={{ margin: 0 }}>
                Indica la justificación formal del rechazo. Este motivo quedará registrado en auditoría inmutable.
              </p>
              <label className="full">
                <span>
                  Motivo de rechazo <span className="required">* (mín. 10 caracteres)</span>
                </span>
                <textarea
                  required
                  rows={3}
                  minLength={10}
                  placeholder="Explica la razón del rechazo…"
                  value={rejectionReason}
                  onChange={e => setRejectionReason(e.target.value)}
                />
                <small className="form-help">
                  {rejectionReason.trim().length} / 10 caracteres mínimos
                </small>
              </label>
            </div>
            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                onClick={() => setRejectingTransfer(null)}
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="button danger"
                disabled={busy || rejectionReason.trim().length < 10}
              >
                Confirmar rechazo
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* MODAL: RECIBIR TRASLADO EN DESTINO */}
      {receivingTransfer && (
        <Dialog
          title={`Confirmar Recepción · ${receivingTransfer.transfer_number}`}
          wide
          onClose={() => setReceivingTransfer(null)}
        >
          <form className="editor-form" onSubmit={submitReceiveTransfer}>
            <div className="detail-body">
              <p style={{ marginTop: 0 }}>
                Confirma las cantidades efectivamente recibidas en el almacén de destino. Si existe algún faltante, el sistema registrará una discrepancia y creará un ajuste de pérdida automático para conciliar.
              </p>

              <div className="table-wrap" style={{ border: '1px solid var(--line)', borderRadius: 10 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th style={{ textAlign: 'right' }}>Despachado</th>
                      <th style={{ textAlign: 'right', width: 150 }}>Cant. Recibida</th>
                      <th style={{ textAlign: 'right' }}>Diferencia</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(data.transferItems ?? [])
                      .filter(i => i.transfer_id === receivingTransfer.id)
                      .map(item => {
                        const mat = data.materials.find(m => m.id === item.material_id);
                        const disp = Number(item.qty_dispatched || item.qty_requested || 0);
                        const rec = Number(receivedQtys[String(item.id)] ?? disp);
                        const diff = disp - rec;

                        return (
                          <tr key={String(item.id)}>
                            <td>
                              <strong style={{ color: 'var(--text)' }}>
                                {mat?.name ? String(mat.name) : 'Material'}
                              </strong>
                              <small className="table-subtitle">
                                SKU: {mat?.sku ? String(mat.sku) : '-'}
                              </small>
                            </td>
                            <td style={{ textAlign: 'right' }}>{quantity(disp)}</td>
                            <td style={{ textAlign: 'right' }}>
                              <input
                                type="number"
                                step="any"
                                min="0"
                                required
                                value={receivedQtys[String(item.id)] ?? String(disp)}
                                onChange={e =>
                                  setReceivedQtys({
                                    ...receivedQtys,
                                    [String(item.id)]: e.target.value,
                                  })
                                }
                                style={{
                                  width: 115,
                                  padding: '8px 10px',
                                  borderRadius: 8,
                                  border: '1px solid var(--line)',
                                  background: 'var(--subtle)',
                                  color: 'var(--text)',
                                  textAlign: 'right',
                                }}
                              />
                            </td>
                            <td
                              style={{
                                textAlign: 'right',
                                color: diff !== 0 ? '#dc2626' : 'inherit',
                                fontWeight: diff !== 0 ? 700 : 400,
                              }}
                            >
                              {diff !== 0 ? `-${quantity(Math.abs(diff))}` : '0'}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                onClick={() => setReceivingTransfer(null)}
              >
                Cancelar
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                <Icon name="check" size={17} />
                <span>{busy ? 'Confirmando…' : 'Confirmar recepción'}</span>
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
