'use client';
import {useEffect,useRef,useState,useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {createClient} from '@/lib/supabase/client';
import {Dialog} from '@/features/workspace/components/dialog';
import {hasGrant,type Row,type WorkspaceData} from '@/features/workspace/domain/types';
import {date} from '@/features/workspace/components/labels';
import {taskReviewAccess} from './review-access';
import {AutomaticReviewPanel} from "./automatic-review-panel";
import {TaskTeamEditor} from './task-team-editor';
import {taskCommand,evidenceUrl} from './actions';
type Upload={path:string;file_name:string;file_size:number;mime_type:string};
const allowed=['image/jpeg','image/png','image/webp','application/pdf','video/mp4','video/webm'];
export function TaskDelivery({task:initialTask,data,organizationId,focusReview=false}:{task:Row;data:WorkspaceData;organizationId:string;focusReview?:boolean}){
 const task=data.tasks.find(t=>t.id===initialTask.id)??initialTask;
 const router=useRouter();const [busy,start]=useTransition();const [uploading,setUploading]=useState(false);const [message,setMessage]=useState('');const [files,setFiles]=useState<Upload[]>([]);const [fileView,setFileView]=useState<{url:string;mime:string;name:string}|null>(null);
 const {manager,worker,reviewer,pending,canReview}=taskReviewAccess(task,data);
 const historyRef=useRef<HTMLDivElement>(null);const automaticRef=useRef<HTMLDivElement>(null);const reviewRef=useRef<HTMLFormElement>(null);
 const [decision,setDecision]=useState('approved');
 const [reviewMode,setReviewMode]=useState<'remote'|'presencial'>('remote');
 const [fieldInspector,setFieldInspector]=useState(data.userName||'');
 const [fieldChecks,setFieldChecks]=useState({physical:true,criteria:true,materials:true});
 const [fieldAssessment,setFieldAssessment]=useState<'favorable'|'observaciones'|'rechazado'>('favorable');
 useEffect(()=>{if(focusReview&&canReview){const frame=requestAnimationFrame(()=>historyRef.current?.scrollIntoView({block:'start'}));return()=>cancelAnimationFrame(frame);}},[focusReview,canReview]);
 const editable=['pending','in_progress','blocked','needs_changes'].includes(String(task.status_code));
 const deliveries=(data.taskSubmissions??[]).filter(s=>s.task_id===task.id).sort((a,b)=>String(b.submitted_at).localeCompare(String(a.submitted_at)));
 const authorizedReviewers=(data.taskReviewers??[]).filter(r=>r.task_id===task.id);
 const hasReviewers=authorizedReviewers.length>0;
 const [requestedProgress,setRequestedProgress]=useState(String(Math.min(Number(task.progress),99)));
 const name=(id:unknown)=>String(data.profiles.find(p=>p.id===id)?.display_name??'Usuario');
 function run(command:string,payload:Record<string,unknown>){start(async()=>{if(!data.connected){setMessage('Vista previa: inicia sesión para registrar entregas.');return;}try{const response=await taskCommand(command,{...payload,task_id:task.id});setMessage(response.message);if(response.ok){if(command==='task.submit')setFiles([]);router.refresh();}}catch{setMessage('No se pudo guardar. Revisa la conexión.');}});}
 async function upload(list:FileList|null){if(!list)return;if(!data.connected){setMessage('La subida requiere una sesión conectada.');return;}const chosen=Array.from(list);if(files.length+chosen.length>10){setMessage('Máximo 10 archivos por entrega.');return;}if(chosen.some(f=>!allowed.includes(f.type)||f.size===0||f.size>50*1024*1024)){setMessage('Usa imágenes JPG, PNG, WebP, PDF o videos MP4/WebM de hasta 50 MB por archivo.');return;}setUploading(true);setMessage('');try{const client=createClient();for(const file of chosen){const extension=file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g,'')||'bin';const path=data.userId+'/'+task.id+'/'+crypto.randomUUID()+'.'+extension;const result=await client.storage.from('task-evidence').upload(path,file,{contentType:file.type,upsert:false});if(result.error){setMessage('No se pudo subir '+file.name+'. Revisa que el SQL 13 esté instalado y tu conexión.');break;}setFiles(old=>[...old,{path,file_name:file.name,file_size:file.size,mime_type:file.type}]);}}catch{setMessage('Falló la subida. Los archivos que ya se subieron siguen en la lista.');}finally{setUploading(false);}}
 return <section className="task-delivery"><div className="task-delivery-heading"><h3>Entrega y supervisión</h3><span className="tag">{task.status_code==='completed'?(deliveries.some(s=>s.status==='approved')?'Con revisión registrada':'Sin revisión registrada'):task.status_code==='in_review'?'Esperando revisión':'Trabajo en curso'}</span></div>{message&&<p className="notice" role="status">{message}</p>}
 {pending&&<div ref={automaticRef} className="pending-automatic-review"><AutomaticReviewPanel submission={pending} onManualReview={canReview?()=>reviewRef.current?.scrollIntoView({block:"start",behavior:"smooth"}):undefined} evidence={(data.taskEvidence??[]).filter(f=>f.submission_id===pending.id)}/></div>}
 {canReview&&<div className="review-pending-banner"><strong>Entrega pendiente: {pending?.requested_progress??100} % solicitado</strong><p>Abre las fotos o archivos adjuntos, comprueba el trabajo y registra tu decisión.</p><div className="action-row"><button className="button secondary" type="button" onClick={()=>automaticRef.current?.scrollIntoView({block:"start",behavior:"smooth"})}>Ver revisión automática</button><button className="button secondary" type="button" onClick={()=>historyRef.current?.scrollIntoView({block:'start',behavior:'smooth'})}>Ver fotos y archivos</button><button className="button primary" type="button" onClick={()=>reviewRef.current?.scrollIntoView({block:'start',behavior:'smooth'})}>Revisar manualmente</button></div></div>}
 {reviewer&&!pending&&editable&&<p className="notice">Aún no hay una entrega pendiente para aprobar. El colaborador debe enviar su porcentaje y las fotos con «Enviar a revisión»; subir un archivo por sí solo no envía el avance.</p>}
 {pending&&reviewer&&worker&&<p className="notice">También eres ejecutor de esta tarea. Otro jefe o revisor debe comprobar tus evidencias; no puedes aprobar tu propio trabajo.</p>}
 {pending&&!reviewer&&!worker&&<p className="notice">Puedes consultar esta entrega, pero tu rol no permite aprobarla. La revisión corresponde a los supervisores indicados abajo.</p>}
 <div className="delivery-criteria"><h4>Criterios de aceptación</h4><p className="task-full-description">{task.acceptance_criteria||task.description||task.title}</p><small>Se requiere al menos una evidencia.</small><h4>¿Quién puede revisar?</h4><p className="form-help">El sistema habilita a los supervisores según sus permisos. Una persona revisa la descripción y las evidencias antes de aprobar el avance.</p>{hasReviewers?<ul className="reviewer-list">{authorizedReviewers.map(r=><li key={String(r.user_id)}><strong>{r.display_name}</strong> · {r.source==='assigned'?'Revisor adicional':'Supervisor habilitado por su rol'}</li>)}</ul>:<p className="form-help">No hay un supervisor disponible. Verifica los permisos del jefe para este proyecto o añade un revisor que no ejecute la tarea. Si el flujo aún no está activado, ejecuta el SQL 14.</p>}{!task.acceptance_criteria&&<p className="form-help">Se usará la descripción de la tarea como referencia para revisar el avance. El jefe puede añadir criterios más específicos.</p>}</div>
 {manager&&editable&&<details className="delivery-settings"><summary>Configurar criterios de aceptación</summary><form onSubmit={e=>{e.preventDefault();const fd=new FormData(e.currentTarget);run('task.configure',{acceptance_criteria:fd.get('acceptance_criteria'),reviewer_member_id:data.assignees.find(a=>a.task_id===task.id&&a.assignment_type==='reviewer')?.member_id??'',evidence_required:true});}}><label>Criterios de aceptación<textarea name="acceptance_criteria" rows={3} maxLength={5000} defaultValue={String(task.acceptance_criteria??'')} placeholder="Ej.: 20 puntos instalados y pruebas de conectividad satisfactorias."/></label><button className="button secondary" disabled={busy}>Guardar configuración</button></form></details>}
 {manager&&editable&&<details className="delivery-settings"><summary>Organizar responsables y colaboradores</summary><TaskTeamEditor key={String(task.id)+data.assignees.filter(a=>a.task_id===task.id).map(a=>a.member_id+':'+a.assignment_type).join(',')} task={task} data={data}/></details>}
 {worker&&editable&&<><form className="delivery-submit" onSubmit={e=>{e.preventDefault();run('task.submit',{preferred_reviewer_member_id:new FormData(e.currentTarget).get('preferred_reviewer_member_id'),summary:new FormData(e.currentTarget).get('summary'),requested_progress:Number(requestedProgress),files});}}><h4>Enviar avance con evidencia</h4><label>Avance que solicitas validar (%)<input name="requested_progress" type="number" required min={Number(task.progress)} max={100} step={1} value={requestedProgress} onChange={e=>setRequestedProgress(e.target.value)}/></label><p className="form-help">El supervisor comprobará la foto o archivo antes de confirmar este porcentaje. Solo una aprobación al 100 % completa la tarea.</p><label>¿Qué realizaste y cómo cumple los criterios?<textarea name="summary" rows={4} required minLength={10} maxLength={5000} placeholder="Describe el resultado y las comprobaciones realizadas."/></label><label>Solicitar revisión a <span className="request-optional">Opcional</span><select name="preferred_reviewer_member_id" disabled={busy}><option value="">Cualquier supervisor autorizado</option>{authorizedReviewers.map(r=><option key={String(r.member_id)} value={String(r.member_id)}>{r.display_name}</option>)}</select><small className="form-help">Puedes indicar un supervisor preferido. Los demás supervisores autorizados también podrán revisar.</small></label><label>Evidencias<input type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/webm" disabled={uploading||busy} onChange={e=>{void upload(e.target.files);e.target.value='';}}/></label><p className="form-help">Máximo 10 archivos; hasta 50 MB cada uno. Adjunta fotos, videos cortos o PDF con los resultados de las pruebas.</p>{uploading&&<p role="status">Subiendo evidencias…</p>}<ul className="delivery-file-list">{files.map(f=><li key={f.path}>{f.file_name} <small>({f.file_size<1024*1024?Math.max(1,Math.round(f.file_size/1024))+' KB':(f.file_size/1024/1024).toFixed(1)+' MB'})</small> <button type="button" className="button secondary small" disabled={busy||uploading} onClick={()=>setFiles(old=>old.filter(item=>item.path!==f.path))}>Quitar</button></li>)}</ul><button className="button primary" disabled={busy||uploading||!files.length||!hasReviewers}>Enviar a revisión</button></form></>}

 {pending&&worker&&<p className="notice">Tu entrega está en revisión. El jefe o revisor decidirá si cumple los criterios.</p>}
 <div ref={historyRef} className="review-evidence-section"><h4>Historial de entregas ({deliveries.length})</h4>{deliveries.map((s,i)=><article className="delivery-history" key={String(s.id)}><div className="task-delivery-heading"><strong>Entrega {deliveries.length-i}</strong><span className={'status status-'+s.status}>{s.status==='pending'?'Pendiente de revisión':s.status==='approved'?'Avance validado':'Por corregir'}</span></div><p className="delivery-percent">Avance solicitado: <strong>{s.requested_progress??100} %</strong>{s.confirmed_progress!=null&&<> · Validado: <strong>{s.confirmed_progress} %</strong></>}</p>{s.preferred_reviewer_member_id&&<p className="form-help">Revisión solicitada a: {String(data.profiles.find(p=>p.id===data.members.find(m=>m.id===s.preferred_reviewer_member_id)?.user_id)?.display_name??'Supervisor')}</p>}<small className="muted">{name(s.submitted_by)} · {date(s.submitted_at)}</small><p className="task-full-description">{s.summary}</p>{s.status!=="pending"&&<details className="automatic-review-history"><summary>Consultar comprobaciones automáticas</summary><AutomaticReviewPanel submission={s} evidence={(data.taskEvidence??[]).filter(f=>f.submission_id===s.id)}/></details>}<details><summary>Criterios al entregar</summary><p className="task-full-description">{s.criteria_snapshot}</p></details><div className="delivery-file-list">{(data.taskEvidence??[]).filter(f=>f.submission_id===s.id).map(f=><button key={String(f.id)} className="button secondary small" disabled={busy} onClick={()=>start(async()=>{try{if(!data.connected){setMessage('Esta evidencia es ilustrativa. En tu sesión conectada puedes abrir la foto real de la entrega.');return;}const result=await evidenceUrl(String(f.id));if(result.ok)setFileView({url:result.url,mime:result.mime,name:result.name});else setMessage(result.message);}catch{setMessage('No se pudo abrir la evidencia.');}})}>{f.mime_type?.toString().startsWith('image/')?'Ver foto: ':f.mime_type?.toString().startsWith('video/')?'Ver video: ':'Ver archivo: '}{f.file_name}</button>)}</div>{s.reviewed_by&&<div className="delivery-review-note"><strong>Revisado por {name(s.reviewed_by)} · {date(s.reviewed_at)}</strong><p className="task-full-description">{s.review_comment||'Conformidad registrada.'}</p></div>}</article>)}{!deliveries.length&&<p className="muted">Todavía no hay entregas registradas.</p>}</div>
 {pending&&canReview&&<form ref={reviewRef} className="delivery-review" onSubmit={e=>{
    e.preventDefault();
    const fd=new FormData(e.currentTarget);
    const rawComment=String(fd.get('comment')||'').trim();
    let finalComment=rawComment;
    if(reviewMode==='presencial'){
      const checksText=[
        fieldChecks.physical?'✓ Instalación física verificada en sitio':'! Trabajo no comprobado en sitio',
        fieldChecks.criteria?'✓ Criterios técnicos corroborados en persona':'! Criterios con observaciones en campo',
        fieldChecks.materials?'✓ Insumos instalados comprobados':'! Insumos pendientes de conciliar'
      ].join(' | ');
      const prefix=`[INSPECCIÓN PRESENCIAL EN SITIO]\nEvaluador en campo: ${fieldInspector||'Supervisor autorizado'}\nDictamen de campo: ${fieldAssessment==='favorable'?'CONFORME EN SITIO':fieldAssessment==='observaciones'?'CONFORME CON OBSERVACIONES MENORES':'NO CONFORME'}\nVerificación física: ${checksText}\n`;
      finalComment=prefix+(rawComment?`Notas adicionales: ${rawComment}`:'Conformidad presencial en obra.');
    }
    run('task.review',{
      ...Object.fromEntries(fd),
      decision,
      comment:finalComment,
      evidence_checked:fd.get('evidence_checked')==='on'||reviewMode==='presencial'?'on':'',
      submission_id:pending.id
    });
  }}>
    <div className="task-delivery-heading">
      <h4>Revisión y dictamen del supervisor</h4>
      <div className="view-switch" role="tablist" aria-label="Modo de evaluación">
        <button type="button" className={reviewMode==='remote'?'selected':''} onClick={()=>setReviewMode('remote')}>
          Revisión digital
        </button>
        <button type="button" className={reviewMode==='presencial'?'selected':''} onClick={()=>setReviewMode('presencial')}>
          Evaluación presencial en sitio
        </button>
      </div>
    </div>
    
    {reviewMode==='presencial' ? (
      <div className="field-inspection-box" style={{background:'var(--subtle)',border:'1px solid var(--line)',borderRadius:'10px',padding:'16px',display:'grid',gap:'12px'}}>
        <div style={{display:'flex',justifyContent:'space-between',alignItems:'center',gap:'10px',flexWrap:'wrap'}}>
          <strong>Constatación física in-situ del avance</strong>
          <span className="tag">Modo auditoría de campo</span>
        </div>
        <p className="form-help">Como evaluador presencial, valida los trabajos ejecutados directamente en el frente de obra o instalación.</p>
        
        <label>
          Nombre / Cargo del Evaluador Presencial:
          <input type="text" value={fieldInspector} onChange={e=>setFieldInspector(e.target.value)} placeholder="Ej. Ing. Carlos Ramos - Supervisor de Calidad"/>
        </label>

        <fieldset style={{border:'1px solid var(--line)',borderRadius:'8px',padding:'12px',background:'var(--surface)',display:'grid',gap:'8px'}}>
          <legend style={{fontSize:'11px',fontWeight:600,color:'var(--muted)',padding:'0 6px'}}>Controles físicos obligatorios en campo</legend>
          <label className="delivery-checkbox">
            <input type="checkbox" checked={fieldChecks.physical} onChange={e=>setFieldChecks(c=>({...c,physical:e.target.checked}))}/>
            Verificación física de la ejecución realizada directamente en sitio.
          </label>
          <label className="delivery-checkbox">
            <input type="checkbox" checked={fieldChecks.criteria} onChange={e=>setFieldChecks(c=>({...c,criteria:e.target.checked}))}/>
            Criterios de calidad y aceptación corroborados en persona.
          </label>
          <label className="delivery-checkbox">
            <input type="checkbox" checked={fieldChecks.materials} onChange={e=>setFieldChecks(c=>({...c,materials:e.target.checked}))}/>
            Materiales e insumos instalados coinciden con lo reportado.
          </label>
        </fieldset>

        <div style={{display:'grid',gap:'6px'}}>
          <span style={{fontSize:'11px',fontWeight:600,color:'var(--muted)'}}>Dictamen de campo:</span>
          <div className="review-decision-options">
            <button type="button" className={fieldAssessment==='favorable'?'button primary small':'button secondary small'} onClick={()=>{setFieldAssessment('favorable');setDecision('approved');}}>
              ✓ Conforme en sitio
            </button>
            <button type="button" className={fieldAssessment==='observaciones'?'button primary small':'button secondary small'} onClick={()=>{setFieldAssessment('observaciones');setDecision('approved');}}>
              ! Con observaciones menores
            </button>
            <button type="button" className={fieldAssessment==='rechazado'?'button danger small':'button secondary small'} onClick={()=>{setFieldAssessment('rechazado');setDecision('needs_changes');}}>
              ✗ No conforme (Corregir)
            </button>
          </div>
        </div>
      </div>
    ) : (
      <p>Comprueba la explicación y las evidencias digitales antes de decidir. Puedes aprobar o pedir correcciones independientemente de las comprobaciones automáticas.</p>
    )}

    <div className="review-decision-options" role="group" aria-label="Decisión de revisión">
      <button type="button" aria-pressed={decision==='approved'} className={decision==='approved'?'button primary':'button secondary'} onClick={()=>setDecision('approved')}>
        Aprobar avance validado
      </button>
      <button type="button" aria-pressed={decision==='needs_changes'} className={decision==='needs_changes'?'button primary':'button secondary'} onClick={()=>setDecision('needs_changes')}>
        Solicitar correcciones
      </button>
    </div>

    <label>Porcentaje comprobado (%):
      <input name="confirmed_progress" type="number" required={decision==='approved'} disabled={decision==='needs_changes'} min={Number(task.progress)} max={Number(pending.requested_progress??100)} step={1} defaultValue={Number(pending.requested_progress??100)}/>
    </label>

    <label className="delivery-checkbox">
      <input type="checkbox" name="evidence_checked" defaultChecked={reviewMode==='presencial'} required={reviewMode==='remote'}/>
      {reviewMode==='presencial' ? 'Doy fe de haber constatado físicamente los trabajos en el lugar de la tarea.' : 'He revisado las fotos o archivos adjuntos y sustentan mi decisión.'}
    </label>

    <label>Observaciones de la evaluación:
      <textarea name="comment" required={decision==='needs_changes'} minLength={decision==='needs_changes'?5:undefined} rows={3} maxLength={4500} placeholder={reviewMode==='presencial'?'Indica notas del recorrido de obra, condiciones encontradas o plazo de subsanación.':'Indica qué debe corregirse o registra tu conformidad.'}/>
    </label>

    <button className="button primary" disabled={busy}>
      {busy?'Registrando…':decision==='approved'?'Confirmar aprobación del avance':'Devolver para corregir'}
    </button>
  </form>}
 {fileView&&<Dialog title={fileView.name} wide onClose={()=>setFileView(null)}><div className="evidence-preview">{fileView.mime.startsWith('image/')?<img src={fileView.url} alt={fileView.name}/>:fileView.mime.startsWith('video/')?<video src={fileView.url} controls preload="metadata"/>:<iframe src={fileView.url} title={fileView.name}/>}<a className="button secondary" href={fileView.url} target="_blank" rel="noreferrer">Abrir archivo en otra pestaña</a><p className="form-help">El enlace de acceso vence en 10 minutos.</p></div></Dialog>}
 </section>;
}
