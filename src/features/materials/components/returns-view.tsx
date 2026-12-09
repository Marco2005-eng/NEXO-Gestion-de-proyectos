'use client';

import React, { useState } from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { mutateWorkspace } from '@/features/workspace/application/actions';
import { Dialog } from '@/features/workspace/components/dialog';
import { ReturnVoucherModal } from './return-voucher-modal';
import { date, quantity } from '@/features/workspace/components/labels';
import { Icon } from '@/components/shared/icon';
import { useWorkspaceSelection } from '@/features/workspace/components/selection-provider';
import Link from 'next/link';

interface ReturnsViewProps {
  data: WorkspaceData;
}

export function ReturnsView({ data }: ReturnsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'registered' | 'verified' | 'rejected'>(
    'all'
  );
  const [search, setSearch] = useState('');

  const [activeVoucherReturn, setActiveVoucherReturn] = useState<Row | null>(null);
  const [verifyingReturn, setVerifyingReturn] = useState<Row | null>(null);
  const [rejectingReturn, setRejectingReturn] = useState<Row | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Estados para el formulario de verificación de devolución
  const [verifiedGood, setVerifiedGood] = useState<Record<string, string>>({});
  const [verifiedDamaged, setVerifiedDamaged] = useState<Record<string, string>>({});
  const [verifiedMissing, setVerifiedMissing] = useState<Record<string, string>>({});
  const [conditionNotes, setConditionNotes] = useState<Record<string, string>>({});

  // Estado para el formulario de rechazo
  const [rejectionReason, setRejectionReason] = useState('');

  const { organizationId: selectedOrgId, projectId: projectFilter, setProjectId: setProjectFilter } = useWorkspaceSelection();
  const currentOrgId = selectedOrgId || (data.organizations[0]?.id ? String(data.organizations[0].id) : '');
  const currentMember = data.members.find(m => m.user_id === data.userId && (!currentOrgId || m.organization_id === currentOrgId));
  const canVerifyStock =
    data.platformAdmin ||
    data.grants.some(
      g =>
        (!currentOrgId || g.organizationId === currentOrgId) &&
        (g.codes.includes('material.manage_stock') ||
          g.codes.includes('material.return_verify') ||
          g.codes.includes('organization.manage'))
    );

  const orgReturns = data.returns.filter(r => (!currentOrgId || r.organization_id === currentOrgId) && (projectFilter === 'all' || data.requests.some(request => request.id === r.request_id && request.project_id === projectFilter)));

  const returns = orgReturns.filter(r => {
    if (statusFilter !== 'all' && (r.status || 'registered') !== statusFilter) return false;
    if (projectFilter !== 'all') {
      const req = data.requests.find(rq => rq.id === r.request_id);
      if (req?.project_id !== projectFilter) return false;
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      const voucher = String(r.voucher_number || '').toLowerCase();
      const req = data.requests.find(rq => rq.id === r.request_id);
      const reqNum = String(req?.request_number || '').toLowerCase();
      if (!voucher.includes(q) && !reqNum.includes(q)) return false;
    }
    return true;
  });

  const pendingCount = orgReturns.filter(r => (r.status || 'registered') === 'registered').length;
  const verifiedCount = orgReturns.filter(r => r.status === 'verified').length;
  const rejectedCount = orgReturns.filter(r => r.status === 'rejected').length;

  const startVerification = (ret: Row) => {
    setVerifyingReturn(ret);
    setError('');
    const items = data.returnItems.filter(i => i.return_id === ret.id);
    const goodInit: Record<string, string> = {};
    const damagedInit: Record<string, string> = {};
    const missingInit: Record<string, string> = {};
    const notesInit: Record<string, string> = {};

    for (const item of items) {
      const decl = Number(item.qty_declared || item.quantity || 0);
      goodInit[String(item.id)] = String(decl);
      damagedInit[String(item.id)] = '0';
      missingInit[String(item.id)] = '0';
      notesInit[String(item.id)] = String(item.condition_notes || '');
    }

    setVerifiedGood(goodInit);
    setVerifiedDamaged(damagedInit);
    setVerifiedMissing(missingInit);
    setConditionNotes(notesInit);
  };

  const submitVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!verifyingReturn) return;
    setError('');
    setBusy(true);

    try {
      const items = data.returnItems.filter(i => i.return_id === verifyingReturn.id);
      const payloadItems = items.map(item => ({
        item_id: item.id,
        request_item_id: item.request_item_id,
        qty_received_good: Number(verifiedGood[String(item.id)] || 0),
        qty_received_damaged: Number(verifiedDamaged[String(item.id)] || 0),
        qty_missing: Number(verifiedMissing[String(item.id)] || 0),
        condition_notes: conditionNotes[String(item.id)] || null,
      }));

      const res = await mutateWorkspace('request.return_verify', {
        return_id: verifyingReturn.id,
        decision: 'verified',
        items: payloadItems,
      });

      if (!res.ok) {
        setError(res.message);
        return;
      }

      setSuccess(res.message);
      setVerifyingReturn(null);
    } catch {
      setError('No se pudo verificar la devolución.');
    } finally {
      setBusy(false);
    }
  };

  const submitRejection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingReturn) return;
    if (rejectionReason.trim().length < 10) {
      setError('El motivo de rechazo debe tener al menos 10 caracteres.');
      return;
    }

    setError('');
    setBusy(true);

    try {
      const res = await mutateWorkspace('request.return_verify', {
        return_id: rejectingReturn.id,
        decision: 'rejected',
        reason: rejectionReason.trim(),
      });

      if (!res.ok) {
        setError(res.message);
        return;
      }

      setSuccess(res.message);
      setRejectingReturn(null);
      setRejectionReason('');
    } catch {
      setError('No se pudo rechazar la devolución.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">MATERIALES</span>
          <h1>Devoluciones a Almacén</h1>
          <p className="muted">
            Reintegro de materiales y herramientas de obra con verificación física y emisión de vales VD.
          </p>
        </div>
        <div className="page-actions">
          <Link href="/solicitudes" className="button secondary">
            <Icon name="arrow" size={16} /> Ver Solicitudes
          </Link>
        </div>
      </header>

      {success && (
        <div
          className="notice team-success"
          role="status"
          style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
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

      {error && !verifyingReturn && !rejectingReturn && (
        <div
          className="notice"
          role="alert"
          style={{
            background: '#fee2e2',
            color: '#b91c1c',
            borderColor: '#fca5a5',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <strong>{error}</strong>
          <button
            type="button"
            className="icon-button"
            onClick={() => setError('')}
            aria-label="Cerrar error"
          >
            ✕
          </button>
        </div>
      )}

      {/* Métricas resumen */}
      <div className="kpi-filter-grid">
        <button
          type="button"
          className={'kpi-filter-card ' + (statusFilter === 'registered' ? 'is-active' : '')}
          onClick={() => setStatusFilter(statusFilter === 'registered' ? 'all' : 'registered')}
        >
          <span>Por verificar</span>
          <strong style={{ color: pendingCount > 0 ? '#d97706' : undefined }}>
            {pendingCount}
          </strong>
          <small className="muted">Esperando recepción física</small>
        </button>

        <button
          type="button"
          className={'kpi-filter-card ' + (statusFilter === 'verified' ? 'is-active' : '')}
          onClick={() => setStatusFilter(statusFilter === 'verified' ? 'all' : 'verified')}
        >
          <span>Verificadas</span>
          <strong style={{ color: '#15803d' }}>{verifiedCount}</strong>
          <small className="muted">Stock retornado a almacén</small>
        </button>

        <button
          type="button"
          className={'kpi-filter-card ' + (statusFilter === 'rejected' ? 'is-active' : '')}
          onClick={() => setStatusFilter(statusFilter === 'rejected' ? 'all' : 'rejected')}
        >
          <span>Rechazadas</span>
          <strong style={{ color: rejectedCount > 0 ? '#b91c1c' : undefined }}>
            {rejectedCount}
          </strong>
          <small className="muted">Observadas con motivo escrito</small>
        </button>
      </div>

      {/* Filtros */}
      <div className="toolbar">
        <label className="search-field">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder="Buscar por vale (VD-…), solicitud…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </label>
        <select value={statusFilter} onChange={e => setStatusFilter(e.target.value as any)}>
          <option value="all">Todos los estados</option>
          <option value="registered">Por verificar ({pendingCount})</option>
          <option value="verified">Verificadas ({verifiedCount})</option>
          <option value="rejected">Rechazadas ({rejectedCount})</option>
        </select>
        <select value={projectFilter} onChange={e => setProjectFilter(e.target.value)}>
          <option value="all">Todos los proyectos</option>
          {data.projects.map(p => (
            <option key={String(p.id)} value={String(p.id)}>
              {String(p.name)}
            </option>
          ))}
        </select>
      </div>

      {/* Tabla de Devoluciones */}
      <div className="panel table-panel">
        <div className="table-wrap">
          {!returns.length ? (
            <div className="empty-state" style={{ border: 0 }}>
              <span className="empty-icon">
                <Icon name="arrow" size={30} />
              </span>
              <h3>Sin devoluciones para mostrar</h3>
              <p>No se encontraron devoluciones que coincidan con los filtros seleccionados.</p>
            </div>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Vale de Devolución</th>
                  <th>Solicitud / Proyecto</th>
                  <th>Fecha</th>
                  <th>Entregado por</th>
                  <th>Verificado por</th>
                  <th>Estado</th>
                  <th style={{ textAlign: 'right' }}>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {returns.map(ret => {
                  const req = data.requests.find(rq => rq.id === ret.request_id);
                  const project = req ? data.projects.find(p => p.id === req.project_id) : null;
                  const retMember = data.members.find(m => m.id === ret.returned_by_member_id);
                  const retProfile = data.profiles.find(p => p.id === retMember?.user_id);

                  const verMember = data.members.find(
                    m => m.id === (ret.verified_by_member_id || ret.received_by_member_id)
                  );
                  const verProfile = data.profiles.find(p => p.id === verMember?.user_id);

                  const isAuthor = currentMember && ret.returned_by_member_id === currentMember.id;
                  const status = String(ret.status || 'registered');

                  return (
                    <tr key={String(ret.id)}>
                      <td>
                        <strong style={{ color: '#059669' }}>
                          {String(ret.voucher_number || 'VD-S/N')}
                        </strong>
                      </td>
                      <td>
                        <div>
                          <Link
                            href={`/solicitudes?id=${ret.request_id}`}
                            style={{ fontWeight: 600, color: 'var(--text)' }}
                          >
                            {String(req?.request_number || 'Solicitud')}
                          </Link>
                        </div>
                        <small className="table-subtitle">
                          {String(project?.name ?? 'Proyecto')}
                        </small>
                      </td>
                      <td>{date(ret.returned_at || ret.created_at)}</td>
                      <td>{retProfile?.display_name || 'Solicitante'}</td>
                      <td>
                        {status === 'verified' ? (
                          verProfile?.display_name || 'Almacenero'
                        ) : status === 'rejected' ? (
                          'Rechazado'
                        ) : (
                          <span className="muted">Pendiente</span>
                        )}
                      </td>
                      <td>
                        <span className={`status status-${status}`}>
                          <span />
                          {status === 'verified'
                            ? 'Verificado'
                            : status === 'rejected'
                            ? 'Rechazado'
                            : 'Por verificar'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div
                          style={{
                            display: 'flex',
                            gap: 6,
                            justifyContent: 'flex-end',
                            alignItems: 'center',
                          }}
                        >
                          <button
                            type="button"
                            className="button secondary small"
                            onClick={() => setActiveVoucherReturn(ret)}
                            title="Ver e imprimir vale de devolución"
                          >
                            <Icon name="documents" size={14} /> Vale
                          </button>
                          {status === 'registered' && canVerifyStock && !isAuthor && (
                            <>
                              <button
                                type="button"
                                className="button primary small"
                                onClick={() => startVerification(ret)}
                              >
                                Verificar
                              </button>
                              <button
                                type="button"
                                className="button danger small"
                                onClick={() => {
                                  setRejectingReturn(ret);
                                  setRejectionReason('');
                                  setError('');
                                }}
                              >
                                Rechazar
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Modal de Vale Imprimible */}
      {activeVoucherReturn && (
        <ReturnVoucherModal
          returnRecord={activeVoucherReturn}
          data={data}
          onClose={() => setActiveVoucherReturn(null)}
        />
      )}

      {/* Modal de Verificación de Devolución por Almacén */}
      {verifyingReturn && (
        <Dialog
          title="Verificación Física de Devolución"
          wide
          onClose={() => !busy && setVerifyingReturn(null)}
        >
          <form className="editor-form" onSubmit={submitVerification}>
            <div className="detail-body">
              <div className="notice" style={{ marginBottom: 16 }}>
                <strong>Vale: {String(verifyingReturn.voucher_number || 'VD')}</strong>
                <p style={{ margin: '4px 0 0' }}>
                  Verifica las cantidades recibidas físicamente en almacén. Solo las unidades en{' '}
                  <strong>buen estado</strong> se sumarán al inventario disponible.
                </p>
              </div>

              {error && (
                <p className="form-error" role="alert" style={{ margin: '0 0 14px' }}>
                  {error}
                </p>
              )}

              <div className="table-wrap" style={{ border: '1px solid var(--line)', borderRadius: 10 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Material</th>
                      <th style={{ textAlign: 'right' }}>Declarado</th>
                      <th style={{ textAlign: 'right' }}>Buen Estado</th>
                      <th style={{ textAlign: 'right' }}>Dañado</th>
                      <th style={{ textAlign: 'right' }}>Faltante</th>
                      <th>Observación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.returnItems
                      .filter(item => item.return_id === verifyingReturn.id)
                      .map(item => {
                        const mat = data.materials.find(m => m.id === item.material_id);
                        const unit = String(mat?.unit_of_measure ?? '');
                        const decl = Number(item.qty_declared || item.quantity || 0);

                        return (
                          <tr key={String(item.id)}>
                            <td>
                              <strong style={{ color: 'var(--text)' }}>
                                {String(mat?.name ?? 'Material')}
                              </strong>
                              <small className="table-subtitle">{String(mat?.sku ?? '')}</small>
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              {quantity(decl)} {unit}
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <input
                                type="number"
                                min="0"
                                max={decl}
                                step="0.0001"
                                style={{
                                  width: 92,
                                  textAlign: 'right',
                                  padding: '7px 9px',
                                  borderRadius: 7,
                                  border: '1px solid var(--line)',
                                  background: 'var(--subtle)',
                                  color: 'var(--text)',
                                }}
                                value={verifiedGood[String(item.id)] ?? ''}
                                onChange={e =>
                                  setVerifiedGood({
                                    ...verifiedGood,
                                    [String(item.id)]: e.target.value,
                                  })
                                }
                                required
                              />
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <input
                                type="number"
                                min="0"
                                max={decl}
                                step="0.0001"
                                style={{
                                  width: 92,
                                  textAlign: 'right',
                                  padding: '7px 9px',
                                  borderRadius: 7,
                                  border: '1px solid var(--line)',
                                  background: 'var(--subtle)',
                                  color: 'var(--text)',
                                }}
                                value={verifiedDamaged[String(item.id)] ?? ''}
                                onChange={e =>
                                  setVerifiedDamaged({
                                    ...verifiedDamaged,
                                    [String(item.id)]: e.target.value,
                                  })
                                }
                                required
                              />
                            </td>
                            <td style={{ textAlign: 'right' }}>
                              <input
                                type="number"
                                min="0"
                                max={decl}
                                step="0.0001"
                                style={{
                                  width: 92,
                                  textAlign: 'right',
                                  padding: '7px 9px',
                                  borderRadius: 7,
                                  border: '1px solid var(--line)',
                                  background: 'var(--subtle)',
                                  color: 'var(--text)',
                                }}
                                value={verifiedMissing[String(item.id)] ?? ''}
                                onChange={e =>
                                  setVerifiedMissing({
                                    ...verifiedMissing,
                                    [String(item.id)]: e.target.value,
                                  })
                                }
                                required
                              />
                            </td>
                            <td>
                              <input
                                type="text"
                                placeholder="Detalle (opcional)"
                                style={{
                                  width: '100%',
                                  minWidth: 140,
                                  padding: '7px 9px',
                                  borderRadius: 7,
                                  border: '1px solid var(--line)',
                                  background: 'var(--subtle)',
                                  color: 'var(--text)',
                                }}
                                value={conditionNotes[String(item.id)] ?? ''}
                                onChange={e =>
                                  setConditionNotes({
                                    ...conditionNotes,
                                    [String(item.id)]: e.target.value,
                                  })
                                }
                              />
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
                disabled={busy}
                onClick={() => setVerifyingReturn(null)}
              >
                Cancelar
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                <Icon name="check" size={17} />
                <span>{busy ? 'Verificando…' : 'Confirmar verificación y mover stock'}</span>
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* Modal de Rechazo de Devolución */}
      {rejectingReturn && (
        <Dialog
          title="Rechazar Devolución"
          onClose={() => !busy && setRejectingReturn(null)}
        >
          <form className="editor-form" onSubmit={submitRejection}>
            <div className="form-grid">
              <p className="form-help full" style={{ margin: 0 }}>
                Estás por rechazar la devolución{' '}
                <strong>{String(rejectingReturn.voucher_number || '')}</strong>. El material no
                entrará a almacén y la devolución quedará observada.
              </p>

              {error && (
                <p className="form-error full" role="alert" style={{ margin: 0 }}>
                  {error}
                </p>
              )}

              <label className="full">
                <span>
                  Motivo del rechazo <span className="required">* (mínimo 10 caracteres)</span>
                </span>
                <textarea
                  rows={3}
                  required
                  minLength={10}
                  placeholder="Indica la razón por la que no se acepta la devolución…"
                  value={rejectionReason}
                  onChange={e => setRejectionReason(e.target.value)}
                />
              </label>
            </div>

            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setRejectingReturn(null)}
              >
                Cancelar
              </button>
              <button type="submit" className="button danger" disabled={busy}>
                {busy ? 'Rechazando…' : 'Rechazar devolución'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
