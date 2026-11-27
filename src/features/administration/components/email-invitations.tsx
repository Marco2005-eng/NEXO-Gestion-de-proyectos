'use client';
import { useCallback, useEffect, useState, useTransition } from 'react';
import { hasGrant, type WorkspaceData } from '@/features/workspace/domain/types';
import { Icon } from '@/components/shared/icon';
import { listInvitations, resendInvitation, revokeInvitation, sendInvitation } from '@/features/invitations/actions';
import { invitationStatus, type InvitationRecord } from '@/features/invitations/domain';

export function EmailInvitations({ data, organizationId }: { data: WorkspaceData; organizationId: string }) {
  const projects = data.projects.filter(project => project.organization_id === organizationId && hasGrant(data.grants,'project.manage',organizationId,String(project.id),project.area_id as string|null) && hasGrant(data.grants,'user.invite',organizationId,String(project.id),project.area_id as string|null));
  const [projectId,setProjectId] = useState(String(projects[0]?.id??''));
  const project = projects.find(project=>project.id===projectId);
  const canAssignRoles = Boolean(project && hasGrant(data.grants,'access.manage',organizationId,projectId,project.area_id as string|null));
  const roles = data.roles.filter(role=>role.organization_id===organizationId&&role.is_active&&role.code!=='admin'&&(role.code==='member'||canAssignRoles));
  const [invitations,setInvitations] = useState<InvitationRecord[]>([]);
  const [ready,setReady] = useState(false);
  const [loaded,setLoaded] = useState(false);
  const [now,setNow] = useState(Date.now());
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),10000);return()=>clearInterval(timer);},[]);
  const [notice,setNotice] = useState<{ok:boolean;message:string}|null>(null);
  const [busy,start] = useTransition();
  const refresh = useCallback(async()=>{
    try { const response=await listInvitations(organizationId);setInvitations(response.invitations);setReady(response.ready&&response.ok);if(!response.ok)setNotice({ok:false,message:response.message}); }
    catch { setNotice({ok:false,message:'No se pudieron consultar las invitaciones. Intenta actualizar la lista.'}); }
    finally {setLoaded(true);}
  },[organizationId]);
  useEffect(()=>{void refresh();},[refresh]);
  function perform(action:()=>Promise<{ok:boolean;message:string}>) { start(async()=>{setNotice(null);try{setNotice(await action());await refresh();}catch{setNotice({ok:false,message:'No se pudo completar la operación. Revisa la conexión.'});}}); }
  return <div className="email-invitations">
    <div className="invitation-heading"><div><h2>Invitaciones por correo</h2><p className="muted">Invita al proyecto sin crear contraseñas por tus colaboradores.</p></div><span className="tag">Acceso al aceptar</span></div>
    {notice&&<p className="notice" role={notice.ok?'status':'alert'}>{notice.message}</p>}
    {loaded&&!ready&&<p className="notice">El envío de invitaciones aún no está habilitado en este entorno. Contacta al administrador.</p>}
    <div className="invitation-layout">
      <section className="panel invitation-card"><h3>Nueva invitación</h3><p className="muted">Selecciona el proyecto y el rol que tendrá al aceptar.</p>
        <form onSubmit={event=>{event.preventDefault();const form=new FormData(event.currentTarget);perform(()=>sendInvitation(form));}}>
          <fieldset disabled={!loaded||!ready||busy||!projects.length} className="invitation-fields"><legend className="sr-only">Datos de la invitación</legend><div className="form-grid">
            <label className="full">Correo del colaborador *<input name="email" type="email" required maxLength={254} placeholder="colaborador@empresa.com" autoComplete="email"/></label>
            <label className="full">Nombre (opcional)<input name="display_name" maxLength={150} autoComplete="name"/></label>
            <label className="full">Proyecto *<select name="project_id" required value={projectId} onChange={event=>setProjectId(event.target.value)}><option value="">Selecciona un proyecto</option>{projects.map(project=><option key={String(project.id)} value={String(project.id)}>{project.name}</option>)}</select></label>
            <label className="full">Rol en el proyecto *<select name="role_code" required key={projectId} defaultValue={String(roles.find(role=>role.code==='member')?.code??roles[0]?.code??'')}><option value="" disabled>Selecciona un rol</option>{roles.map(role=><option key={String(role.id)} value={String(role.code)}>{role.name}</option>)}</select><small className="form-help">Solo aparecen los roles que tienes permiso para asignar.</small></label>
            <label className="full">Mensaje del equipo (opcional)<textarea name="message" rows={3} maxLength={1000} placeholder="Te invitamos a participar en nuestro proyecto…"/></label>
          </div></fieldset>
          {!projects.length&&<p className="form-help">Necesitas administrar un proyecto y tener permiso para invitar a su equipo.</p>}
          <div className="invitation-send"><button className="button primary" disabled={!ready||busy||!projectId||!roles.length}><Icon name="arrow" size={17}/>{busy?'Procesando…':'Enviar invitación'}</button><p className="form-help">El destinatario recibe un enlace personal. Sus permisos se asignan al aceptar.</p></div>
        </form>
      </section>
      <aside className="panel invitation-card"><h3>Cómo se incorpora al equipo</h3><ol className="invitation-steps"><li><strong>Envías el acceso</strong><p>El correo indica la organización, el proyecto y el rol.</p></li><li><strong>Confirma su correo</strong><p>Abre el enlace temporal. Si es nuevo, crea su contraseña.</p></li><li><strong>Acepta la invitación</strong><p>Se agrega al proyecto con los permisos autorizados, conservando sus otros accesos.</p></li></ol><p className="form-help">Un enlace reenviado reemplaza al anterior. Puedes cancelar una invitación antes de que sea aceptada.</p></aside>
    </div>
    <section className="panel invitation-card invitation-list"><div className="invitation-heading"><h3>Seguimiento de invitaciones</h3><button type="button" className="button secondary small" disabled={busy} onClick={()=>perform(async()=>{await refresh();return {ok:true,message:'Lista actualizada.'};})}>Actualizar lista</button></div>
      {!loaded?<p role="status">Consultando invitaciones…</p>:!invitations.length?<p className="form-help">Aún no hay invitaciones visibles para esta organización.</p>:<div className="table-wrap"><table><thead><tr><th>Persona</th><th>Proyecto y rol</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{invitations.map(invitation=><tr key={invitation.id}><td><strong>{invitation.display_name||invitation.email}</strong>{invitation.display_name&&<small className="table-subtitle">{invitation.email}</small>}</td><td>{data.projects.find(project=>project.id===invitation.project_id)?.name??'Proyecto'}<small className="table-subtitle">{data.roles.find(role=>role.id===invitation.role_id)?.name??'Rol'}</small></td><td><span className="tag">{invitationStatus(invitation)}</span><small className="table-subtitle">{new Date(invitation.created_at).toLocaleDateString('es-PE')}</small></td><td>{!['accepted','revoked'].includes(invitation.status)&&<div className="action-row"><button className="button secondary small" disabled={busy||!ready||invitation.send_attempts>=5||now-new Date(invitation.last_attempt_at).getTime()<60000} onClick={()=>perform(()=>resendInvitation(invitation.id))}>Reenviar</button><button className="button secondary small" disabled={busy} onClick={()=>perform(()=>revokeInvitation(invitation.id))}>Cancelar invitación</button></div>}</td></tr>)}</tbody></table></div>}
    </section>
  </div>;
}
