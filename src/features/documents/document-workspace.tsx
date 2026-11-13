'use client';
import {Icon} from '@/components/shared/icon';
import {DocumentUpload} from './document-upload';
import {DocumentDetail} from './document-detail';
import {useEffect, useRef, useState} from 'react';
import {useSearchParams} from 'next/navigation';
import {createClient} from '@/lib/supabase/client';
import {hasGrant, type WorkspaceData} from '@/features/workspace/domain/types';
import {Dialog} from '@/features/workspace/components/dialog';
import {documentCommand, documentUrl, listDocuments} from './actions';

export type Version = {
  id: string;
  version: number;
  file_name: string;
  size_bytes: number;
  mime_type: string;
  created_at: string;
  note: string;
};

export type Document = {
  id: string;
  project_id: string;
  title: string;
  description: string;
  category?: string;
  task_id?: string | null;
  task_title?: string | null;
  expires_at?: string | null;
  area_id: string | null;
  recipient_ids: string[];
  material_approvers: boolean;
  corrections_enabled: boolean;
  status: string;
  review_note: string;
  can_manage: boolean;
  can_review: boolean;
  can_upload: boolean;
  versions: Version[];
};

const statuses: Record<string, string> = {
  pending: 'Pendiente de revisión',
  needs_changes: 'Corrección solicitada',
  approved: 'Aprobado'
};

const categoryLabels: Record<string, string> = {
  contrato: 'Contrato',
  plano: 'Plano',
  informe: 'Informe',
  acta: 'Acta',
  cotizacion: 'Cotización',
  otro: 'Otro'
};

