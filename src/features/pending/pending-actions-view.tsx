'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { Icon } from '@/components/shared/icon';
import { useWorkspaceSelection } from '@/features/workspace/components/selection-provider';
import type { WorkspaceData, Row } from '@/features/workspace/domain/types';

interface PendingItem {
  category: string;
  entity_type: string;
  entity_id: string;
  title: string;
  project_id: string | null;
  project_name: string | null;
  waiting_since: string | null;
  due_at: string | null;
  severity: string;
  link: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  review: 'Por revisar',
  approve: 'Por aprobar',
  action: 'Por hacer',
  correction: 'Requiere corrección',
};

const CATEGORY_ICONS: Record<string, string> = {
  review: 'approvals',
  approve: 'check',
  action: 'tasks',
  correction: 'bell',
};

const SEVERITY_LABELS: Record<string, string> = {
  critical: 'Crítico',
  high: 'Alta',
  medium: 'Media',
  low: 'Baja',
};

function formatDate(iso: string | null) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return iso;
  }
}

function formatRelative(iso: string | null) {
  if (!iso) return '';
  try {
    const ms = Date.now() - new Date(iso).getTime();
    const hours = Math.floor(ms / (1000 * 60 * 60));
    if (hours < 1) return 'Hace instantes';
    if (hours < 24) return `Hace ${hours} h`;
    const days = Math.floor(hours / 24);
    return `Hace ${days} día${days > 1 ? 's' : ''}`;
  } catch {
    return '';
  }
}

