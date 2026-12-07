'use client';
import { useEffect, useState, useTransition } from 'react';
import { Dialog } from '@/features/workspace/components/dialog';
import { hasGrant, type WorkspaceData } from '@/features/workspace/domain/types';
import { Icon } from '@/components/shared/icon';
import { loadProjectMail, processPendingProjectMail, sendProjectMail } from './actions';
import { mailKindLabel, type MailContext } from './domain';
import './project-mail.css';

const mailDate = (value: string) => new Date(value).toLocaleString('es-PE', {
  timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short',
});

export function ProjectMailPanel({ data, organizationId, projectId }: { data: WorkspaceData; organizationId: string; projectId: string }) {
  const projects = data.projects.filter(project => project.organization_id === organizationId
    && !['completed','cancelled'].includes(String(project.status_code))
    && hasGrant(data.grants, 'project.manage', organizationId, String(project.id), project.area_id as string | null)
    && (projectId === 'all' || project.id === projectId));
  const [selected, setSelected] = useState(String(projects[0]?.id ?? ''));
  if (!projects.length) return null;
  const effectiveId = projects.some(p => p.id === selected) ? selected : String(projects[0].id);
  return <section className="panel project-mail-panel" aria-label="Avisos por correo">
    <div className="project-mail-heading"><div><h2><Icon name="bell"/>Avisos por correo</h2><p className="muted">Comunica urgencias y convoca reuniones con un mensaje escrito por ti.</p></div>
      <label>Proyecto<select aria-label="Proyecto de los avisos" value={effectiveId} onChange={event => setSelected(event.target.value)}>{projects.map(project => <option key={String(project.id)} value={String(project.id)}>{project.name}</option>)}</select></label>
    </div>
    <ProjectMailbox key={effectiveId} projectId={effectiveId} projectName={String(projects.find(p => p.id === effectiveId)?.name ?? '')} connected={data.connected}/>
  </section>;
}

function ProjectMailbox({ projectId, projectName, connected }: { projectId: string; projectName: string; connected: boolean }) {
  const [context, setContext] = useState<MailContext>({ recipients: [], messages: [] });
  const [ready, setReady] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; message: string } | null>(null);
  const [composing, setComposing] = useState(false);
  const [busy, start] = useTransition();
  useEffect(() => {
    let active = true;
    if (!connected) { setLoaded(true); return; }
    void loadProjectMail(projectId).then(result => {
      if (!active) return;
      setContext(result); setReady(result.ok && result.ready);
      if (!result.ok) setNotice({ ok: false, message: result.message });
      setLoaded(true);
    }).catch(() => {
      if (active) { setNotice({ ok: false, message: 'No se pudo consultar el correo del proyecto. Intenta actualizar el historial.' }); setLoaded(true); }
    });
    return () => { active = false; };
  }, [projectId, connected]);
  async function refresh() {
    const result = await loadProjectMail(projectId);
    setContext(result); setReady(result.ok && result.ready); setLoaded(true);
    if (!result.ok) setNotice({ ok: false, message: result.message });
  }
  function perform(process: boolean) {
    start(async () => {
      try {
        if (process) setNotice(await processPendingProjectMail(projectId));
        await refresh();
      } catch { setNotice({ ok: false, message: 'No se pudo completar la operación. Actualiza el historial.' }); }
    });
  }
  return <>
    <p className="project-mail-explanation"><Icon name="tasks" size={18}/><span>Las tareas retrasadas generan una alerta diaria a sus responsables desde las 8:00 a. m., hora de Lima, cuando el envío automático está activado.</span></p>
    {!connected ? <p className="form-help">Ingresa a tu espacio conectado para enviar avisos y consultar su historial.</p>
      : !loaded ? <p role="status">Consultando avisos…</p>
      : !ready && <p className="notice">Los avisos aún no están disponibles en este entorno. Contacta al administrador para habilitar el correo.</p>}
    {notice && <p className="notice" role={notice.ok ? 'status' : 'alert'}>{notice.message}</p>}
    <div className="project-mail-actions">
      <button type="button" className="button primary" disabled={!ready || busy || !context.recipients.length} onClick={() => setComposing(true)}><Icon name="plus" size={17}/>Redactar aviso</button>
      {connected && <><button type="button" className="button secondary" disabled={busy} onClick={() => perform(false)}>Actualizar historial</button>
        <button type="button" className="button secondary" disabled={!ready || busy} onClick={() => perform(true)}>{busy ? 'Procesando…' : 'Procesar pendientes'}</button></>}
    </div>
    {ready && !context.recipients.length && <p className="form-help">Agrega integrantes activos al proyecto para poder enviarles avisos.</p>}
    {context.messages.length > 0 && <details className="project-mail-history"><summary>Historial de correos del proyecto</summary>
      <p className="form-help">“Aceptado” indica que el proveedor recibió el correo. La llegada al buzón depende del destinatario y su filtro de spam.</p>
      <div className="table-wrap"><table><thead><tr><th>Aviso</th><th>Fecha (Lima)</th><th>Envíos</th></tr></thead><tbody>{context.messages.map(message => <tr key={message.id}>
        <td><details><summary><strong>{message.subject}</strong></summary><p className="project-mail-body">{message.body}</p>{message.meeting_at && <p>Reunión: {mailDate(message.meeting_at)} (Lima)</p>}</details><small className="table-subtitle">{mailKindLabel(message.kind)} · {message.sender_name}</small></td>
        <td>{mailDate(message.created_at)}</td><td><span>{message.sent} de {message.total} aceptados</span><small className="table-subtitle">{message.pending} pendientes · {message.failed} fallidos · {message.cancelled} cancelados</small></td>
      </tr>)}</tbody></table></div></details>}
    {composing && <MailComposer projectId={projectId} projectName={projectName} recipients={context.recipients} onClose={() => setComposing(false)} onSaved={async message => { setNotice({ ok: true, message }); setComposing(false); await refresh(); }}/>}
  </>;
}

