'use client';

import { useEffect, useState } from 'react';
import { hasGrant, type Row, type WorkspaceData } from '@/features/workspace/domain/types';
import { mutateWorkspace } from '@/features/workspace/application/actions';
import { Dialog } from '@/features/workspace/components/dialog';
import { Pagination } from '@/features/workspace/components/pagination';
import { money, date, label } from '@/features/workspace/components/labels';
import { Icon } from '@/components/shared/icon';
import { loadProjectBalance } from '../budget-actions';

type Balance = {
  budget: number | null;
  spent: number;
  missing: number;
  remaining: number | null;
  committed: number;
  delivered_to_site: number;
  costs: Row[];
  requests: Row[];
  history: Row[];
};

export function ProjectBudget({
  data,
  organizationId,
  projectId,
  onProjectChange,
}: {
  data: WorkspaceData;
  organizationId: string;
  projectId: string;
  onProjectChange: (id: string) => void;
}) {
  const projects = data.projects.filter(
    (p) =>
      p.organization_id === organizationId &&
      ['report.view', 'project.manage', 'material.manage_stock', 'project.manage_budget'].some((code) =>
        hasGrant(data.grants, code, organizationId, String(p.id), p.area_id as string | null)
      )
  );

  const project = projects.find((p) => p.id === projectId);
  const [balance, setBalance] = useState<Balance | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);
  const [modal, setModal] = useState<'request' | 'set' | null>(null);
  const [activeTab, setActiveTab] = useState<'costs' | 'history' | 'extensions'>('extensions');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(10);

  const admin = hasGrant(data.grants, 'project.manage_budget', organizationId, projectId, project?.area_id as string | null) || data.platformAdmin;
  const manager = hasGrant(data.grants, 'project.manage', organizationId, projectId, project?.area_id as string | null) || admin;

  // Compras del proyecto en estado blocked_budget que podrían vincularse a una ampliación
  const blockedPurchases = (data.materialPurchases ?? []).filter(
    (p) => p.project_id === projectId && p.status === 'blocked_budget'
  );

  useEffect(() => {
    let active = true;
    setBalance(null);
    setError('');
    setPage(1);
    setLoading(false);
    if (!project || !data.connected) return;
    setLoading(true);
    loadProjectBalance(projectId)
      .then((value) => {
        if (active) setBalance(value as Balance);
      })
      .catch((e) => {
        if (active) setError(e.message);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [projectId, organizationId, reload, data, project]);

  async function run(command: string, payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      const result = await mutateWorkspace(command, { ...payload, project_id: projectId });
      if (result.ok) {
        setModal(null);
        setReload((n) => n + 1);
      } else {
        setError(result.message);
      }
    } catch {
      setError('No se pudo guardar la operación.');
    } finally {
      setBusy(false);
    }
  }

  const costsCount = balance?.costs?.length ?? 0;
  const historyCount = balance?.history?.length ?? 0;
  const requestsCount = balance?.requests?.length ?? 0;

  const currentCostsPage = Math.min(page, Math.max(1, Math.ceil(costsCount / size)));
  const currentHistoryPage = Math.min(page, Math.max(1, Math.ceil(historyCount / size)));

  return (
    <section id="balance-proyecto" className="panel project-budget" style={{scrollMarginTop:100}}>
      <div className="budget-heading">
        <div>
          <span className="eyebrow">INVERSIÓN DEL PROYECTO</span>
          <h2>Presupuesto y balance de materiales</h2>
          <p className="muted">
            Las compras y existencias iniciales consumen presupuesto. Entregar materiales al equipo no duplica ese gasto.
          </p>
        </div>
        <label>
          Proyecto
          <select value={project ? projectId : 'all'} onChange={(e) => onProjectChange(e.target.value)}>
            <option value="all">Selecciona un proyecto</option>
            {projects.map((p) => (
              <option key={String(p.id)} value={String(p.id)}>
                {String(p.name)}
              </option>
            ))}
          </select>
        </label>
      </div>

      {error && <p className="notice" role="alert" style={{ background: '#fef2f2', borderColor: '#fca5a5', color: '#991b1b' }}>{error}</p>}
      {loading && <p role="status">Consultando balance del proyecto…</p>}
      {!project && <p className="form-help">Elige un proyecto para consultar su inversión, ingresos, ampliaciones e historial.</p>}
      {project && !data.connected && <p className="form-help">El balance financiero estará disponible al iniciar sesión.</p>}

      {balance && (
        <>
          {/* Tarjetas de Métricas de Presupuesto (Definiciones Fase 8) */}
          <div className="budget-metrics">
            <div style={{ background: 'var(--subtle, #f8fafc)', padding: 12, borderRadius: 6 }}>
              <span style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 600 }}>
                Autorizado vigente
              </span>
              <strong style={{ fontSize: 18, display: 'block', marginTop: 4 }}>
                {balance.budget === null ? 'Sin configurar' : money(balance.budget)}
              </strong>
              <small style={{ fontSize: 10, color: 'var(--muted)' }}>Presupuesto del proyecto</small>
            </div>

            <div style={{ background: 'var(--subtle, #f8fafc)', padding: 12, borderRadius: 6 }}>
              <span style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 600 }}>
                Ejecutado
              </span>
              <strong style={{ fontSize: 18, display: 'block', marginTop: 4, color: '#2563eb' }}>
                {money(balance.spent)}
              </strong>
              <small style={{ fontSize: 10, color: 'var(--muted)' }}>
                {balance.missing > 0 ? `Total parcial (${balance.missing} sin valorizar)` : 'Compras aprobadas'}
              </small>
            </div>

            <div style={{ background: 'var(--subtle, #f8fafc)', padding: 12, borderRadius: 6 }}>
              <span style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 600 }}>
                Disponible
              </span>
              <strong
                style={{
                  fontSize: 18,
                  display: 'block',
                  marginTop: 4,
                  color: balance.remaining === null ? 'var(--muted)' : balance.remaining < 0 ? '#dc2626' : '#059669',
                }}
              >
                {balance.remaining === null ? 'Por confirmar' : money(balance.remaining)}
              </strong>
              <small style={{ fontSize: 10, color: 'var(--muted)' }}>Autorizado - Ejecutado</small>
            </div>

            <div style={{ background: 'var(--subtle, #f8fafc)', padding: 12, borderRadius: 6 }}>
              <span style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 600 }}>
                Comprometido
              </span>
              <strong style={{ fontSize: 18, display: 'block', marginTop: 4, color: '#d97706' }}>
                {money(balance.committed ?? 0)}
              </strong>
              <small style={{ fontSize: 10, color: 'var(--muted)' }}>Solicitudes aprobadas por entregar</small>
            </div>

            <div style={{ background: 'var(--subtle, #f8fafc)', padding: 12, borderRadius: 6 }}>
              <span style={{ fontSize: 11, textTransform: 'uppercase', color: 'var(--muted)', fontWeight: 600 }}>
                Entregado a obra
              </span>
              <strong style={{ fontSize: 18, display: 'block', marginTop: 4, color: '#7c3aed' }}>
                {money(balance.delivered_to_site ?? 0)}
              </strong>
              <small style={{ fontSize: 10, color: 'var(--muted)' }}>Material entregado a tareas (no suma)</small>
            </div>
          </div>

          {balance.missing > 0 && (
            <p className="notice" style={{ background: '#fffbeb', borderColor: '#fde68a', color: '#92400e', marginTop: 12 }}>
              Hay {balance.missing} ingresos antiguos sin precio histórico. El administrador debe valorizarlos antes de registrar nuevas compras.
            </p>
          )}

          {balance.remaining !== null && balance.remaining < 0 && (
            <p className="notice" style={{ background: '#fef2f2', borderColor: '#fca5a5', color: '#991b1b', marginTop: 12 }}>
              La inversión ejecutada supera el presupuesto autorizado. Solicita una ampliación presupuestal para continuar aprobando compras.
            </p>
          )}

          {blockedPurchases.length > 0 && (
            <div style={{ background: '#fff7ed', border: '1px solid #fed7aa', color: '#c2410c', padding: '10px 14px', borderRadius: 6, fontSize: 13, marginTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <strong>Hay {blockedPurchases.length} compra(s) bloqueada(s) por presupuesto insuficiente.</strong> Solicita una ampliación para desbloquearlas.
              </div>
              {manager && (
                <button
                  type="button"
                  className="button primary small"
                  style={{ background: '#ea580c', borderColor: '#ea580c' }}
                  onClick={() => setModal('request')}
                >
                  Solicitar ampliación
                </button>
              )}
            </div>
          )}

          {/* Botonera de acciones */}
          <div className="budget-actions">
            <button className="button secondary small" disabled={busy || loading} onClick={() => setReload((n) => n + 1)}>
              Actualizar balance
            </button>
            {manager && (
              <button className="button primary small" onClick={() => setModal('request')}>
                <Icon name="file" size={14} /> Solicitar ampliación
              </button>
            )}
            {admin && (
              <button className="button secondary small" onClick={() => setModal('set')}>
                Configurar presupuesto
              </button>
            )}
          </div>

          {/* Selector de Pestañas Secundarias */}
          <div className="budget-tabs" role="group" aria-label="Detalle del presupuesto">
            <button
              type="button"
              aria-pressed={activeTab === 'extensions'}
              className={`button small ${activeTab === 'extensions' ? 'primary' : 'secondary'}`}
              onClick={() => { setActiveTab('extensions'); setPage(1); }}
            >
              Ampliaciones ({requestsCount})
            </button>
            <button
              type="button"
              aria-pressed={activeTab === 'history'}
              className={`button small ${activeTab === 'history' ? 'primary' : 'secondary'}`}
              onClick={() => { setActiveTab('history'); setPage(1); }}
            >
              Historial ({historyCount})
            </button>
            <button
              type="button"
              aria-pressed={activeTab === 'costs'}
              className={`button small ${activeTab === 'costs' ? 'primary' : 'secondary'}`}
              onClick={() => { setActiveTab('costs'); setPage(1); }}
            >
              Ingresos y costos ({costsCount})
            </button>
          </div>

          {/* PESTAÑA: AMPLIACIONES DE PRESUPUESTO */}
          {activeTab === 'extensions' && (
            <div style={{ marginTop: 12 }}>
              {balance.requests.length === 0 ? (
                <p className="muted" style={{ padding: 16, textAlign: 'center' }}>No hay solicitudes de ampliación registradas para este proyecto.</p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {balance.requests.map((r) => {
                    const isRequester = r.requested_by === data.userId;
                    return (
                      <div className="budget-extension panel" key={String(r.id)} style={{ padding: 14, borderRadius: 6, border: '1px solid var(--border-color, #e2e8f0)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 8 }}>
                          <div>
                            <strong style={{ fontSize: 16, color: '#2563eb' }}>{money(r.amount)}</strong>
                            <span className={'status status-' + r.status} style={{ marginLeft: 10 }}>
                              {label(r.status)}
                            </span>
                            <p style={{ margin: '6px 0', fontSize: 13 }}>{String(r.reason)}</p>
                            
                            {r.support_document_path && (
                              <div style={{ fontSize: 12, color: '#2563eb', display: 'flex', alignItems: 'center', gap: 4, margin: '4px 0' }}>
                                <Icon name="file" size={13} /> Respaldo: <code>{String(r.support_document_path)}</code>
                              </div>
                            )}

                            {r.purchase_id && (
                              <div style={{ fontSize: 12, color: '#c2410c', background: '#fff7ed', padding: '2px 6px', borderRadius: 4, display: 'inline-block' }}>
                                Vinculada a compra bloqueada: <code>{String(r.purchase_id).slice(0, 8)}...</code>
                              </div>
                            )}

                            <div style={{ fontSize: 11, color: 'var(--muted)', marginTop: 4 }}>
                              Solicitado: {date(r.created_at)}
                              {r.decision_note && ` · Nota: ${r.decision_note}`}
                            </div>
                          </div>

                          {r.status === 'pending' && admin && (
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement;
                                const formData = new FormData(e.currentTarget);
                                const note = String(formData.get('note') || '').trim();
                                if (submitter.value === 'rejected' && note.length < 10) {
                                  alert('Indica un motivo claro de rechazo (mínimo 10 caracteres).');
                                  return;
                                }
                                void run('budget.decide', {
                                  id: r.id,
                                  decision: submitter.value,
                                  note: note || null,
                                });
                              }}
                              style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 260 }}
                            >
                              <input
                                name="note"
                                aria-label="Comentario de decisión"
                                placeholder="Motivo (obligatorio si rechazas, min 10 caracteres)"
                                style={{ padding: '6px 8px', borderRadius: 4, border: '1px solid #cbd5e1', fontSize: 12 }}
                              />
                              <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                                <button
                                  type="submit"
                                  className="button secondary small"
                                  value="rejected"
                                  disabled={busy}
                                  style={{ color: '#dc2626', borderColor: '#fca5a5' }}
                                >
                                  Rechazar
                                </button>
                                <button
                                  type="submit"
                                  className="button primary small"
                                  value="approved"
                                  disabled={busy || (isRequester && !data.platformAdmin)}
                                  title={isRequester && !data.platformAdmin ? 'No puedes auto-aprobar tu solicitud (SoD)' : 'Aprobar ampliación'}
                                >
                                  Aprobar ampliación
                                </button>
                              </div>
                            </form>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* PESTAÑA: HISTORIAL DE CAMBIOS DE PRESUPUESTO (Append-Only) */}
          {activeTab === 'history' && (
            <div style={{ marginTop: 12 }}>
              {historyCount === 0 ? (
                <p className="muted" style={{ padding: 16, textAlign: 'center' }}>No hay registros en el historial de presupuesto de este proyecto.</p>
              ) : (
                <div className="table-wrap">
                  <table style={{ width: '100%', fontSize: 13 }}>
                    <thead>
                      <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                        <th style={{ padding: 8 }}>Fecha</th>
                        <th style={{ padding: 8, textAlign: 'right' }}>Monto Anterior</th>
                        <th style={{ padding: 8, textAlign: 'right' }}>Nuevo Monto</th>
                        <th style={{ padding: 8, textAlign: 'right' }}>Variación</th>
                        <th style={{ padding: 8 }}>Motivo / Justificación</th>
                        <th style={{ padding: 8 }}>Autorizado por</th>
                      </tr>
                    </thead>
                    <tbody>
                      {balance.history.slice((currentHistoryPage - 1) * size, currentHistoryPage * size).map((h) => {
                        const delta = Number(h.delta_amount || 0);
                        return (
                          <tr key={String(h.id)} style={{ borderBottom: '1px solid #e2e8f0' }}>
                            <td style={{ padding: 8 }}>{date(h.created_at)}</td>
                            <td style={{ padding: 8, textAlign: 'right' }}>{money(h.previous_amount)}</td>
                            <td style={{ padding: 8, textAlign: 'right', fontWeight: 600 }}>{money(h.new_amount)}</td>
                            <td style={{ padding: 8, textAlign: 'right', color: delta >= 0 ? '#059669' : '#dc2626', fontWeight: 600 }}>
                              {delta >= 0 ? `+${money(delta)}` : money(delta)}
                            </td>
                            <td style={{ padding: 8 }}>{String(h.reason)}</td>
                            <td style={{ padding: 8 }}>{String(h.changed_by || 'Administrador')}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <Pagination total={historyCount} page={currentHistoryPage} pageSize={size} onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} />
                </div>
              )}
            </div>
          )}

          {/* PESTAÑA: INGRESOS Y COSTOS */}
          {activeTab === 'costs' && (
            <div style={{ marginTop: 12 }}>
              <div className="table-wrap">
                <table style={{ width: '100%', fontSize: 13 }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', textAlign: 'left' }}>
                      <th style={{ padding: 8 }}>Fecha / Ingreso</th>
                      <th style={{ padding: 8 }}>Material</th>
                      <th style={{ padding: 8, textAlign: 'right' }}>Cantidad</th>
                      <th style={{ padding: 8, textAlign: 'right' }}>Costo Unitario</th>
                      <th style={{ padding: 8, textAlign: 'right' }}>Inversión</th>
                      <th style={{ padding: 8 }}>Valorización Histórica</th>
                    </tr>
                  </thead>
                  <tbody>
                    {balance.costs.slice((currentCostsPage - 1) * size, currentCostsPage * size).map((c) => (
                      <tr key={String(c.id)} style={{ borderBottom: '1px solid #e2e8f0' }}>
                        <td style={{ padding: 8 }}>
                          {date(c.date)}
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                            {c.type === 'initial' ? 'Existencias iniciales' : 'Compra'} · {String(c.warehouse)}
                          </div>
                        </td>
                        <td style={{ padding: 8 }}>
                          <strong>{String(c.material)}</strong>
                          <div style={{ fontSize: 11, color: 'var(--muted)' }}>SKU: {String(c.sku)}</div>
                        </td>
                        <td style={{ padding: 8, textAlign: 'right' }}>
                          {String(c.quantity)} {String(c.unit)}
                        </td>
                        <td style={{ padding: 8, textAlign: 'right' }}>
                          {c.unit_cost === null ? 'Pendiente' : money(c.unit_cost)}
                        </td>
                        <td style={{ padding: 8, textAlign: 'right', fontWeight: 600 }}>
                          {c.amount === null ? 'Pendiente' : money(c.amount)}
                        </td>
                        <td style={{ padding: 8 }}>
                          {c.unit_cost === null && admin ? (
                            <form
                              className="budget-value-form"
                              onSubmit={(e) => {
                                e.preventDefault();
                                void run('budget.value', { id: c.id, ...Object.fromEntries(new FormData(e.currentTarget)) });
                              }}
                              style={{ display: 'flex', gap: 6 }}
                            >
                              <input
                                aria-label={'Precio histórico de ' + c.material}
                                name="unit_cost"
                                type="number"
                                min="0"
                                max="1000000"
                                step="0.0001"
                                placeholder="Precio unitario"
                                required
                                style={{ width: 100, padding: 4 }}
                              />
                              <input
                                name="note"
                                aria-label="Sustento"
                                placeholder="Sustento o comprobante"
                                required
                                maxLength={500}
                                style={{ padding: 4 }}
                              />
                              <button className="button secondary small" disabled={busy}>
                                Guardar
                              </button>
                            </form>
                          ) : (
                            String(c.note ?? 'Precio registrado al ingresar')
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination total={costsCount} page={currentCostsPage} pageSize={size} onPage={setPage} onPageSize={(n) => { setSize(n); setPage(1); }} />
            </div>
          )}
        </>
      )}

      {/* DIÁLOGO: SOLICITAR AMPLIACIÓN O CONFIGURAR PRESUPUESTO */}
      {modal && (
        <Dialog
          title={modal === 'set' ? 'Configurar Presupuesto Autorizado' : 'Solicitar Ampliación de Presupuesto'}
          onClose={() => {
            if (!busy) setModal(null);
          }}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const formData = Object.fromEntries(new FormData(e.currentTarget));
              void run(modal === 'set' ? 'budget.set' : 'budget.request', formData);
            }}
          >
            <div className="form-grid" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
              <label>
                {modal === 'set' ? 'Presupuesto total autorizado (S/) *' : 'Importe adicional solicitado (S/) *'}
                <input
                  name="amount"
                  type="number"
                  min={modal === 'set' ? 0 : 0.01}
                  step="0.01"
                  max="1000000000"
                  required
                  defaultValue={modal === 'set' ? balance?.budget ?? undefined : undefined}
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                />
              </label>

              <label>
                Motivo / Justificación * (mínimo 10 caracteres)
                <textarea
                  name="reason"
                  required
                  minLength={10}
                  maxLength={2000}
                  rows={3}
                  placeholder={
                    modal === 'set'
                      ? 'Explica la razón formal del ajuste de presupuesto autorizado...'
                      : 'Explica qué necesitas adquirir y por qué se requiere ampliar el presupuesto...'
                  }
                  style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                />
              </label>

              {modal === 'request' && (
                <>
                  <label>
                    Documento de Respaldo Obligatorio (Cotización / Informe Técnico) *
                    <input
                      name="support_document_path"
                      type="text"
                      required
                      placeholder="Ruta o archivo en bucket budget-support-documents (ej. cotizacion_generador.pdf)..."
                      style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                    />
                    <small style={{ fontSize: 11, color: 'var(--muted)' }}>
                      Las solicitudes de ampliación exigen sustento documental previo a su aprobación.
                    </small>
                  </label>

                  {blockedPurchases.length > 0 && (
                    <label>
                      Vincular a compra bloqueada (Opcional)
                      <select
                        name="purchase_id"
                        style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', marginTop: 4 }}
                      >
                        <option value="">-- Ninguna (ampliación independiente) --</option>
                        {blockedPurchases.map((bp) => (
                          <option key={String(bp.id)} value={String(bp.id)}>
                            {String(bp.voucher_type).toUpperCase()} {String(bp.voucher_series)}-{String(bp.voucher_number)} ({money(bp.total)})
                          </option>
                        ))}
                      </select>
                      <small style={{ fontSize: 11, color: '#059669' }}>
                        Al aprobar la ampliación, la compra se reactivará automáticamente a verificación.
                      </small>
                    </label>
                  )}
                </>
              )}

              <p className="form-help">
                {modal === 'request'
                  ? 'La solicitud no aumentará el presupuesto hasta que un administrador autorizado distinto la apruebe (SoD).'
                  : 'Cada modificación dejará constancia inmutable en el historial de presupuesto.'}
              </p>

              {error && <p className="form-error" style={{ color: '#dc2626', fontSize: 13 }}>{error}</p>}
            </div>

            <div className="dialog-footer" style={{ padding: '12px 24px', borderTop: '1px solid #e2e8f0', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="button secondary" disabled={busy} onClick={() => setModal(null)}>
                Cancelar
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? 'Guardando…' : modal === 'set' ? 'Guardar Presupuesto' : 'Enviar Solicitud'}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </section>
  );
}
