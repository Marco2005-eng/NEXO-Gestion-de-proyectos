'use client';
import { useMemo, useState } from 'react';
import {useWorkspaceSelection} from '@/features/workspace/components/selection-provider';
import { Icon } from '@/components/shared/icon';
import { TaskCalendar } from '@/features/workspace/components/task-calendar';
import type { WorkspaceData, Row } from '@/features/workspace/domain/types';

interface GanttChartProps {
  data: WorkspaceData;
  onSelectTask: (task: Row) => void;
}

function parseDate(val: unknown): Date | null {
  if (!val) return null;
  const s = String(val);
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function formatDate(d: Date | null): string {
  if (!d) return '—';
  return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
}

export function GanttChart({ data, onSelectTask }: GanttChartProps) {
  const [viewMode, setViewMode] = useState<'gantt' | 'calendar'>('gantt');
  const {projectId:projectFilter,setProjectId:setProjectFilter,organizationId}=useWorkspaceSelection();
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [groupBy, setGroupBy] = useState<'project' | 'responsible'>('project');
  const [search, setSearch] = useState<string>('');

  const today = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);
    return now;
  }, []);

  // Filtrar tareas por proyecto seleccionado y no eliminadas
  const rawTasks = useMemo(() => {
    return data.tasks.filter(t => {
      if (t.deleted_at || !data.projects.some(p=>p.id===t.project_id&&p.organization_id===organizationId)) return false;
      if (projectFilter !== 'all' && t.project_id !== projectFilter) return false;
      if (statusFilter !== 'all') {
        if (statusFilter === 'overdue') {
          const due = parseDate(t.due_date ?? t.due_at);
          if (!due || due >= today || t.status_code === 'completed' || t.status_code === 'cancelled') return false;
        } else if (t.status_code !== statusFilter) {
          return false;
        }
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        const matchTitle = String(t.title ?? '').toLowerCase().includes(q);
        if (!matchTitle) return false;
      }
      return true;
    });
  }, [data.tasks, data.projects, organizationId, projectFilter, statusFilter, search, today]);

  // Helpers para nombres
  const getProjectName = (projId: unknown) => {
    return data.projects.find(p => p.id === projId)?.name ?? 'Proyecto general';
  };

  const getResponsibleName = (memberId: unknown) => {
    const member = data.members.find(m => m.id === memberId);
    if (!member) return 'Sin asignar';
    const profile = data.profiles.find(p => p.id === member.user_id);
    return String(profile?.display_name ?? 'Miembro');
  };

  // Determinar ventana temporal del diagrama Gantt
  const { timelineStart, timelineEnd, totalDays } = useMemo(() => {
    let minTime = Infinity;
    let maxTime = -Infinity;

    rawTasks.forEach(t => {
      const s = parseDate(t.start_date ?? t.planned_start_at);
      const e = parseDate(t.due_date ?? t.due_at);
      if (s) minTime = Math.min(minTime, s.getTime());
      if (e) maxTime = Math.max(maxTime, e.getTime());
    });

    const nowTime = today.getTime();
    if (!Number.isFinite(minTime) || !Number.isFinite(maxTime)) {
      minTime = nowTime - 7 * 86400000;
      maxTime = nowTime + 30 * 86400000;
    } else {
      // Agregar margen visual de 3 días antes y después
      minTime = Math.min(minTime, nowTime) - 3 * 86400000;
      maxTime = Math.max(maxTime, nowTime) + 7 * 86400000;
    }

    const start = new Date(minTime);
    start.setHours(0, 0, 0, 0);
    const end = new Date(maxTime);
    end.setHours(23, 59, 59, 999);

    const diffDays = Math.max(14, Math.ceil((end.getTime() - start.getTime()) / 86400000));
    return { timelineStart: start, timelineEnd: end, totalDays: diffDays };
  }, [rawTasks, today]);

  // Posición de la línea de hoy (0 a 100%)
  const todayOffsetPct = useMemo(() => {
    const elapsed = today.getTime() - timelineStart.getTime();
    const total = timelineEnd.getTime() - timelineStart.getTime();
    return Math.max(0, Math.min(100, (elapsed / total) * 100));
  }, [today, timelineStart, timelineEnd]);

  // Generar marcas de semanas / meses para la cabecera
  const timelineMarkers = useMemo(() => {
    const markers: Array<{ label: string; pct: number }> = [];
    const current = new Date(timelineStart);
    const totalMs = timelineEnd.getTime() - timelineStart.getTime();

    while (current <= timelineEnd) {
      const offsetPct = ((current.getTime() - timelineStart.getTime()) / totalMs) * 100;
      markers.push({
        label: current.toLocaleDateString('es-PE', { day: 'numeric', month: 'short' }),
        pct: offsetPct,
      });
      current.setDate(current.getDate() + 7); // cada 7 días
    }
    return markers;
  }, [timelineStart, timelineEnd]);

  // Agrupamiento de tareas
  const groupedTasks = useMemo(() => {
    const groups: Map<string, Row[]> = new Map();

    rawTasks.forEach(t => {
      let groupKey = '';
      if (groupBy === 'project') {
        groupKey = String(getProjectName(t.project_id));
      } else {
        const respId = t.responsible_id ?? data.assignees.find(a => a.task_id === t.id && a.assignment_type === 'responsible')?.member_id;
        groupKey = getResponsibleName(respId);
      }

      if (!groups.has(groupKey)) groups.set(groupKey, []);
      groups.get(groupKey)!.push(t);
    });

    // Ordenar tareas dentro de cada grupo por fecha de inicio/vencimiento
    groups.forEach(tasksInGroup => {
      tasksInGroup.sort((a, b) => {
        const aDate = parseDate(a.start_date ?? a.planned_start_at)?.getTime() ?? 0;
        const bDate = parseDate(b.start_date ?? b.planned_start_at)?.getTime() ?? 0;
        return aDate - bDate;
      });
    });

    return Array.from(groups.entries());
  }, [rawTasks, groupBy, data.assignees]);

  // Métricas rápidas
  const metrics = useMemo(() => {
    const total = rawTasks.length;
    const inProgress = rawTasks.filter(t => t.status_code === 'in_progress').length;
    const inReview = rawTasks.filter(t => t.status_code === 'in_review').length;
    const completed = rawTasks.filter(t => t.status_code === 'completed').length;
    const overdue = rawTasks.filter(t => {
      const due = parseDate(t.due_date ?? t.due_at);
      return due && due < today && t.status_code !== 'completed' && t.status_code !== 'cancelled';
    }).length;

    // Avance ponderado
    let sumWeightProgress = 0;
    let sumWeight = 0;
    rawTasks.forEach(t => {
      if (t.status_code !== 'cancelled') {
        const w = Number(t.weight ?? 1);
        const p = Number(t.progress ?? 0);
        sumWeightProgress += w * p;
        sumWeight += w;
      }
    });
    const avgWeighted = sumWeight > 0 ? Math.round((sumWeightProgress / sumWeight) * 10) / 10 : 0;

    return { total, inProgress, inReview, completed, overdue, avgWeighted };
  }, [rawTasks, today]);

  return (
    <div className="page-content" style={{ maxWidth: 1600 }}>
      <header className="page-heading">
        <div>
          <span className="eyebrow">PLANIFICACIÓN Y SEGUIMIENTO</span>
          <h1>Cronograma</h1>
          <p className="muted">
            Línea de tiempo temporal interactiva con avance ponderado y control de fechas.
          </p>
        </div>

        <div className="page-actions" style={{ display: 'flex', gap: 10 }}>
          <button
            type="button"
            className={'button ' + (viewMode === 'gantt' ? 'primary' : 'secondary')}
            onClick={() => setViewMode('gantt')}
          >
            <Icon name="grid" size={16} />
            <span>Vista Gantt</span>
          </button>
          <button
            type="button"
            className={'button ' + (viewMode === 'calendar' ? 'primary' : 'secondary')}
            onClick={() => setViewMode('calendar')}
          >
            <Icon name="calendar" size={16} />
            <span>Calendario mensual</span>
          </button>
        </div>
      </header>

      {/* Franja de métricas resumidas */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 14,
          marginBottom: 22,
        }}
      >
        <div className="panel" style={{ padding: '14px 18px', display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: 12 }}>Tareas programadas</span>
          <strong style={{ fontSize: 24 }}>{metrics.total}</strong>
        </div>
        <div className="panel" style={{ padding: '14px 18px', display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: 12 }}>En progreso</span>
          <strong style={{ fontSize: 24, color: 'var(--accent)' }}>{metrics.inProgress}</strong>
        </div>
        <div className="panel" style={{ padding: '14px 18px', display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: 12 }}>En revisión técnica</span>
          <strong style={{ fontSize: 24, color: '#9353d3' }}>{metrics.inReview}</strong>
        </div>
        <div className="panel" style={{ padding: '14px 18px', display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: 12 }}>Vencidas / En riesgo</span>
          <strong style={{ fontSize: 24, color: metrics.overdue > 0 ? '#d9383a' : 'inherit' }}>
            {metrics.overdue}
          </strong>
        </div>
        <div className="panel" style={{ padding: '14px 18px', display: 'grid', gap: 4 }}>
          <span className="muted" style={{ fontSize: 12 }}>Avance ponderado</span>
          <strong style={{ fontSize: 24, color: '#2fa572' }}>{metrics.avgWeighted}%</strong>
        </div>
      </div>

      {/* Filtros de visualización */}
      <div
        className="panel"
        style={{
          padding: '14px 18px',
          marginBottom: 20,
          display: 'flex',
          gap: 14,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <span className="muted">Proyecto:</span>
          <select
            value={projectFilter}
            onChange={e => setProjectFilter(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid var(--line)' }}
          >
            <option value="all">Todos los proyectos</option>
            {data.projects.filter(p=>p.organization_id===organizationId).map(p => (
              <option key={String(p.id)} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
        </label>

        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
          <span className="muted">Estado:</span>
          <select
            value={statusFilter}
            onChange={e => setStatusFilter(e.target.value)}
            style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid var(--line)' }}
          >
            <option value="all">Todos los estados</option>
            <option value="in_progress">En progreso</option>
            <option value="in_review">En revisión</option>
            <option value="needs_changes">Con observaciones</option>
            <option value="overdue">Vencidas</option>
            <option value="completed">Completadas</option>
          </select>
        </label>

        {viewMode === 'gantt' && (
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
            <span className="muted">Agrupar por:</span>
            <select
              value={groupBy}
              onChange={e => setGroupBy(e.target.value as 'project' | 'responsible')}
              style={{ padding: '6px 10px', borderRadius: 6, border: '1px solid var(--line)' }}
            >
              <option value="project">Proyecto</option>
              <option value="responsible">Responsable</option>
            </select>
          </label>
        )}

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 8, minWidth: 200 }}>
          <Icon name="search" size={16} />
          <input
            type="search"
            placeholder="Buscar tarea…"
            value={search}
            onChange={e => setSearch(e.target.value)}
            style={{ width: '100%', border: 'none', background: 'transparent', outline: 'none' }}
          />
        </div>
      </div>

      {/* VISTA CALENDARIO MENSUAL */}
      {viewMode === 'calendar' ? (
        <TaskCalendar tasks={rawTasks} onSelect={onSelectTask} />
      ) : (
        /* VISTA GANTT */
        <div className="panel" style={{ overflow: 'hidden', borderRadius: 10 }}>
          {/* Cabecera del Gantt */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '320px 1fr',
              background: 'var(--subtle)',
              borderBottom: '1px solid var(--line)',
            }}
          >
            <div style={{ padding: '12px 18px', fontWeight: 700, fontSize: 12, color: 'var(--muted)' }}>
              TAREA / RESPONSABLE / PESO
            </div>

            <div style={{ position: 'relative', height: 42, overflow: 'hidden' }}>
              {timelineMarkers.map((marker, i) => (
                <div
                  key={i}
                  style={{
                    position: 'absolute',
                    left: `${marker.pct}%`,
                    top: 12,
                    fontSize: 11,
                    color: 'var(--muted)',
                    whiteSpace: 'nowrap',
                    transform: 'translateX(-50%)',
                  }}
                >
                  {marker.label}
                </div>
              ))}
            </div>
          </div>

          {/* Cuerpo con grupos de tareas */}
          {groupedTasks.length === 0 ? (
            <div style={{ padding: 48, textAlign: 'center' }}>
              <p className="muted">No se encontraron tareas con los filtros seleccionados.</p>
            </div>
          ) : (
            <div style={{ maxHeight: 'calc(100vh - 350px)', overflowY: 'auto' }}>
              {groupedTasks.map(([groupName, tasks]) => (
                <div key={groupName} style={{ borderBottom: '1px solid var(--line)' }}>
                  {/* Encabezado del Grupo */}
                  <div
                    style={{
                      padding: '8px 18px',
                      background: 'var(--bg)',
                      fontWeight: 700,
                      fontSize: 12,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      color: 'var(--accent)',
                    }}
                  >
                    <Icon name={groupBy === 'project' ? 'projects' : 'administration'} size={15} />
                    <span>{groupName}</span>
                    <span className="muted" style={{ fontWeight: 400, fontSize: 11 }}>
                      ({tasks.length} tarea{tasks.length > 1 ? 's' : ''})
                    </span>
                  </div>

                  {/* Filas de tareas */}
                  {tasks.map(task => {
                    const startDate = parseDate(task.start_date ?? task.planned_start_at) ?? today;
                    const dueDate = parseDate(task.due_date ?? task.due_at) ?? new Date(startDate.getTime() + 86400000);
                    const isCompleted = task.status_code === 'completed';
                    const isOverdue = !isCompleted && dueDate < today && task.status_code !== 'cancelled';
                    const isDueSoon = !isCompleted && !isOverdue && dueDate.getTime() - today.getTime() <= 3 * 86400000;

                    // Posicionamiento horizontal de la barra
                    const totalMs = timelineEnd.getTime() - timelineStart.getTime();
                    const startMs = Math.max(timelineStart.getTime(), startDate.getTime());
                    const dueMs = Math.min(timelineEnd.getTime(), dueDate.getTime());

                    const leftPct = Math.max(0, ((startMs - timelineStart.getTime()) / totalMs) * 100);
                    const widthPct = Math.max(1.5, ((dueMs - startMs) / totalMs) * 100);
                    const progressVal = Number(task.progress ?? 0);

                    // Color de la barra
                    let barColor = 'var(--accent)';
                    if (isCompleted) barColor = '#2fa572';
                    else if (isOverdue) barColor = '#d9383a';
                    else if (isDueSoon) barColor = '#e28a1c';

                    const respId = task.responsible_id ?? data.assignees.find(a => a.task_id === task.id && a.assignment_type === 'responsible')?.member_id;
                    const respName = getResponsibleName(respId);

                    return (
                      <div
                        key={String(task.id)}
                        style={{
                          display: 'grid',
                          gridTemplateColumns: '320px 1fr',
                          borderBottom: '1px solid var(--line)',
                          minHeight: 46,
                          alignItems: 'center',
                          transition: 'background 0.15s',
                        }}
                        className="gantt-row"
                      >
                        {/* Columna lateral izquierda */}
                        <div
                          style={{
                            padding: '8px 18px',
                            display: 'grid',
                            gap: 4,
                            borderRight: '1px solid var(--line)',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <button
                              type="button"
                              onClick={() => onSelectTask(task)}
                              style={{
                                textAlign: 'left',
                                border: 'none',
                                background: 'transparent',
                                fontWeight: 600,
                                fontSize: 13,
                                cursor: 'pointer',
                                padding: 0,
                                textOverflow: 'ellipsis',
                                overflow: 'hidden',
                                whiteSpace: 'nowrap',
                              }}
                              title={String(task.title)}
                            >
                              {task.title}
                            </button>
                            <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)' }}>
                              {progressVal}%
                            </span>
                          </div>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
                            <span className="muted">{respName}</span>
                            <span className="muted">•</span>
                            <span style={{ background: 'var(--subtle)', padding: '1px 6px', borderRadius: 4 }}>
                              Peso: {task.weight ?? 1}
                            </span>
                          </div>
                        </div>

                        {/* Columna derecha con la barra de tiempo */}
                        <div
                          style={{
                            position: 'relative',
                            height: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            cursor: 'pointer',
                          }}
                          onClick={() => onSelectTask(task)}
                        >
                          {/* Línea vertical de hoy */}
                          <div
                            style={{
                              position: 'absolute',
                              left: `${todayOffsetPct}%`,
                              top: 0,
                              bottom: 0,
                              width: 2,
                              background: '#d9383a',
                              opacity: 0.7,
                              zIndex: 1,
                              pointerEvents: 'none',
                            }}
                          />

                          {/* Barra de la tarea */}
                          <div
                            style={{
                              position: 'absolute',
                              left: `${leftPct}%`,
                              width: `${widthPct}%`,
                              height: 22,
                              borderRadius: 5,
                              background: 'var(--subtle)',
                              border: `1px solid ${barColor}`,
                              overflow: 'hidden',
                              boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                            }}
                            title={`${task.title} (${progressVal}%)\nInicio: ${formatDate(startDate)} | Fin: ${formatDate(dueDate)}\nPeso: ${task.weight ?? 1}`}
                          >
                            {/* Relleno según el avance */}
                            <div
                              style={{
                                width: `${progressVal}%`,
                                height: '100%',
                                background: barColor,
                                opacity: 0.85,
                                transition: 'width 0.3s ease',
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
