'use client';
import { useMemo, useState } from 'react';
import type { Row, WorkspaceData } from '@/features/workspace/domain/types';
import { Icon } from '@/components/shared/icon';
import { label, date } from '@/features/workspace/components/labels';

export function FieldInspectionSheet({
  data,
  organizationId,
  projectId,
  onClose,
}: {
  data: WorkspaceData;
  organizationId: string;
  projectId: string;
  onClose: () => void;
}) {
  const projects = data.projects.filter(p => p.organization_id === organizationId);
  const [currentProject, setCurrentProject] = useState(projectId === 'all' ? (projects[0]?.id ? String(projects[0].id) : 'all') : projectId);
  const [evaluatorName, setEvaluatorName] = useState(data.userName || '');
  const [evaluatorRole, setEvaluatorRole] = useState('Inspector / Supervisor de Calidad');
  const residentFor = (selectedProject: string) => {
    const manager = data.projectMembers.find(m => m.project_id === selectedProject && m.is_project_manager && !m.left_at && data.members.some(member => member.id === m.member_id && member.status === 'active'));
    const member = data.members.find(m => m.id === manager?.member_id);
    return String(data.profiles.find(p => p.id === member?.user_id)?.display_name || 'Residente de Proyecto');
  };
  const [residentName, setResidentName] = useState(() => residentFor(currentProject));
  const [inspectionDate, setInspectionDate] = useState(() => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()));
  const [frontLocation, setFrontLocation] = useState('Frente de obra / Instalaciones principales');
  const [generalObservations, setGeneralObservations] = useState('');
  const [globalVerdict, setGlobalVerdict] = useState<'conforme' | 'conforme_observaciones' | 'no_conforme'>('conforme');

  // Tasks of the selected project
  const projectTasks = useMemo(() => {
    return data.tasks.filter(t => currentProject === 'all' || t.project_id === currentProject);
  }, [data.tasks, currentProject]);

  // Local state for each task's in-situ evaluation
  const [taskEvaluations, setTaskEvaluations] = useState<Record<string, { progress: number; status: 'conforme' | 'observado' | 'no_ejecutado' | 'pendiente'; note: string }>>({});

  const evalFor = (taskId: string, initialProgress: number) => {
    return taskEvaluations[taskId] ?? {
      progress: initialProgress,
      status: initialProgress === 100 ? 'conforme' : initialProgress > 0 ? 'observado' : 'pendiente',
      note: '',
    };
  };

  const updateTaskEval = (taskId: string, patch: Partial<{ progress: number; status: 'conforme' | 'observado' | 'no_ejecutado' | 'pendiente'; note: string }>, initialProgress: number) => {
    setTaskEvaluations(prev => {
      const current = prev[taskId] ?? {
        progress: initialProgress,
        status: initialProgress === 100 ? 'conforme' : initialProgress > 0 ? 'observado' : 'pendiente',
        note: '',
      };
      return { ...prev, [taskId]: { ...current, ...patch } };
    });
  };

  // Metrics
  const theoreticalAvg = projectTasks.length
    ? Math.round(projectTasks.reduce((acc, t) => acc + Number(t.progress || 0), 0) / projectTasks.length)
    : 0;

  const verifiedAvg = projectTasks.length
    ? Math.round(projectTasks.reduce((acc, t) => acc + (evalFor(String(t.id), Number(t.progress || 0)).progress || 0), 0) / projectTasks.length)
    : 0;

  const projectObj = projects.find(p => p.id === currentProject);
  const orgObj = data.organizations.find(o => o.id === organizationId);

  const printSheet = () => {
    window.print();
  };

  return (
    <div className="field-inspection-container">
      {/* Barra de control en pantalla (se oculta al imprimir) */}
      <div className="inspection-screen-toolbar no-print">
        <div className="toolbar-info">
          <h3>Evaluación en campo</h3>
          <p className="muted">Herramienta para corroborar en sitio el avance físico de actividades y materiales.</p>
        </div>
        <div className="toolbar-actions">
          <button type="button" className="button secondary small" onClick={() => {
            const batch: Record<string, { progress: number; status: 'conforme' | 'observado' | 'no_ejecutado' | 'pendiente'; note: string }> = {};
            projectTasks.forEach(t => {
              batch[String(t.id)] = {
                progress: Number(t.progress || 0),
                status: Number(t.progress) === 100 ? 'conforme' : 'conforme',
                note: 'Verificado conforme en sitio',
              };
            });
            setTaskEvaluations(batch);
          }}>
            <Icon name="check" size={15}/> Marcar todo conforme
          </button>
          <button type="button" className="button primary small" onClick={printSheet}>
            <Icon name="download" size={15}/> Imprimir / Exportar PDF
          </button>
          <button type="button" className="button secondary small" onClick={onClose}>
            Cerrar
          </button>
        </div>
      </div>

      {/* Parámetros de la inspección en pantalla */}
      <div className="panel inspection-params-panel no-print">
        <div className="form-grid">
          <label>
            Proyecto a evaluar *
            <select value={currentProject} onChange={e => { setCurrentProject(e.target.value); setResidentName(residentFor(e.target.value)); }}>
              {projects.map(p => (
                <option key={String(p.id)} value={String(p.id)}>{p.name}</option>
              ))}
            </select>
          </label>
          <label>
            Fecha de inspección
            <input type="date" value={inspectionDate} onChange={e => setInspectionDate(e.target.value)} />
          </label>
          <label>
            Evaluador / Inspector presencial *
            <input value={evaluatorName} onChange={e => setEvaluatorName(e.target.value)} placeholder="Nombre del inspector en campo" />
          </label>
          <label>
            Cargo o entidad evaluadora
            <input value={evaluatorRole} onChange={e => setEvaluatorRole(e.target.value)} placeholder="Ej. Supervisor de Calidad / Auditor" />
          </label>
          <label>
            Residente o Responsable en sitio
            <input value={residentName} onChange={e => setResidentName(e.target.value)} placeholder="Nombre del jefe / residente" />
          </label>
          <label>
            Frente de trabajo / Ubicación
            <input value={frontLocation} onChange={e => setFrontLocation(e.target.value)} placeholder="Ubicación física inspeccionada" />
          </label>
        </div>
      </div>

      {/* HOJA IMPRIMIBLE Y FORMAL DE INSPECCIÓN */}
      <article className="inspection-document-sheet">
        {/* Encabezado Formal */}
        <header className="sheet-header">
          <div className="sheet-brand">
            <span className="sheet-brand-name">{orgObj?.name ?? 'NEXO GESTIÓN'}</span>
            <span className="sheet-doc-type">ACTA DE INSPECCIÓN TÉCNICA Y CRONOGRAMA DE ACTIVIDADES EN CAMPO</span>
          </div>
          <div className="sheet-meta">
            <div><span>Fecha de emisión:</span> <strong>{inspectionDate}</strong></div>
            <div><span>Código de proyecto:</span> <strong>{projectObj?.code ?? 'PROJ'}</strong></div>
            <div><span>Estado actual:</span> <strong>{label(projectObj?.status_code ?? 'active')}</strong></div>
          </div>
        </header>

        {/* Ficha de Identificación */}
        <section className="sheet-section sheet-id-grid">
          <div><span>Proyecto:</span> <strong>{projectObj?.name ?? 'Todos los proyectos'}</strong></div>
          <div><span>Frente / Ubicación:</span> <strong>{frontLocation}</strong></div>
          <div><span>Evaluador Presencial:</span> <strong>{evaluatorName} ({evaluatorRole})</strong></div>
          <div><span>Residente / Responsable:</span> <strong>{residentName}</strong></div>
        </section>

        {/* Indicadores Ponderados */}
        <section className="sheet-metrics-row">
          <div className="metric-box">
            <span>Actividades programadas</span>
            <strong>{projectTasks.length}</strong>
          </div>
          <div className="metric-box">
            <span>Avance Teórico (Sistema)</span>
            <strong>{theoreticalAvg}%</strong>
          </div>
          <div className="metric-box metric-box-highlight">
            <span>Avance Físico Constatado</span>
            <strong>{verifiedAvg}%</strong>
          </div>
          <div className="metric-box">
            <span>Desviación en Campo</span>
            <strong style={{ color: verifiedAvg >= theoreticalAvg ? '#2e7d32' : '#c62828' }}>
              {verifiedAvg - theoreticalAvg >= 0 ? `+${verifiedAvg - theoreticalAvg}%` : `${verifiedAvg - theoreticalAvg}%`}
            </strong>
          </div>
        </section>

        {/* Tabla del Cronograma y Verificación */}
        <section className="sheet-section">
          <h4 className="sheet-subtitle">1. CRONOGRAMA DE TAREAS Y VERIFICACIÓN FÍSICA IN-SITU</h4>
          <div className="sheet-table-scroll" role="region" aria-label="Cronograma y verificación de tareas" tabIndex={0}><table className="sheet-table">
            <thead>
              <tr>
                <th style={{ width: '40px' }}>#</th>
                <th>Tarea / Criterios de Aceptación</th>
                <th>Responsable</th>
                <th>Plazo</th>
                <th style={{ width: '70px', textAlign: 'center' }}>% Teór.</th>
                <th style={{ width: '90px', textAlign: 'center' }}>% Físico</th>
                <th style={{ width: '130px' }}>Dictamen</th>
                <th>Observación Técnica</th>
              </tr>
            </thead>
            <tbody>
              {projectTasks.map((t, idx) => {
                const evalData = evalFor(String(t.id), Number(t.progress || 0));
                const assignee = data.assignees.find(a => a.task_id === t.id && a.assignment_type === 'responsible');
                const member = data.members.find(m => m.id === assignee?.member_id);
                const respName = member ? String(data.profiles.find(p => p.id === member.user_id)?.display_name ?? 'Asignado') : 'Sin asignar';
                const relatedRequests = data.requests.filter(r => r.task_id === t.id);

                return (
                  <tr key={String(t.id)} className={'row-eval-' + evalData.status}>
                    <td style={{ textAlign: 'center', fontWeight: 600 }}>{idx + 1}</td>
                    <td>
                      <strong>{t.title}</strong>
                      <span className="sheet-criteria-text">
                        {t.acceptance_criteria ? `Criterios: ${t.acceptance_criteria}` : (t.description ? `Alcance: ${t.description}` : 'Sin criterios especificados.')}
                      </span>
                      {relatedRequests.length > 0 && (
                        <span className="sheet-material-chip">
                          <Icon name="materials" size={12}/> {relatedRequests.length} solicitud(es) de material asociada(s)
                        </span>
                      )}
                    </td>
                    <td>{respName}</td>
                    <td>{date(t.due_at)}</td>
                    <td style={{ textAlign: 'center', fontWeight: 600 }}>{Number(t.progress || 0)}%</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className="print-only"><strong>{evalData.progress}%</strong></span>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        className="no-print eval-input-progress"
                        value={evalData.progress}
                        onChange={e => updateTaskEval(String(t.id), { progress: Math.min(100, Math.max(0, Number(e.target.value))) }, Number(t.progress || 0))}
                      />
                    </td>
                    <td>
                      <span className="print-only sheet-tag-status">
                        {evalData.status === 'conforme' ? '✓ Conforme' : evalData.status === 'observado' ? '! Observado' : evalData.status === 'no_ejecutado' ? '✗ No Ejecutado' : 'Pendiente'}
                      </span>
                      <select
                        className="no-print eval-select-status"
                        value={evalData.status}
                        onChange={e => updateTaskEval(String(t.id), { status: e.target.value as any }, Number(t.progress || 0))}
                      >
                        <option value="conforme">Conforme</option>
                        <option value="observado">Observado</option>
                        <option value="no_ejecutado">No ejecutado</option>
                        <option value="pendiente">Pendiente</option>
                      </select>
                    </td>
                    <td>
                      <span className="print-only">{evalData.note || '—'}</span>
                      <input
                        type="text"
                        placeholder="Nota de campo…"
                        className="no-print eval-input-note"
                        value={evalData.note}
                        onChange={e => updateTaskEval(String(t.id), { note: e.target.value }, Number(t.progress || 0))}
                      />
                    </td>
                  </tr>
                );
              })}
              {!projectTasks.length && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: '24px' }}>
                    No hay tareas programadas para este proyecto.
                  </td>
                </tr>
              )}
            </tbody>
          </table></div>
        </section>

        {/* Dictamen General y Observaciones */}
        <section className="sheet-section sheet-verdict-section">
          <h4 className="sheet-subtitle">2. DICTAMEN GENERAL DE LA EVALUACIÓN PRESENCIAL</h4>
          <div className="verdict-controls no-print">
            <label className="radio-label">
              <input
                type="radio"
                name="verdict"
                checked={globalVerdict === 'conforme'}
                onChange={() => setGlobalVerdict('conforme')}
              />
              <strong>Favorable / Conforme:</strong> Los trabajos cumplen los criterios técnicos de calidad.
            </label>
            <label className="radio-label">
              <input
                type="radio"
                name="verdict"
                checked={globalVerdict === 'conforme_observaciones'}
                onChange={() => setGlobalVerdict('conforme_observaciones')}
              />
              <strong>Conforme con Observaciones Menores:</strong> Requiere subsanación sin paralización.
            </label>
            <label className="radio-label">
              <input
                type="radio"
                name="verdict"
                checked={globalVerdict === 'no_conforme'}
                onChange={() => setGlobalVerdict('no_conforme')}
              />
              <strong>No Conforme / Desfavorable:</strong> Desviación crítica de cronograma o especificaciones.
            </label>
          </div>

          <div className="print-only print-verdict-box">
            <strong>Resultado Global de la Inspección: </strong>
            <span>
              {globalVerdict === 'conforme' ? 'APROBADO CONFORME (Sin observaciones)' : globalVerdict === 'conforme_observaciones' ? 'CONFORME CONDICIONADO (Con observaciones menores para subsanar)' : 'NO CONFORME (Desviación crítica detectada)'}
            </span>
          </div>

          <div className="sheet-notes-box">
            <span className="sheet-notes-title">Observaciones y Requerimientos de Subsanación en Obra:</span>
            <div className="print-only sheet-notes-content">
              {generalObservations || 'Se constata la ejecución física de las actividades programadas en la fecha señalada, conforme a las anotaciones registradas en la tabla de tareas.'}
            </div>
            <textarea
              className="no-print sheet-notes-textarea"
              rows={3}
              placeholder="Anota aquí las observaciones globales, condiciones climáticas, disponibilidad de personal o materiales, y acuerdos de campo..."
              value={generalObservations}
              onChange={e => setGeneralObservations(e.target.value)}
            />
          </div>
        </section>

        {/* Firmas de Conformidad */}
        <section className="sheet-signatures-section">
          <div className="signature-col">
            <div className="signature-line" />
            <strong>{evaluatorName}</strong>
            <span>{evaluatorRole}</span>
            <small>Evaluador / Inspector Presencial</small>
          </div>
          <div className="signature-col">
            <div className="signature-line" />
            <strong>{residentName}</strong>
            <span>Residente / Responsable de Proyecto</span>
            <small>Recibido y Conforme en Sitio</small>
          </div>
        </section>

        <footer className="sheet-footer">
          <span>Nexo · Sistema de Gestión de Proyectos y Recursos</span>
          <span>Constatación física in-situ generada el {new Date().toLocaleDateString('es-PE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
        </footer>
      </article>
    </div>
  );
}
