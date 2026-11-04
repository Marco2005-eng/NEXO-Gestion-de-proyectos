'use client';

import React, { useState } from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { mutateWorkspace } from '@/features/workspace/application/actions';
import { Dialog } from '@/features/workspace/components/dialog';
import { ReturnVoucherModal } from './return-voucher-modal';
import { date, quantity } from '@/features/workspace/components/labels';
import { Icon } from '@/components/shared/icon';
import Link from 'next/link';

interface ReturnsViewProps {
  data: WorkspaceData;
}

export function ReturnsView({ data }: ReturnsViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'registered' | 'verified' | 'rejected'>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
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

  const currentMember = data.members.find((m) => m.user_id === data.userId);
  const canVerifyStock = data.platformAdmin || data.grants.some((g) =>
    g.codes.includes('material.manage_stock') ||
    g.codes.includes('material.return_verify') ||
    g.codes.includes('organization.manage')
  );

  const returns = data.returns.filter((r) => {
    if (statusFilter !== 'all' && (r.status || 'registered') !== statusFilter) return false;
    if (projectFilter !== 'all') {
      const req = data.requests.find((rq) => rq.id === r.request_id);
      if (req?.project_id !== projectFilter) return false;
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      const voucher = String(r.voucher_number || '').toLowerCase();
      const req = data.requests.find((rq) => rq.id === r.request_id);
      const reqNum = String(req?.request_number || '').toLowerCase();
      if (!voucher.includes(q) && !reqNum.includes(q)) return false;
    }
    return true;
  });

  const pendingCount = data.returns.filter((r) => (r.status || 'registered') === 'registered').length;
  const verifiedCount = data.returns.filter((r) => r.status === 'verified').length;
  const rejectedCount = data.returns.filter((r) => r.status === 'rejected').length;

  const startVerification = (ret: Row) => {
    setVerifyingReturn(ret);
    setError('');
    const items = data.returnItems.filter((i) => i.return_id === ret.id);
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
      const items = data.returnItems.filter((i) => i.return_id === verifyingReturn.id);
      const payloadItems = items.map((item) => ({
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
        <div>
          <Link href="/solicitudes" className="button secondary">
            <Icon name="arrow" size={16} /> Ver Solicitudes
          </Link>
        </div>
      </header>

      {success && (
        <div className="notice" style={{ background: '#dcfce7', color: '#15803d', borderColor: '#86efac' }}>
          {success}
          <button type="button" onClick={() => setSuccess('')} style={{ float: 'right', background: 'none', border: 'none', cursor: 'pointer' }}>✕</button>
        </div>
      )}

      {error && !verifyingReturn && !rejectingReturn && (
        <div className="notice" role="alert" style={{ background: '#fee2e2', color: '#b91c1c', borderColor: '#fca5a5' }}>
          {error}
          <button type="button" onClick={() => setError('')} style={{ float: 'right', background: 'none', border: 'none', cursor: 'pointer' }}>✕</button>
        </div>
      )}

      {/* Métricas resumen */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 20 }}>
        <div className="panel" style={{ padding: 16 }}>
          <span className="muted" style={{ fontSize: 12, textTransform: 'uppercase', fontWeight: 600 }}>Por Verificar</span>
          <div style={{ fontSize: 24, fontWeight: 700, color: pendingCount > 0 ? '#d97706' : 'inherit', marginTop: 4 }}>
            {pendingCount}
          </div>
          <small className="muted">Esperando recepción física</small>
        </div>
        <div className="panel" style={{ padding: 16 }}>
          <span className="muted" style={{ fontSize: 12, textTransform: 'uppercase', fontWeight: 600 }}>Verificadas</span>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#15803d', marginTop: 4 }}>
            {verifiedCount}
          </div>
          <small className="muted">Stock retornado a almacén</small>
        </div>
        <div className="panel" style={{ padding: 16 }}>
          <span className="muted" style={{ fontSize: 12, textTransform: 'uppercase', fontWeight: 600 }}>Rechazadas</span>
          <div style={{ fontSize: 24, fontWeight: 700, color: rejectedCount > 0 ? '#b91c1c' : 'inherit', marginTop: 4 }}>
            {rejectedCount}
          </div>
          <small className="muted">Observadas con motivo escrito</small>
        </div>
      </div>

      {/* Filtros */}
      <div className="panel" style={{ padding: 16, marginBottom: 20, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ margin: 0, minWidth: 200, flex: 1 }}>
          <span className="visually-hidden">Buscar devolución</span>
          <input
            type="search"
            placeholder="Buscar por vale (VD-...), solicitud..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as any)}
          style={{ width: 'auto' }}
        >
          <option value="all">Todos los estados</option>
          <option value="registered">Por verificar ({pendingCount})</option>
          <option value="verified">Verificadas ({verifiedCount})</option>
          <option value="rejected">Rechazadas ({rejectedCount})</option>
        </select>
        <select
          value={projectFilter}
          onChange={(e) => setProjectFilter(e.target.value)}
          style={{ width: 'auto' }}
        >
          <option value="all">Todos los proyectos</option>
          {data.projects.map((p) => (
            <option key={String(p.id)} value={String(p.id)}>{String(p.name)}</option>
          ))}
        </select>
      </div>

      {/* Tabla de Devoluciones */}
      <div className="panel table-wrap">
        {!returns.length ? (
          <div style={{ padding: 32, textAlign: 'center' }} className="muted">
            No se encontraron devoluciones que coincidan con los filtros seleccionados.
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
              {returns.map((ret) => {
                const req = data.requests.find((rq) => rq.id === ret.request_id);
                const project = req ? data.projects.find((p) => p.id === req.project_id) : null;
                const retMember = data.members.find((m) => m.id === ret.returned_by_member_id);
                const retProfile = data.profiles.find((p) => p.id === retMember?.user_id);

                const verMember = data.members.find((m) => m.id === (ret.verified_by_member_id || ret.received_by_member_id));
                const verProfile = data.profiles.find((p) => p.id === verMember?.user_id);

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
                        <Link href={`/solicitudes?id=${ret.request_id}`}>
                          {String(req?.request_number || 'Solicitud')}
                        </Link>
                      </div>
                      <small className="muted">{String(project?.name ?? 'Proyecto')}</small>
                    </td>
                    <td>{date(ret.returned_at || ret.created_at)}</td>
                    <td>{retProfile?.display_name || 'Solicitante'}</td>
                    <td>
                      {status === 'verified'
                        ? (verProfile?.display_name || 'Almacenero')
                        : status === 'rejected'
                        ? 'Rechazado'
                        : <span className="muted">Pendiente</span>}
                    </td>
                    <td>
                      <span className={`status status-${status}`}>
                        {status === 'verified' ? 'Verificado' : status === 'rejected' ? 'Rechazado' : 'Por verificar'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end', alignItems: 'center' }}>
                        <button
                          type="button"
                          className="button secondary small"
                          onClick={() => setActiveVoucherReturn(ret)}
                          title="Ver e imprimir vale de devolución"
                        >
                          <Icon name="check" size={14} /> Vale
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
                              className="button secondary small"
                              style={{ color: '#b91c1c' }}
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
        <Dialog title="Verificación Física de Devolución" wide onClose={() => !busy && setVerifyingReturn(null)}>
          <form onSubmit={submitVerification} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="notice">
              <strong>Vale: {String(verifyingReturn.voucher_number || 'VD')}</strong>
              <p style={{ margin: '4px 0 0' }}>
                Verifica las cantidades recibidas físicamente en almacén. Solo las unidades en <strong>buen estado</strong> se sumarán al inventario disponible.
              </p>
            </div>

            {error && <p className="form-error" role="alert">{error}</p>}

            <div className="table-wrap">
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
                    .filter((item) => item.return_id === verifyingReturn.id)
                    .map((item) => {
                      const mat = data.materials.find((m) => m.id === item.material_id);
                      const unit = String(mat?.unit_of_measure ?? '');
                      const decl = Number(item.qty_declared || item.quantity || 0);

                      return (
                        <tr key={String(item.id)}>
                          <td>
                            <strong>{String(mat?.name ?? 'Material')}</strong>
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
                              style={{ width: 90, textAlign: 'right' }}
                              value={verifiedGood[String(item.id)] ?? ''}
                              onChange={(e) =>
                                setVerifiedGood({ ...verifiedGood, [String(item.id)]: e.target.value })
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
                              style={{ width: 90, textAlign: 'right' }}
                              value={verifiedDamaged[String(item.id)] ?? ''}
                              onChange={(e) =>
                                setVerifiedDamaged({ ...verifiedDamaged, [String(item.id)]: e.target.value })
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
                              style={{ width: 90, textAlign: 'right' }}
                              value={verifiedMissing[String(item.id)] ?? ''}
                              onChange={(e) =>
                                setVerifiedMissing({ ...verifiedMissing, [String(item.id)]: e.target.value })
                              }
                              required
                            />
                          </td>
                          <td>
                            <input
                              type="text"
                              placeholder="Detalle (opcional)"
                              value={conditionNotes[String(item.id)] ?? ''}
                              onChange={(e) =>
                                setConditionNotes({ ...conditionNotes, [String(item.id)]: e.target.value })
                              }
                            />
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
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
                {busy ? 'Verificando...' : 'Confirmar Verificación y Mover Stock'}
              </button>
            </div>
          </form>
        </Dialog>
      )}

      {/* Modal de Rechazo de Devolución */}
      {rejectingReturn && (
        <Dialog title="Rechazar Devolución" onClose={() => !busy && setRejectingReturn(null)}>
          <form onSubmit={submitRejection} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <p>
              Estás por rechazar la devolución <strong>{String(rejectingReturn.voucher_number || '')}</strong>.
              El material no entrará a almacén y la devolución quedará observada.
            </p>

            {error && <p className="form-error" role="alert">{error}</p>}

            <label>
              Motivo del rechazo (mínimo 10 caracteres)
              <textarea
                rows={3}
                required
                minLength={10}
                placeholder="Indica la razón por la que no se acepta la devolución..."
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
              />
            </label>

            <div className="dialog-footer">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => setRejectingReturn(null)}
              >
                Cancelar
              </button>
              <button type="submit" className="button primary danger" disabled={busy}>
                {busy ? 'Rechazando...' : 'Rechazar Devolución'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
