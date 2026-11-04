'use client';
import {useEffect, useState} from 'react';
import {Icon} from '@/components/shared/icon';
import type {Row, WorkspaceData} from '@/features/workspace/domain/types';
import {documentTeam} from './actions';

type Member = {id: string; name: string; job: string};

export function DocumentUpload({
  data,
  organizationId,
  projects,
  project,
  recipients,
  busy,
  error,
  onProject,
  onRecipients,
  onSave,
  onClose
}: {
  data: WorkspaceData;
  organizationId: string;
  projects: Row[];
  project: string;
  recipients: string[];
  busy: boolean;
  error: string;
  onProject: (id: string) => void;
  onRecipients: (ids: string[]) => void;
  onSave: (form: HTMLFormElement) => void;
  onClose: () => void;
}) {
  const [team, setTeam] = useState<Member[]>([]);
  const [loading, setLoading] = useState(false);
  const [teamError, setTeamError] = useState('');
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [file, setFile] = useState('');
  const [area, setArea] = useState('');
  const [approvers, setApprovers] = useState(false);

  useEffect(() => {
    let active = true;
    setTeam([]);
    setQuery('');
    setPage(1);
    setArea('');
    setApprovers(false);
    setTeamError('');
    if (data.connected) {
      setLoading(true);
      documentTeam(project)
        .then(result => {
          if (active) {
            setTeam(result.members);
            setTeamError(result.error);
          }
        })
        .catch(() => {
          if (active) setTeamError('No se pudo cargar el equipo. Cierra el formulario y vuelve a intentarlo.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    } else {
      setTeam(
        data.members
          .filter(
            m =>
              m.organization_id === organizationId &&
              m.status === 'active' &&
              data.projectMembers.some(pm => pm.project_id === project && pm.member_id === m.id && !pm.left_at)
          )
          .map(m => ({
            id: String(m.id),
            name: String(data.profiles.find(p => p.id === m.user_id)?.display_name ?? 'Colaborador'),
            job: String(m.job_title ?? '')
          }))
      );
    }
    return () => {
      active = false;
    };
  }, [project, data.connected, organizationId, data.members, data.projectMembers, data.profiles]);

  const normalize = (text: string) =>
    text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
  const filtered = team.filter(m => normalize(m.name + ' ' + m.job).includes(normalize(query)));
  const pages = Math.max(1, Math.ceil(filtered.length / 10));
  const current = Math.min(page, pages);
  const allSelected = team.length > 0 && team.every(m => recipients.includes(m.id));
  const projectTasks = data.tasks.filter(t => t.project_id === project && !t.deleted_at);

  return (
    <form
      className="document-upload-form"
      onSubmit={e => {
        e.preventDefault();
        if (!loading && !teamError) onSave(e.currentTarget);
      }}
    >
      <div className="document-upload-intro">
        <Icon name="documents" size={22} />
        <div>
          <strong>Comparte el archivo con el equipo indicado</strong>
          <p>Elige el proyecto, categoría y revisa quién podrá verlo antes de cargarlo.</p>
        </div>
      </div>
      <div className="document-upload-content">
        <section className="document-upload-section">
          <div className="document-upload-section-heading">
            <span>01</span>
            <div>
              <h3>Datos del documento</h3>
              <p>Nombre, categoría, contexto y archivo que vas a compartir.</p>
            </div>
          </div>
          <div className="document-upload-fields">
            <label className="document-field">
              Proyecto *
              <select
                required
                value={project}
                disabled={busy}
                onChange={e => {
                  onProject(e.target.value);
                  onRecipients([]);
                }}
              >
                {projects.map(p => (
                  <option key={String(p.id)} value={String(p.id)}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="document-field">
              Título *
              <input name="title" required maxLength={200} placeholder="Ejemplo: Cotización de materiales" disabled={busy} />
            </label>
            <label className="document-field">
              Categoría *
              <select name="category" defaultValue="otro" disabled={busy}>
                <option value="otro">Otro</option>
                <option value="contrato">Contrato</option>
                <option value="plano">Plano</option>
                <option value="informe">Informe</option>
                <option value="acta">Acta</option>
                <option value="cotizacion">Cotización</option>
              </select>
            </label>
            <label className="document-field">
              Tarea vinculada (opcional)
              <select name="task_id" defaultValue="" disabled={busy}>
                <option value="">Sin tarea vinculada</option>
                {projectTasks.map(t => (
                  <option key={String(t.id)} value={String(t.id)}>
                    {t.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="document-field">
              Fecha de vencimiento (opcional)
              <input type="date" name="expires_at" disabled={busy} />
            </label>
            <label className="document-field document-upload-full">
              Descripción
              <textarea
                name="description"
                maxLength={4000}
                rows={2}
                placeholder="Indica qué contiene el documento y para qué se utilizará."
                disabled={busy}
              />
            </label>
          </div>
          <label className="document-upload-box">
            <span className="document-upload-icon">
              <Icon name="documents" size={24} />
            </span>
            <strong>{file || 'Selecciona el archivo que vas a compartir'}</strong>
            <span>PDF, Word, Excel, JPG, PNG o TXT · máximo 20 MB</span>
            <input
              type="file"
              name="file"
              required
              disabled={busy}
              accept=".pdf,.docx,.xlsx,.jpg,.jpeg,.png,.txt"
              onChange={e => setFile(e.target.files?.[0]?.name ?? '')}
            />
          </label>
        </section>

        <section className="document-upload-section">
          <div className="document-upload-section-heading">
            <span>02</span>
            <div>
              <h3>Quién puede verlo y descargarlo</h3>
              <p>Selecciona personas o comparte con grupos autorizados del proyecto.</p>
            </div>
          </div>
          <div className="document-upload-fields">
            <label className="document-field">
              Área destinataria (opcional)
              <select name="area_id" value={area} disabled={busy} onChange={e => setArea(e.target.value)}>
                <option value="">Sin área adicional</option>
                {data.areas
                  .filter(a => a.organization_id === organizationId)
                  .map(a => (
                    <option key={String(a.id)} value={String(a.id)}>
                      {a.name}
                    </option>
                  ))}
              </select>
              <small>Usuarios con un rol de esa área y acceso al proyecto.</small>
            </label>
            <label className={'document-approver-option ' + (approvers ? 'selected' : '')}>
              <input
                name="material_approvers"
                type="checkbox"
                checked={approvers}
                disabled={busy}
                onChange={e => setApprovers(e.target.checked)}
              />
              <Icon name="approvals" size={20} />
              <span>
                <strong>Aprobadores de materiales</strong>
                <small>Responsables con permiso de aprobación en este proyecto.</small>
              </span>
            </label>
          </div>

          <div className="document-team-heading">
            <div>
              <h4>Colaboradores del proyecto</h4>
              <span>
                {recipients.length} seleccionados de {team.length}
              </span>
            </div>
            <button
              type="button"
              className="button secondary small"
              disabled={busy || loading || !team.length}
              onClick={() => onRecipients(allSelected ? [] : team.map(m => m.id))}
            >
              {allSelected ? 'Quitar selección de todos' : 'Seleccionar todo el equipo'}
            </button>
          </div>

          <label className="document-team-search">
            <Icon name="search" size={17} />
            <input
              aria-label="Buscar colaboradores por nombre o cargo"
              placeholder="Buscar por nombre o cargo…"
              value={query}
              disabled={busy || loading}
              onChange={e => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </label>
          {query && filtered.length > 0 && (
            <button
              type="button"
              className="text-link document-select-results"
              disabled={busy || loading}
              onClick={() => onRecipients([...new Set([...recipients, ...filtered.map(m => m.id)])])}
            >
              Seleccionar los {filtered.length} resultados de la búsqueda
            </button>
          )}

          {loading ? (
            <p className="document-team-empty" role="status">
              Cargando el equipo completo…
            </p>
          ) : teamError ? (
            <p className="document-detail-error" role="alert">
              {teamError}
            </p>
          ) : (
            <>
              <div className="document-team-list">
                {filtered.slice((current - 1) * 10, current * 10).map(m => (
                  <label
                    className={'document-team-person ' + (recipients.includes(m.id) ? 'selected' : '')}
                    key={m.id}
                  >
                    <input
                      type="checkbox"
                      checked={recipients.includes(m.id)}
                      disabled={busy}
                      onChange={e =>
                        onRecipients(
                          e.target.checked ? [...new Set([...recipients, m.id])] : recipients.filter(id => id !== m.id)
                        )
                      }
                    />
                    <span className="document-person-avatar">
                      {m.name
                        .split(' ')
                        .filter(Boolean)
                        .slice(0, 2)
                        .map(part => part[0])
                        .join('')
                        .toUpperCase()}
                    </span>
                    <span>
                      <strong>{m.name}</strong>
                      <small>{m.job || 'Colaborador del proyecto'}</small>
                    </span>
                    <Icon name="check" size={16} />
                  </label>
                ))}
                {!filtered.length && (
                  <p className="document-team-empty">
                    {team.length ? 'No hay coincidencias con esa búsqueda.' : 'Este proyecto no tiene colaboradores activos asignados.'}
                  </p>
                )}
              </div>
              {filtered.length > 10 && (
                <div className="document-team-pagination">
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={busy || current <= 1}
                    onClick={() => setPage(current - 1)}
                  >
                    Anterior
                  </button>
                  <span>
                    {current} de {pages} · {filtered.length} colaboradores
                  </span>
                  <button
                    type="button"
                    className="button secondary small"
                    disabled={busy || current >= pages}
                    onClick={() => setPage(current + 1)}
                  >
                    Siguiente
                  </button>
                </div>
              )}
            </>
          )}

          {recipients.length > 0 && (
            <div className="document-selected-summary">
              <strong>Personas seleccionadas ({recipients.length})</strong>
              <div className="document-access-chips">
                {team
                  .filter(m => recipients.includes(m.id))
                  .slice(0, 5)
                  .map(m => (
                    <button
                      type="button"
                      className="document-group-chip"
                      key={m.id}
                      disabled={busy}
                      aria-label={`Quitar a ${m.name}`}
                      onClick={() => onRecipients(recipients.filter(id => id !== m.id))}
                    >
                      {m.name}
                      <Icon name="close" size={12} />
                    </button>
                  ))}
                {recipients.length > 5 && <span className="document-group-chip">+{recipients.length - 5} personas</span>}
              </div>
              <button type="button" className="text-link" disabled={busy} onClick={() => onRecipients([])}>
                Limpiar selección
              </button>
            </div>
          )}
        </section>

        <section className="document-upload-audience" aria-label="Resumen de acceso">
          <Icon name="approvals" size={22} />
          <div>
            <strong>
              {allSelected
                ? 'Todo el equipo actual del proyecto'
                : recipients.length
                ? `${recipients.length} ${recipients.length === 1 ? 'persona seleccionada' : 'personas seleccionadas'}`
                : area || approvers
                ? 'Grupos seleccionados'
                : 'Solo responsables de gestión'}
              {area ? ' · ' + data.areas.find(a => a.id === area)?.name : ''}
              {approvers ? ' · Aprobadores de materiales' : ''}
            </strong>
            <p>
              El autor, el jefe del proyecto y los administradores también pueden gestionarlo.
              {allSelected
                ? ' La selección incluye los colaboradores actuales; las nuevas incorporaciones no se añaden automáticamente.'
                : ''}
            </p>
          </div>
        </section>
        {error && (
          <p className="document-detail-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="document-upload-footer">
        <span>
          <Icon name="approvals" size={15} />
          Documento con acceso privado
        </span>
        <div>
          <button type="button" className="button secondary" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button className="button primary" disabled={busy || loading || !!teamError || !data.connected}>
            {busy ? 'Cargando…' : 'Cargar y compartir'}
            <Icon name="arrow" size={16} />
          </button>
        </div>
      </div>
    </form>
  );
}
