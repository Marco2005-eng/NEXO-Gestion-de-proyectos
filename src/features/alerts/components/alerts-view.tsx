'use client';

import { useMemo, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '@/components/shared/icon';
import { KpiFilterBar } from '@/components/shared/kpi-filter-bar';
import { useWorkspaceSelection } from '@/features/workspace/components/selection-provider';
import { snoozeAlertAction } from '@/features/alerts/application/actions';
import {hasGrant,type WorkspaceData} from '@/features/workspace/domain/types';
import {alertTarget} from '../domain/alert-target';

export interface SystemAlertItem {
  rule_code?: string;
  alert_type: string;
  severity: 'critical' | 'warning';
  entity_type: string;
  entity_id: string;
  title: string;
  message: string;
  project_id: string | null;
  project_name: string | null;
  link: string;
  metadata?: Record<string, unknown>;
  alert_key: string;
}

const ALERT_TYPE_LABELS: Record<string, string> = {
  task_due_soon: 'Por vencer',
  task_overdue: 'Vencida',
  task_in_review_stale: 'En revisión estancada',
  budget_threshold: 'Presupuesto al límite',
  stock_low: 'Stock bajo',
  reservation_stale: 'Reserva no retirada',
  returnable_overdue: 'Herramienta no devuelta',
  purchase_pending: 'Compra pendiente',
};

export function AlertsView({ data }: { data: WorkspaceData }) {
  const router = useRouter();
  const { organizationId, projectId: selectedProject, setProjectId: setSelectedProject } = useWorkspaceSelection();
  const [selectedSeverity, setSelectedSeverity] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [snoozingKey, setSnoozingKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const rawAlerts = (data.systemAlerts ?? []) as unknown as SystemAlertItem[];

  // Filtrar por organización seleccionada si aplica
  const alerts = useMemo(() => {
    return rawAlerts.filter(item => {
      if (selectedProject !== 'all' && item.project_id !== selectedProject) return false;
      if (item.project_id && organizationId) {
        const proj = data.projects.find(p => p.id === item.project_id);
        if (proj && proj.organization_id !== organizationId) return false;
      }
      return true;
    });
  }, [rawAlerts, data.projects, organizationId, selectedProject]);

  // Proyectos involucrados para filtro
  const projectsInAlerts = useMemo(() => {
    const map = new Map<string, string>();
    alerts.forEach(a => {
      if (a.project_id && a.project_name) {
        map.set(a.project_id, a.project_name);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [alerts]);

  const counts = useMemo(() => {
    return {
      all: alerts.length,
      critical: alerts.filter(a => a.severity === 'critical').length,
      warning: alerts.filter(a => a.severity === 'warning').length,
    };
  }, [alerts]);

  const filtered = useMemo(() => {
    return alerts.filter(item => {
      if (selectedSeverity !== 'all' && item.severity !== selectedSeverity) return false;
      if (selectedProject !== 'all' && item.project_id !== selectedProject) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchTitle = item.title?.toLowerCase().includes(q);
        const matchMsg = item.message?.toLowerCase().includes(q);
        const matchProj = item.project_name?.toLowerCase().includes(q);
        if (!matchTitle && !matchMsg && !matchProj) return false;
      }
      return true;
    });
  }, [alerts, selectedSeverity, selectedProject, search]);

  const handleSnooze = (alertKey: string) => {
    setSnoozingKey(alertKey);
    setFeedback(null);
    startTransition(async () => {
      const res = await snoozeAlertAction(alertKey, 24);
      setSnoozingKey(null);
      if (res.ok) {
        setFeedback(res.message);
        router.refresh();
      } else {
        setFeedback(`Error: ${res.message}`);
      }
    });
  };

  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">MI TRABAJO</span>
          <h1>Alertas del Sistema</h1>
          <p className="muted">
            Monitoreo continuo de desvíos en tareas, presupuestos e inventarios con aviso temprano.
          </p>
        </div>
      </header>

      {feedback && (
        <div
          className="panel"
          style={{
            padding: '10px 14px',
            marginBottom: 16,
            fontSize: 13,
            background: feedback.startsWith('Error') ? '#fef2f2' : '#f0fdf4',
            color: feedback.startsWith('Error') ? '#b91c1c' : '#15803d',
            border: `1px solid ${feedback.startsWith('Error') ? '#fecaca' : '#bbf7d0'}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span>{feedback}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'inherit' }}
          >
            ✕
          </button>
        </div>
      )}

      {/* Tarjetas resumen */}
      <KpiFilterBar
        selectedKey={selectedSeverity}
        onSelect={(key) => setSelectedSeverity(key as 'all' | 'critical' | 'warning')}
        items={[
          { key: 'all', label: 'Todas las alertas', count: counts.all, icon: 'bell' },
          { key: 'critical', label: 'Críticas', count: counts.critical, accentColor: '#dc2626', activeBg: '#fef2f2' },
          { key: 'warning', label: 'Advertencias', count: counts.warning, accentColor: '#d97706', activeBg: '#fffbeb' },
        ]}
      />

      {/* Barra de filtros */}
      <div
        style={{
          display: 'flex',
          gap: 12,
          flexWrap: 'wrap',
          alignItems: 'center',
          padding: 12,
          borderRadius: 10,
          background: 'var(--card-bg, #fff)',
          border: '1px solid var(--border)',
        }}
      >
        <div style={{ flex: '1 1 240px', minWidth: 200, position: 'relative' }}>
          <input
            type="text"
            placeholder="Buscar por título, detalle o proyecto..."
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{
              width: '100%',
              padding: '8px 12px',
              borderRadius: 6,
              border: '1px solid var(--border)',
              fontSize: 13,
              background: 'transparent',
              color: 'inherit',
            }}
          />
        </div>

        {projectsInAlerts.length > 0 && (
          <div style={{ minWidth: 180 }}>
            <select
              value={selectedProject}
              onChange={e => setSelectedProject(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 10px',
                borderRadius: 6,
                border: '1px solid var(--border)',
                fontSize: 13,
                background: 'var(--card-bg, #fff)',
                color: 'inherit',
              }}
            >
              <option value="all">Todos los proyectos</option>
              {projectsInAlerts.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Lista de alertas */}
      {filtered.length === 0 ? (
        <div
          style={{
            padding: 48,
            textAlign: 'center',
            borderRadius: 12,
            border: '1px dashed var(--border)',
            background: 'var(--card-bg, #fff)',
          }}
        >
          <div style={{ fontSize: 32, marginBottom: 8 }}>✅</div>
          <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>No hay alertas activas</h3>
          <p style={{ margin: '6px 0 0 0', fontSize: 13, color: 'var(--text-muted)' }}>
            Todos los proyectos, tareas e inventarios se encuentran dentro de los parámetros esperados.
          </p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map(alert => {
            const isCritical = alert.severity === 'critical';
            const isSnoozingThis = snoozingKey === alert.alert_key;

            return (
              <div
                key={alert.alert_key}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 16,
                  padding: '14px 18px',
                  borderRadius: 10,
                  border: isCritical ? '1px solid #fecaca' : '1px solid #fed7aa',
                  borderLeft: isCritical ? '5px solid #dc2626' : '5px solid #d97706',
                  background: isCritical ? '#fffdfd' : '#fffefb',
                  boxShadow: '0 1px 3px rgba(0,0,0,0.03)',
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: '1 1 500px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 12,
                        fontSize: 11,
                        fontWeight: 700,
                        textTransform: 'uppercase',
                        background: isCritical ? '#dc2626' : '#d97706',
                        color: '#fff',
                        letterSpacing: '0.04em',
                      }}
                    >
                      {isCritical ? 'Crítico' : 'Advertencia'}
                    </span>

                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 12,
                        fontSize: 11,
                        fontWeight: 600,
                        background: 'var(--border, #e2e8f0)',
                        color: 'var(--text-main, #334155)',
                      }}
                    >
                      {ALERT_TYPE_LABELS[alert.rule_code??alert.alert_type] || alert.rule_code || alert.alert_type}
                    </span>

                    {alert.project_name && (
                      <span
                        style={{
                          fontSize: 12,
                          color: 'var(--text-muted, #64748b)',
                          fontWeight: 500,
                        }}
                      >
                        📁 {alert.project_name}
                      </span>
                    )}
                  </div>

                  <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-main, #0f172a)' }}>
                    {alert.title}
                  </div>

                  <div style={{ fontSize: 13, color: 'var(--text-muted, #475569)', lineHeight: 1.4 }}>
                    {alert.message}
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    disabled={isPending}
                    onClick={() => handleSnooze(alert.alert_key)}
                    title="Oculta esta alerta para ti por las próximas 24 horas"
                    style={{
                      padding: '7px 12px',
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 500,
                      border: '1px solid var(--border)',
                      background: 'var(--card-bg, #fff)',
                      color: 'var(--text-muted, #64748b)',
                      cursor: isPending ? 'not-allowed' : 'pointer',
                    }}
                  >
                    {isSnoozingThis ? 'Silenciando...' : 'Silenciar 24 h'}
                  </button>

                  <Link
                    href={alertTarget(alert,!!data.platformAdmin||['material.purchase','material.manage_stock','organization.manage'].some(code=>hasGrant(data.grants,code,organizationId,alert.project_id??'',data.projects.find(p=>p.id===alert.project_id)?.area_id as string|null)))}
                    onClick={()=>{if(alert.project_id)setSelectedProject(alert.project_id);}}
                    style={{
                      padding: '7px 14px',
                      borderRadius: 6,
                      fontSize: 12,
                      fontWeight: 600,
                      textDecoration: 'none',
                      background: isCritical ? '#dc2626' : 'var(--accent, #0284c7)',
                      color: '#fff',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <span>Atender</span>
                    <span>→</span>
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