export function PendingActionsView({ data }: { data: WorkspaceData }) {
  const { organizationId } = useWorkspaceSelection();
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [search, setSearch] = useState<string>('');

  // Acciones pendientes desde la RPC get_my_pending_actions
  const rawActions = (data.pendingActions ?? []) as unknown as PendingItem[];

  // Filtrar por organización seleccionada si aplica
  const actions = useMemo(() => {
    return rawActions.filter(item => {
      // Si el item tiene project_id, validar que pertenezca a la organización actual
      if (item.project_id && organizationId) {
        const proj = data.projects.find(p => p.id === item.project_id);
        if (proj && proj.organization_id !== organizationId) return false;
      }
      return true;
    });
  }, [rawActions, data.projects, organizationId]);

  const counts = useMemo(() => {
    return {
      all: actions.length,
      review: actions.filter(a => a.category === 'review').length,
      approve: actions.filter(a => a.category === 'approve').length,
      action: actions.filter(a => a.category === 'action').length,
      correction: actions.filter(a => a.category === 'correction').length,
    };
  }, [actions]);

  const filtered = useMemo(() => {
    return actions.filter(item => {
      if (selectedCategory !== 'all' && item.category !== selectedCategory) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchesTitle = item.title?.toLowerCase().includes(q);
        const matchesProject = item.project_name?.toLowerCase().includes(q);
        if (!matchesTitle && !matchesProject) return false;
      }
      return true;
    });
  }, [actions, selectedCategory, search]);

  return (
    <div className="page-content">
      <header className="page-heading">
        <div>
          <span className="eyebrow">MI TRABAJO</span>
          <h1>Mis pendientes</h1>
          <p className="muted">
            Acciones operativas, revisiones técnicas y aprobaciones que esperan explícitamente por ti.
          </p>
        </div>
      </header>

      {/* Tarjetas de resumen por categoría */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 14, marginBottom: 24 }}>
        {[
          { key: 'all', label: 'Todos los pendientes', count: counts.all, icon: 'list' },
          { key: 'review', label: 'Por revisar', count: counts.review, icon: 'approvals' },
          { key: 'approve', label: 'Por aprobar', count: counts.approve, icon: 'check' },
          { key: 'action', label: 'Por hacer', count: counts.action, icon: 'tasks' },
          { key: 'correction', label: 'Requieren corrección', count: counts.correction, icon: 'bell' },
        ].map(cat => {
          const active = selectedCategory === cat.key;
          return (
            <button
              key={cat.key}
              type="button"
              className={'panel ' + (active ? 'active-cat' : '')}
              style={{
                padding: '16px 18px',
                textAlign: 'left',
                border: active ? '2px solid var(--accent)' : '1px solid var(--line)',
                background: active ? 'var(--accent-light)' : 'var(--surface)',
                borderRadius: 10,
                display: 'grid',
                gap: 6,
                cursor: 'pointer',
              }}
              onClick={() => setSelectedCategory(cat.key)}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span className="muted" style={{ fontSize: 12, fontWeight: 600 }}>{cat.label}</span>
                <Icon name={cat.icon} size={16} />
              </div>
              <strong style={{ fontSize: 24, color: active ? 'var(--accent)' : 'inherit' }}>{cat.count}</strong>
            </button>
          );
        })}
      </div>

      {/* Barra de búsqueda y filtros */}
      <div className="panel" style={{ padding: '14px 18px', marginBottom: 20, display: 'flex', gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 220 }}>
          <Icon name="search" size={17} />
          <input
            type="search"
            placeholder="Buscar por título o proyecto…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', border: 'none', background: 'transparent', outline: 'none' }}
          />
        </div>
        <span className="muted" style={{ fontSize: 12 }}>
          Mostrando {filtered.length} de {actions.length} elementos
        </span>
      </div>

      {/* Listado de elementos pendientes */}
      {filtered.length === 0 ? (
        <div className="panel empty-state" style={{ padding: 48, textAlign: 'center' }}>
          <span className="empty-icon"><Icon name="check" size={32} /></span>
          <h3 style={{ marginTop: 12 }}>¡Estás al día!</h3>
          <p className="muted" style={{ maxWidth: 450, margin: '8px auto 0' }}>
            {selectedCategory === 'all'
              ? 'No tienes tareas pendientes, entregas por revisar ni solicitudes por aprobar.'
              : `No tienes elementos en la categoría "${CATEGORY_LABELS[selectedCategory] ?? selectedCategory}".`}
          </p>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 12 }}>
          {filtered.map((item, idx) => {
            const catLabel = CATEGORY_LABELS[item.category] ?? item.category;
            const catIcon = CATEGORY_ICONS[item.category] ?? 'tasks';
            const sevLabel = SEVERITY_LABELS[item.severity] ?? item.severity;
            const isCritical = item.severity === 'critical';
            const isHigh = item.severity === 'high';

            return (
              <article
                key={item.entity_id + '-' + idx}
                className="panel"
                style={{
                  padding: '16px 20px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 18,
                  borderRadius: 10,
                  borderLeft: isCritical ? '4px solid #d9383a' : isHigh ? '4px solid #e28a1c' : '4px solid var(--accent)',
                }}
              >
                <div style={{ display: 'grid', gap: 6, flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: 'var(--subtle)',
                        color: 'var(--text)',
                      }}
                    >
                      <Icon name={catIcon} size={13} />
                      {catLabel}
                    </span>

                    <span
                      className={'status status-' + (isCritical ? 'rejected' : isHigh ? 'needs_changes' : 'pending')}
                      style={{ fontSize: 11 }}
                    >
                      <span />
                      {sevLabel}
                    </span>

                    {item.waiting_since && (
                      <span className="muted" style={{ fontSize: 12 }}>
                        {formatRelative(item.waiting_since)}
                      </span>
                    )}

                    {item.due_at && (
                      <span className="muted" style={{ fontSize: 12 }}>
                        • Vence: {formatDate(item.due_at)}
                      </span>
                    )}
                  </div>

                  <strong style={{ fontSize: 15, wordBreak: 'break-word' }}>
                    {item.title}
                  </strong>

                  {item.project_name && (
                    <span className="muted" style={{ fontSize: 12 }}>
                      Proyecto: <strong>{item.project_name}</strong>
                    </span>
                  )}
                </div>

                <div style={{ flexShrink: 0 }}>
                  <Link
                    href={item.link}
                    className="button primary"
                    style={{ fontSize: 13, padding: '8px 14px' }}
                  >
                    <span>Atender</span>
                    <Icon name="arrow" size={15} />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