function MailComposer({ projectId, projectName, recipients, onClose, onSaved }: {
  projectId: string; projectName: string; recipients: MailContext['recipients']; onClose: () => void; onSaved: (message: string) => Promise<void>;
}) {
  const [id] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState('urgent');
  const [selected, setSelected] = useState<string[]>([]);
  const [notice, setNotice] = useState('');
  const [busy, start] = useTransition();
  const [uncertain, setUncertain] = useState(false);
  const [snapshot, setSnapshot] = useState<FormData | null>(null);
  return <Dialog title="Nuevo aviso por correo" onClose={() => { if (!busy) onClose(); }} wide>
    <form className="project-mail-compose" onSubmit={event => {
      event.preventDefault();
      const form = snapshot ?? new FormData(event.currentTarget);
      start(async () => {
        setNotice('');
        try {
          const result = await sendProjectMail(form);
          if (result.queued) { await onSaved(result.message); return; }
          setNotice(result.message);
        } catch {
          setSnapshot(form); setUncertain(true);
          setNotice('No se confirmó la respuesta. Reintenta el mismo envío para consultar y continuar sin duplicarlo.');
        }
      });
    }}>
      <p className="muted">Proyecto: <strong>{projectName}</strong></p>
      <input type="hidden" name="id" value={id}/><input type="hidden" name="project_id" value={projectId}/>
      <fieldset disabled={busy || uncertain} className="project-mail-fields"><legend className="sr-only">Contenido y destinatarios del aviso</legend>
        <div className="form-grid"><label>Tipo de aviso<select name="kind" value={kind} onChange={event => setKind(event.target.value)}><option value="urgent">Aviso urgente</option><option value="meeting">Reunión</option></select></label>
          {kind === 'meeting' && <label>Fecha y hora de la reunión (Lima)<input name="meeting_at" type="datetime-local" required/><small className="form-help">Indica una fecha futura. El aviso se envía ahora.</small></label>}
          <label className="full">Asunto<input name="subject" required maxLength={150} placeholder={kind === 'meeting' ? 'Reunión de coordinación del proyecto' : 'Atención requerida en el proyecto'}/></label>
          <label className="full">Mensaje<textarea name="body" required rows={5} maxLength={4000} placeholder="Escribe lo que el equipo necesita saber. Para reuniones, incluye el lugar o enlace y los temas a tratar."/></label></div>
        <div className="project-mail-recipient-heading"><strong>Destinatarios ({selected.length}/100)</strong><button className="button secondary small" type="button" onClick={() => setSelected(selected.length === recipients.length ? [] : recipients.slice(0,100).map(recipient => recipient.id))}>{selected.length === recipients.length ? 'Quitar selección' : 'Seleccionar equipo'}</button></div>
        <div className="project-mail-recipients">{recipients.map(recipient => <label key={recipient.id}><input type="checkbox" name="member_id" value={recipient.id} checked={selected.includes(recipient.id)} disabled={!selected.includes(recipient.id) && selected.length >= 100} onChange={event => setSelected(current => event.target.checked ? [...current,recipient.id] : current.filter(member => member !== recipient.id))}/><span><strong>{recipient.name}</strong><small>{recipient.email}</small></span></label>)}</div>
      </fieldset>
      {notice && <p className="notice" role="alert">{notice}</p>}
      <div className="project-mail-actions"><button className="button primary" disabled={busy || !selected.length}>{busy ? 'Enviando…' : uncertain ? 'Reintentar mismo envío' : `Enviar a ${selected.length} ${selected.length === 1 ? 'persona' : 'personas'}`}</button><button className="button secondary" type="button" disabled={busy} onClick={onClose}>Cerrar</button></div>
      <p className="form-help">Cada persona recibe un correo individual. Si quedan pendientes, el sistema continuará el envío automáticamente.</p>
    </form>
  </Dialog>;
}