export function DocumentWorkspace({
  data,
  organizationId,
  projectId,
  onProjectChange
}: {
  data: WorkspaceData;
  organizationId: string;
  projectId: string;
  onProjectChange: (id: string) => void;
}) {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const searchParams = useSearchParams();
  const targetDocId = searchParams.get('id');
  const handledDocIdRef = useRef<string | null>(null);
  const [selected, setSelected] = useState<Document | null>(null);
  const [creating, setCreating] = useState(false);
  const [project, setProject] = useState('');
  const [recipients, setRecipients] = useState<string[]>([]);
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('newest');
  const [preview, setPreview] = useState<{url: string; name: string; mime: string} | null>(null);

  const projects = data.projects.filter(p => p.organization_id === organizationId);

  useEffect(() => {
    if (!targetDocId || handledDocIdRef.current === targetDocId) return;
    const match = documents.find(d => d.id === targetDocId);
    if (match) {
      handledDocIdRef.current = targetDocId;
      setSelected(match);
    }
  }, [documents, targetDocId]);
  const canCreate = (id: string) =>
    !!data.platformAdmin ||
    hasGrant(data.grants, 'document.manage', organizationId, id, String(projects.find(p => p.id === id)?.area_id ?? ''));

  async function refresh() {
    if (!data.connected) return;
    setLoading(true);
    try {
      const result = await listDocuments(organizationId);
      setError(result.error);
      setDocuments(result.data as Document[]);
    } catch {
      setError('No se pudo consultar documentos. Intenta actualizar.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    let active = true;
    setSelected(null);
    setCreating(false);
    setPage(1);
    setStatus('all');
    setDocuments([]);
    setError('');
    if (!data.connected) {
      setDocuments(
        data.documents
          .filter(d => d.organization_id === organizationId)
          .map(d => ({
            id: String(d.id),
            project_id: String(d.project_id),
            title: String(d.title),
            description: String(d.description ?? ''),
            category: 'otro',
            task_id: null,
            task_title: null,
            expires_at: null,
            area_id: d.area_id ? String(d.area_id) : null,
            recipient_ids: data.members.filter(m => m.organization_id === organizationId).map(m => String(m.id)),
            material_approvers: true,
            corrections_enabled: false,
            status: 'pending',
            review_note: '',
            can_manage: true,
            can_review: true,
            can_upload: true,
            versions: [
              {
                id: 'preview-version',
                version: 1,
                file_name: String(d.file_name ?? 'propuesta.docx'),
                mime_type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                size_bytes: 33280,
                created_at: '2026-10-11T19:54:00Z',
                note: ''
              }
            ]
          }))
      );
    }
    if (data.connected) {
      setLoading(true);
      listDocuments(organizationId)
        .then(r => {
          if (active) {
            setDocuments(r.data as Document[]);
            setError(r.error);
          }
        })
        .catch(() => {
          if (active) setError('No se pudo consultar documentos.');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [organizationId, data.connected, data.documents, data.members]);

  const scoped = documents.filter(d => projectId === 'all' || d.project_id === projectId);
  const visible = scoped
    .filter(
      d =>
        (status === 'all' || d.status === status) &&
        (d.title + ' ' + d.description + ' ' + (d.versions[0]?.file_name ?? '') + ' ' + (d.category ?? ''))
          .toLocaleLowerCase('es')
          .includes(query.toLocaleLowerCase('es'))
    )
    .sort((a, b) =>
      sort === 'name'
        ? a.title.localeCompare(b.title, 'es')
        : String(b.versions[0]?.created_at ?? '').localeCompare(String(a.versions[0]?.created_at ?? ''))
    );
  const pageCount = Math.max(1, Math.ceil(visible.length / 10));
  const currentPage = Math.min(page, pageCount);
  const memberName = (id: string) => {
    const m = data.members.find(m => m.id === id);
    return String(
      data.profiles.find(p => p.id === m?.user_id)?.display_name ??
        data.registeredUsers.find(u => u.id === id)?.display_name ??
        m?.job_title ??
        'Usuario'
    );
  };

  async function save(form: HTMLFormElement, document?: Document) {
    const values = new FormData(form);
    const file = values.get('file');
    if (!(file instanceof File) || !file.size) {
      setError('Selecciona un archivo con contenido.');
      return;
    }
    if (file.size > 20 * 1024 * 1024) {
      setError('El archivo supera 20 MB.');
      return;
    }
    const mime =
      file.type ||
      (({
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        pdf: 'application/pdf',
        txt: 'text/plain'
      } as Record<string, string>)[file.name.split('.').pop()?.toLowerCase() ?? '']);
    if (
      ![
        'application/pdf',
        'image/jpeg',
        'image/png',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain'
      ].includes(mime)
    ) {
      setError('Formato no admitido. Usa PDF, Word, Excel, JPG, PNG o TXT.');
      return;
    }

    setBusy(true);
    setError('');
    const id = document?.id ?? crypto.randomUUID();
    const targetProjectId = document?.project_id ?? project;
    const path = `${organizationId}/${targetProjectId}/${id}/${data.userId}/${crypto.randomUUID()}`;
    const client = createClient();

    try {
      const upload = await client.storage.from('restricted-documents').upload(path, file, {contentType: mime, upsert: false});
      if (upload.error) throw new Error(upload.error.message);

      const result = await documentCommand(document ? 'version' : 'create', {
        id,
        project_id: targetProjectId,
        title: values.get('title'),
        description: values.get('description'),
        category: values.get('category') || 'otro',
        task_id: values.get('task_id') || null,
        expires_at: values.get('expires_at') || null,
        recipient_ids: recipients,
        area_id: values.get('area_id'),
        material_approvers: values.get('material_approvers') === 'on',
        corrections_enabled: false,
        storage_path: path,
        file_name: file.name,
        note: values.get('note') ?? ''
      });

      if (!result.ok) {
        await client.storage.from('restricted-documents').remove([path]);
        throw new Error(result.message);
      }
      setCreating(false);
      setSelected(null);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el documento.');
    } finally {
      setBusy(false);
    }
  }

  async function command(commandName: string, payload: Record<string, unknown>) {
    setBusy(true);
    setError('');
    try {
      const result = await documentCommand(commandName, payload);
      if (!result.ok) setError(result.message);
      else {
        setSelected(null);
        await refresh();
      }
    } catch {
      setError('No se pudo guardar. Intenta de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  async function viewFile(v: Version) {
    setBusy(true);
    setError('');
    try {
      const r = await documentUrl(v.id, false);
      if (r.error) setError(r.error);
      else setPreview({url: r.url, name: v.file_name, mime: v.mime_type});
    } catch {
      setError('No se pudo abrir el archivo.');
    } finally {
      setBusy(false);
    }
  }

  async function download(id: string) {
    setBusy(true);
    try {
      const r = await documentUrl(id);
      if (r.error) setError(r.error);
      else {
        const link = document.createElement('a');
        link.href = r.url;
        link.rel = 'noopener';
        link.click();
      }
    } catch {
      setError('No se pudo descargar.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="document-workspace document-library-screen">
      <div className="document-library-metrics">
        {[
          ['all', 'Documentos visibles', 'documents'],
          ['pending', 'Pendientes de revisión', 'tasks'],
          ['approved', 'Aprobados', 'check'],
          ['needs_changes', 'Por corregir', 'bell']
        ].map(([value, caption, icon]) => (
          <button
            type="button"
            key={value}
            className={'document-library-metric ' + (status === value ? 'selected' : '')}
            aria-pressed={status === value}
            onClick={() => {
              setStatus(value);
              setPage(1);
            }}
          >
            <div>
              <span>{caption}</span>
              <Icon name={icon} size={18} />
            </div>
            <strong>{loading ? '—' : value === 'all' ? scoped.length : scoped.filter(d => d.status === value).length}</strong>
            <small>
              {value === 'all'
                ? 'En el proyecto seleccionado'
                : value === 'pending'
                ? 'Esperando el visto bueno'
                : value === 'approved'
                ? 'Documentos validados'
                : 'Con cambios solicitados'}
            </small>
          </button>
        ))}
      </div>

      <div className="document-library-topline">
        <div>
          <h2>Biblioteca del proyecto</h2>
          <p>Consulta los archivos, sus categorías, destinatarios y el historial de cambios.</p>
        </div>
        <div className="document-library-top-actions">
          <button className="button secondary" disabled={loading || busy || !data.connected} onClick={refresh}>
            {loading ? 'Actualizando…' : 'Actualizar'}
          </button>
          {projects.some(p => canCreate(String(p.id))) && (
            <button
              className="button primary"
              disabled={busy}
              onClick={() => {
                setError('');
                setRecipients([]);
                setProject(
                  projectId !== 'all' && canCreate(projectId)
                    ? projectId
                    : String(projects.find(p => canCreate(String(p.id)))?.id ?? '')
                );
                setCreating(true);
              }}
            >
              <Icon name="plus" size={17} />
              Cargar documento
            </button>
          )}
        </div>
      </div>

      <div className="document-library-filters">
        <label className="document-library-search">
          <Icon name="search" size={17} />
          <input
            aria-label="Buscar documentos"
            placeholder="Buscar por título, categoría o archivo…"
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label>
          Proyecto
          <select
            aria-label="Filtrar documentos por proyecto"
            value={projectId}
            onChange={e => {
              onProjectChange(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Todos los proyectos</option>
            {projects.map(p => (
              <option key={String(p.id)} value={String(p.id)}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Estado
          <select
            aria-label="Filtrar documentos por estado"
            value={status}
            onChange={e => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">Todos los estados</option>
            {Object.entries(statuses).map(([value, caption]) => (
              <option key={value} value={value}>
                {caption}
              </option>
            ))}
          </select>
        </label>
        <label>
          Ordenar
          <select
            aria-label="Ordenar documentos"
            value={sort}
            onChange={e => {
              setSort(e.target.value);
              setPage(1);
            }}
          >
            <option value="newest">Más recientes</option>
            <option value="name">Nombre: A a Z</option>
          </select>
        </label>
      </div>

      <div className="document-library-access">
        <Icon name="approvals" size={17} />
        <p>
          <strong>Acceso privado.</strong> Cada documento se clasifica y se comparte con las personas y grupos autorizados.
        </p>
      </div>

      {error && !selected && !creating && (
        <p className="document-detail-error" role="alert">
          {error}
        </p>
      )}

      <div className="document-library-results">
        <span>
          {visible.length} {visible.length === 1 ? 'documento' : 'documentos'}
          {status !== 'all' ? ' · ' + statuses[status] : ''}
        </span>
        <span>10 por página</span>
      </div>

      {loading ? (
        <div className="document-library-empty" role="status">
          <Icon name="documents" size={30} />
          <h3>Cargando documentos…</h3>
        </div>
      ) : !visible.length ? (
        <div className="document-library-empty">
          <span>
            <Icon name="documents" size={32} />
          </span>
          <h3>{scoped.length ? 'No hay documentos con esos filtros' : 'Tu biblioteca está lista para comenzar'}</h3>
          <p>
            {scoped.length
              ? 'Prueba con otro título, categoría o estado.'
              : 'Aquí aparecerán los documentos compartidos contigo y los que cargues para el proyecto.'}
          </p>
          {(query || status !== 'all') && (
            <button
              type="button"
              className="button secondary small"
              onClick={() => {
                setQuery('');
                setStatus('all');
                setPage(1);
              }}
            >
              Limpiar búsqueda y estado
            </button>
          )}
        </div>
      ) : (
        <div className="document-library-grid">
          {visible.slice((currentPage - 1) * 10, currentPage * 10).map(d => {
            const latest = d.versions[0];
            const isExpired = d.expires_at && new Date(d.expires_at).getTime() < Date.now();
            return (
              <article className="document-library-card" key={d.id}>
                <div className="document-library-card-top">
                  <span className="document-library-file-icon">
                    <Icon name="documents" size={23} />
                    <small>{latest?.file_name.split('.').pop()?.slice(0, 5).toUpperCase() ?? 'DOC'}</small>
                  </span>
                  <div style={{display: 'flex', gap: '0.4rem', alignItems: 'center'}}>
                    {d.category && (
                      <span className="document-group-chip" style={{fontSize: '0.75rem'}}>
                        {categoryLabels[d.category] ?? d.category}
                      </span>
                    )}
                    <span className={'document-state document-state-' + d.status}>
                      <span />
                      {statuses[d.status]}
                    </span>
                  </div>
                </div>
                <h3>
                  <button
                    type="button"
                    onClick={() => {
                      setError('');
                      setSelected(d);
                    }}
                  >
                    {d.title}
                  </button>
                </h3>
                <p className="document-library-project">
                  <Icon name="projects" size={14} />
                  {projects.find(p => p.id === d.project_id)?.name}
                  {d.task_title ? ` · Tarea: ${d.task_title}` : ''}
                </p>
                <p className="document-library-description">{d.description || 'Sin descripción adicional.'}</p>
                <div className="document-library-file">
                  <strong title={latest?.file_name}>{latest?.file_name ?? 'Sin archivo registrado'}</strong>
                  <span>
                    Versión {latest?.version ?? 1} · {latest ? `${(latest.size_bytes / 1024).toFixed(1)} KB` : ''}
                  </span>
                </div>
                {d.expires_at && (
                  <p className="document-library-description" style={{color: isExpired ? 'var(--color-danger, #d32f2f)' : undefined}}>
                    <Icon name="calendar" size={13} />
                    {isExpired ? 'Vencido: ' : 'Vence: '}
                    {new Date(d.expires_at).toLocaleDateString('es-PE')}
                  </p>
                )}
                <div className="document-library-audience">
                  <Icon name="administration" size={14} />
                  <span>
                    {d.recipient_ids.length
                      ? `${d.recipient_ids.length} ${d.recipient_ids.length === 1 ? 'persona' : 'personas'}`
                      : 'Responsables'}
                    {d.area_id ? ' · ' + (data.areas.find(a => a.id === d.area_id)?.name ?? 'Área seleccionada') : ''}
                    {d.material_approvers ? ' · Aprobadores de materiales' : ''}
                  </span>
                </div>
                <div className="document-library-card-bottom">
                  <span>
                    <Icon name="calendar" size={13} />
                    {latest
                      ? new Date(latest.created_at).toLocaleDateString('es-PE', {day: 'numeric', month: 'short', year: 'numeric'})
                      : 'Sin fecha'}
                  </span>
                  <div>
                    <button
                      className="button secondary small document-library-download"
                      aria-label={'Descargar ' + d.title}
                      title="Descargar versión actual"
                      disabled={busy || !data.connected || !latest}
                      onClick={() => latest && download(latest.id)}
                    >
                      <Icon name="download" size={16} />
                    </button>
                    <button
                      className="button secondary small"
                      onClick={() => {
                        setError('');
                        setSelected(d);
                      }}
                    >
                      Ver documento
                      <Icon name="arrow" size={14} />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <div className="document-library-pagination">
        <span>
          Página {currentPage} de {pageCount} · {visible.length} {visible.length === 1 ? 'documento' : 'documentos'}
        </span>
        <div>
          <button className="button secondary small" disabled={currentPage <= 1} onClick={() => setPage(currentPage - 1)}>
            Anterior
          </button>
          <button className="button secondary small" disabled={currentPage >= pageCount} onClick={() => setPage(currentPage + 1)}>
            Siguiente
          </button>
        </div>
      </div>

      {creating && (
        <Dialog
          title="Cargar documento"
          wide
          onClose={() => {
            if (!busy) setCreating(false);
          }}
        >
          <DocumentUpload
            data={data}
            organizationId={organizationId}
            projects={projects.filter(p => canCreate(String(p.id)))}
            project={project}
            recipients={recipients}
            busy={busy}
            error={error}
            onProject={setProject}
            onRecipients={setRecipients}
            onSave={form => {
              void save(form);
            }}
            onClose={() => setCreating(false)}
          />
        </Dialog>
      )}

      {selected && (
        <Dialog
          title={selected.title}
          wide
          onClose={() => {
            if (!busy) setSelected(null);
          }}
        >
          <DocumentDetail
            document={selected}
            projectName={String(projects.find(p => p.id === selected.project_id)?.name ?? 'Proyecto')}
            areaName={String(data.areas.find(a => a.id === selected.area_id)?.name ?? '')}
            memberName={memberName}
            connected={data.connected}
            busy={busy}
            error={error}
            onSave={form => {
              void save(form, selected);
            }}
            onCommand={(commandName, payload) => {
              void command(commandName, payload);
            }}
            onDownload={id => {
              void download(id);
            }}
            onView={version => {
              void viewFile(version);
            }}
            onClose={() => setSelected(null)}
          />
        </Dialog>
      )}

      {preview && (
        <Dialog title={preview.name} wide onClose={() => setPreview(null)}>
          <div className="document-form">
            {preview.mime.startsWith('image/') ? (
              <img
                alt={preview.name}
                src={preview.url}
                style={{maxWidth: '100%', maxHeight: '65vh', objectFit: 'contain'}}
              />
            ) : (
              <iframe title={preview.name} src={preview.url} style={{width: '100%', height: '65vh', border: 0}} />
            )}
            <small>Si el visor de tu navegador no muestra el archivo, utiliza Descargar en el historial.</small>
          </div>
        </Dialog>
      )}
    </section>
  );
}
