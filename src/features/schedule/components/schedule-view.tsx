'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { GanttChart } from './gantt-chart';
import { Dialog } from '@/features/workspace/components/dialog';
import { Badge } from '@/features/workspace/components/workspace';
import { label } from '@/features/workspace/components/labels';
import type { WorkspaceData, Row } from '@/features/workspace/domain/types';

export function ScheduleView({ data }: { data: WorkspaceData }) {
  const router = useRouter();
  const [selectedTask, setSelectedTask] = useState<Row | null>(null);

  const getProjectName = (projId: unknown) => {
    return data.projects.find(p => p.id === projId)?.name ?? 'Proyecto general';
  };

  const getResponsibleName = (memberId: unknown) => {
    const member = data.members.find(m => m.id === memberId);
    if (!member) return 'Sin asignar';
    const profile = data.profiles.find(p => p.id === member.user_id);
    return String(profile?.display_name ?? 'Miembro');
  };

  return (
    <>
      <GanttChart data={data} onSelectTask={setSelectedTask} />

      {selectedTask && (
        <Dialog
          title={String(selectedTask.title)}
          onClose={() => setSelectedTask(null)}
        >
          <div style={{ padding: 24, display: 'grid', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span className="muted" style={{ fontSize: 13 }}>
                Proyecto: <strong>{getProjectName(selectedTask.project_id)}</strong>
              </span>
              <Badge value={selectedTask.status_code} />
            </div>

            <p style={{ margin: 0, fontSize: 14, color: 'var(--text)' }}>
              {selectedTask.description ? String(selectedTask.description) : 'Sin descripción detallada.'}
            </p>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: 12,
                background: 'var(--subtle)',
                padding: 14,
                borderRadius: 8,
              }}
            >
              <div>
                <span className="muted" style={{ fontSize: 11, display: 'block' }}>Responsable</span>
                <strong style={{ fontSize: 13 }}>
                  {getResponsibleName(selectedTask.responsible_id)}
                </strong>
              </div>

              <div>
                <span className="muted" style={{ fontSize: 11, display: 'block' }}>Peso de avance</span>
                <strong style={{ fontSize: 13 }}>{selectedTask.weight ?? 1}</strong>
              </div>

              <div>
                <span className="muted" style={{ fontSize: 11, display: 'block' }}>Fecha de inicio</span>
                <strong style={{ fontSize: 13 }}>
                  {String(selectedTask.start_date ?? selectedTask.planned_start_at ?? '—').slice(0, 10)}
                </strong>
              </div>

              <div>
                <span className="muted" style={{ fontSize: 11, display: 'block' }}>Fecha de vencimiento</span>
                <strong style={{ fontSize: 13 }}>
                  {String(selectedTask.due_date ?? selectedTask.due_at ?? '—').slice(0, 10)}
                </strong>
              </div>

              <div>
                <span className="muted" style={{ fontSize: 11, display: 'block' }}>Avance actual</span>
                <strong style={{ fontSize: 13 }}>{selectedTask.progress ?? 0}%</strong>
              </div>

              <div>
                <span className="muted" style={{ fontSize: 11, display: 'block' }}>Exige evidencias</span>
                <strong style={{ fontSize: 13 }}>
                  {selectedTask.requires_evidence || selectedTask.evidence_required ? 'Sí' : 'No'}
                </strong>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
              <button
                type="button"
                className="button secondary"
                onClick={() => setSelectedTask(null)}
              >
                Cerrar
              </button>

              <button
                type="button"
                className="button primary"
                onClick={() => {
                  const href = (data.connected ? '/tareas?id=' : '/vista-previa?modulo=tareas&id=') + selectedTask.id;
                  router.push(href);
                }}
              >
                Ver en Tablero de Tareas
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
