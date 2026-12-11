'use client';
import { useState } from 'react';
import { ProjectAreaField } from './project-area-field';
import { TaskAssignmentFields } from '@/features/tasks/task-assignment-fields';
import { hasGrant, type Row, type WorkspaceData } from '../domain/types';
import { RequestFields } from '@/features/materials/components/request-fields';
import { useWorkspaceSelection } from './selection-provider';
import { Dialog } from './dialog';
import { taskDay } from '../domain/task-edit';
import type { MutationResult } from '../application/actions';
import { label } from './labels';
import { Icon } from '@/components/shared/icon';

export function Editor({
  kind,
  row,
  organizationId,
  data,
  onClose,
  onSave,
}: {
  kind: string;
  row?: Row;
  organizationId: string;
  data: WorkspaceData;
  onClose: () => void;
  onSave: (kind: string, payload: Record<string, unknown>) => Promise<MutationResult>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { projectId: selectedProject } = useWorkspaceSelection();

  const selectableProjects = data.projects.filter(
    p =>
      p.organization_id === organizationId &&
      (kind !== 'task.save' ||
        (hasGrant(data.grants, 'task.manage', organizationId, String(p.id), (row?.area_id ?? p.area_id) as string | null) &&
          hasGrant(
            data.grants,
            row ? 'task.manage' : 'task.create',
            organizationId,
            String(p.id),
            (row?.area_id ?? p.area_id) as string | null
          )))
  );

  const [projectId, setProjectId] = useState(
    String(row?.project_id ?? selectableProjects.find(p => p.id === selectedProject)?.id ?? selectableProjects[0]?.id ?? '')
  );
  const [taskStatus, setTaskStatus] = useState(String(row?.status_code ?? 'pending'));
  const [taskProgress, setTaskProgress] = useState(String(row?.progress ?? 0));
  const [items, setItems] = useState(
    row && kind === 'request.create'
      ? data.requestItems
          .filter(i => i.request_id === row.id)
          .map(i => ({
            material_id: String(i.material_id),
            warehouse_id: String(i.preferred_warehouse_id),
            quantity: String(i.quantity_requested),
          }))
      : [{ material_id: '', warehouse_id: '', quantity: '1' }]
  );

  const title = (
    {
      'project.save': row ? 'Editar proyecto' : 'Nuevo proyecto',
      'task.save': row ? 'Editar tarea' : 'Nueva tarea',
      'material.create': 'Registrar material en catálogo',
      'area.create': 'Nueva área organizacional',
      'request.create': row ? 'Editar solicitud de materiales' : 'Solicitar materiales',
      'diagram.save': row ? 'Editar diagrama' : 'Nuevo diagrama',
    } as Record<string, string>
  )[kind];

  function input(
    name: string,
    caption: string,
    type = 'text',
    required = false,
    extra: Record<string, unknown> = {}
  ) {
    return (
      <label>
        <span>
          {caption} {required && <span className="required">*</span>}
        </span>
        <input name={name} type={type} defaultValue={String(row?.[name] ?? '')} required={required} {...extra} />
      </label>
    );
  }

  function select(name: string, caption: string, options: string[], fallback: string) {
    return (
      <label>
        <span>{caption}</span>
        <select name={name} defaultValue={String(row?.[name] ?? fallback)}>
          {options.map(o => (
            <option value={o} key={o}>
              {label(o)}
            </option>
          ))}
        </select>
      </label>
    );
  }

  const projectSelect = (
    <label>
      <span>
        Proyecto <span className="required">*</span>
      </span>
      <select
        name="project_id"
        value={projectId}
        required
        disabled={!!row && ['task.save', 'request.create'].includes(kind)}
        onChange={e => {
          setProjectId(e.target.value);
          if (kind === 'request.create') setItems([{ material_id: '', warehouse_id: '', quantity: '1' }]);
        }}
      >
        <option value="">Selecciona un proyecto</option>
        {selectableProjects.map(p => (
          <option key={String(p.id)} value={String(p.id)}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <Dialog title={title} className={kind === 'request.create' ? 'request-editor-dialog' : ''} onClose={()=>{if(!busy)onClose();}} wide={['request.create', 'task.save', 'project.save'].includes(kind)}>
      <form
        className="editor-form"
        onSubmit={async e => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError('');
          try {
            const fd = new FormData(e.currentTarget);
            const payload: Record<string, unknown> = {
              ...Object.fromEntries(fd),
              organization_id: organizationId,
              id: row?.id,
            };
            if (['task.save', 'request.create', 'diagram.save'].includes(kind)) payload.project_id = projectId;
            if (kind === 'request.create') payload.items = items;
            const done = await onSave(kind === 'request.create' && row ? 'request.update' : kind, payload);
            if (done.ok) onClose();
            else setError(done.message);
          } catch {
            setError('No se pudo contactar con el servidor. Revisa tu conexión e intenta de nuevo.');
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          {kind === 'project.save' && (
            <>
              <div className="form-section-header full">
                <span className="request-step">01</span>
                <div>
                  <h3>Datos del proyecto</h3>
                  <p>Indica cómo se llama el proyecto y quién lo organiza.</p>
                </div>
              </div>
              {input('code', 'Código del proyecto', 'text', true, {
                maxLength: 40,
                placeholder: 'Ej.: PRY-2026-01',
              })}
              {input('name', 'Nombre del proyecto', 'text', true, {
                maxLength: 200,
                placeholder: 'Ej.: Despliegue de Fibra Óptica Sede Norte',
              })}
              <ProjectAreaField
                data={data}
                organizationId={organizationId}
                initialArea={String(row?.area_id ?? '')}
                onBusyChange={setBusy}
              />
              {select(
                'status_code',
                'Estado',
                ['draft', 'planning', 'active', 'on_hold', 'cancelled', ...(['closing','completed'].includes(String(row?.status_code))?[String(row?.status_code)]:[])],
                'planning'
              )}

              <details className="workflow-options full"><summary>Fechas y presupuesto (opcional)</summary><div className="form-grid">              <div className="form-section-header full">
                <span className="request-step">02</span>
                <div>
                  <h3>Cronograma y presupuesto</h3>
                  <p>Establece el horizonte temporal previsto y el techo presupuestal en soles.</p>
                </div>
              </div>
              {input('planned_start_date', 'Fecha de inicio prevista', 'date')}
              {input('planned_end_date', 'Fecha de entrega prevista', 'date', false, {readOnly:!!row?.planned_end_date})}
              {row?.planned_end_date&&<p className="form-help full">Para ampliar el plazo, solicita la confirmación de los jefes en Cierre y fechas del proyecto.</p>}
              {input('budget', 'Presupuesto asignado (S/)', 'number', false, {
                min: 0,
                step: '0.01',
                placeholder: '0.00',
                readOnly:
                  !!row &&
                  !hasGrant(
                    data.grants,
                    'project.manage_budget',
                    organizationId,
                    String(row.id),
                    row.area_id as string | null
                  ),
              })}</div></details>
            </>
          )}

          {kind === 'task.save' && (
            <>
              <div className="form-section-header full">
                <span className="request-step">01</span>
                <div>
                  <h3>Definición de la tarea</h3>
                  <p>Elige el proyecto, describe el trabajo y asigna un responsable.</p>
                </div>
              </div>
              {projectSelect}
              {input('title', 'Título de la tarea', 'text', true, {
                maxLength: 200,
                placeholder: 'Ej.: Instalación de gabinete y fusión de hilos',
              })}
              <label>
                <span>Estado</span>
                <select
                  name="status_code"
                  value={taskStatus}
                  onChange={e => {
                    setTaskStatus(e.target.value);
                    if (e.target.value === 'completed') setTaskProgress('100');
                  }}
                >
                  {Array.from(new Set(['pending', 'in_progress', 'blocked', ...(row ? ['cancelled'] : []), taskStatus])).map(
                    s => (
                      <option key={s} value={s} disabled={['in_review', 'completed', 'needs_changes'].includes(s)}>
                        {label(s)}
                      </option>
                    )
                  )}
                </select>
              </label>
              {select('priority_code', 'Prioridad', ['low', 'medium', 'high', 'critical'], 'medium')}
              <label>
                <span>
                  Fecha de entrega <span className="required">*</span>
                </span>
                <input type="date" required name="due_at" defaultValue={taskDay(row?.due_at)} />
              </label>
              <input type="hidden" name="progress" value={taskProgress}/>
              <p className="form-help full">Avance aprobado: {taskProgress}%. Se actualiza al aprobar entregas, sin editarlo a mano.</p>
            </>
          )}

          {kind === 'material.create' && (
            <>
              <div className="form-section-header full">
                <span className="request-step">01</span>
                <div>
                  <h3>Ficha técnica del material</h3>
                  <p>Registra el ítem en el catálogo maestro. Las existencias ingresan mediante compras o almacén.</p>
                </div>
              </div>
              {input('sku', 'Código / SKU', 'text', true, { maxLength: 40, placeholder: 'Ej.: MAT-CAB-001' })}
              {input('name', 'Nombre del material', 'text', true, {
                maxLength: 200,
                placeholder: 'Ej.: Cable UTP Cat 6 Exterior',
              })}
              {input('unit_of_measure', 'Unidad de medida', 'text', true, {
                placeholder: 'metro, unidad, rollo, caja…',
              })}
              {select('material_kind', 'Clasificación', ['consumable', 'returnable', 'service', 'license'], 'consumable')}
              {input('minimum_stock', 'Stock mínimo de alerta', 'number', false, {
                min: 0,
                step: '0.0001',
                placeholder: '0',
              })}
              {input('standard_cost', 'Costo unitario referencial (S/)', 'number', false, {
                min: 0,
                step: '0.01',
                placeholder: '0.00',
              })}
            </>
          )}

          {kind === 'area.create' && (
            <>
              {input('code', 'Código del área', 'text', true, { placeholder: 'Ej.: ING-RED' })}
              {input('name', 'Nombre del área', 'text', true, { placeholder: 'Ej.: Ingeniería y Planta Externa' })}
            </>
          )}

          {kind === 'diagram.save' && (
            <>
              {projectSelect}
              {input('name', 'Nombre del diagrama', 'text', true, { placeholder: 'Ej.: Flujo de tendido troncal' })}
              <label className="full">
                <span>
                  Código Mermaid <span className="required">*</span>
                </span>
                <textarea
                  className="code-input"
                  name="source"
                  rows={9}
                  required
                  defaultValue={String(row?.source ?? 'flowchart TD\n  A[Inicio] --> B[Actividad]\n  B --> C[Fin]')}
                />
              </label>
            </>
          )}

          {kind === 'request.create' && (
            <>
              <section className="request-section full" aria-labelledby="request-info-title">
                <div className="request-section-heading">
                  <span className="request-step">01</span>
                  <div>
                    <h3 id="request-info-title">Datos de la solicitud</h3>
                    <p>Elige para qué proyecto necesitas materiales y cuándo los necesitas.</p>
                  </div>
                </div>
                <div className="request-context-grid">
                  <div className="request-project-field">{projectSelect}</div>
                  {select('priority_code', 'Prioridad', ['low', 'medium', 'high', 'critical'], 'medium')}
                  <label>
                    <span>
                      Fecha requerida <span className="required">*</span>
                    </span>
                    <input
                      name="needed_at"
                      type="date"
                      required
                      defaultValue={String(row?.needed_at ?? '').slice(0, 10)}
                    />
                  </label>
                  <label className="request-justification-field">
                    <span>
                      ¿Para qué los necesitas? <span className="required">*</span>
                    </span>
                    <textarea
                      name="justification"
                      rows={2}
                      required
                      maxLength={5000}
                      defaultValue={String(row?.justification ?? '')}
                      placeholder="Explica para qué frente o actividad necesitas los materiales."
                    />
                  </label>
                </div>
              </section>
              <RequestFields
                key={projectId}
                data={data}
                organizationId={organizationId}
                projectId={projectId}
                row={row}
                items={items}
                onItems={setItems}
              />
            </>
          )}

          {['project.save', 'task.save', 'area.create'].includes(kind) && (
            <label className="full">
              <span>Descripción y alcance</span>
              <textarea
                name="description"
                rows={3}
                maxLength={5000}
                defaultValue={String(row?.description ?? '')}
                placeholder="Objetivo, alcance, entregables esperados o indicaciones para el equipo."
              />
            </label>
          )}

          {kind === 'task.save' && <TaskAssignmentFields key={projectId} data={data} projectId={projectId} row={row} />}
        </div>

        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}

        <div className="dialog-footer">
          <button type="button" className="button secondary" onClick={onClose} disabled={busy}>
            Cancelar
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? 'Guardando…' : kind === 'request.create' ? 'Guardar borrador' : row ? 'Guardar cambios' : kind === 'task.save' ? 'Crear tarea' : kind === 'project.save' ? 'Crear proyecto' : 'Guardar'}
            <Icon name="check" size={17} />
          </button>
        </div>
      </form>
    </Dialog>
  );
}
