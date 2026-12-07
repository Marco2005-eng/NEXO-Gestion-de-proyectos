'use client';
import {useEffect,useRef,useState,useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {createClient} from '@/lib/supabase/client';
import {Dialog} from '@/features/workspace/components/dialog';
import {type Row,type WorkspaceData} from '@/features/workspace/domain/types';
import {date} from '@/features/workspace/components/labels';
import {taskReviewAccess} from './review-access';
import {AutomaticReviewPanel} from "./automatic-review-panel";
import {TaskTeamEditor} from './task-team-editor';
import {taskCommand,evidenceUrl} from './actions';
import {EvidenceThumbnail} from './evidence-thumbnail';
type Upload={path:string;file_name:string;file_size:number;mime_type:string;localFile:File};
const allowed=['image/jpeg','image/png','image/webp','application/pdf','video/mp4','video/webm'];
export function TaskDelivery({task:initialTask,data,organizationId,focusReview=false}:{task:Row;data:WorkspaceData;organizationId:string;focusReview?:boolean}){
 const task=data.tasks.find(t=>t.id===initialTask.id)??initialTask;
 const router=useRouter();const [busy,start]=useTransition();const [uploading,setUploading]=useState(false);const [message,setMessage]=useState('');const [files,setFiles]=useState<Upload[]>([]);const [fileView,setFileView]=useState<{url:string;mime:string;name:string}|null>(null);
 const {manager,worker,reviewer,pending,canReview}=taskReviewAccess(task,data);
 const cameraRef=useRef<HTMLInputElement>(null);const attachmentRef=useRef<HTMLInputElement>(null);const uploadLock=useRef(false);
 const [uploadProgress,setUploadProgress]=useState('');
 const historyRef=useRef<HTMLDivElement>(null);const reviewRef=useRef<HTMLFormElement>(null);
 const [decision,setDecision]=useState('');
 useEffect(()=>{setDecision('');},[pending?.id]);
 const [reviewMode,setReviewMode]=useState<'remote'|'presencial'>('remote');
 const [fieldInspector,setFieldInspector]=useState(data.userName||'');
 const [fieldChecks,setFieldChecks]=useState({physical:false,criteria:false,materials:false});
 useEffect(()=>{if(focusReview&&canReview){const frame=requestAnimationFrame(()=>historyRef.current?.scrollIntoView({block:'start'}));return()=>cancelAnimationFrame(frame);}},[focusReview,canReview]);
 const editable=['pending','in_progress','blocked','needs_changes'].includes(String(task.status_code));
 const deliveries=(data.taskSubmissions??[]).filter(s=>s.task_id===task.id).sort((a,b)=>String(b.submitted_at).localeCompare(String(a.submitted_at)));
 const authorizedReviewers=(data.taskReviewers??[]).filter(r=>r.task_id===task.id);
 const hasReviewers=authorizedReviewers.length>0;
 const [requestedProgress,setRequestedProgress]=useState(String(Number(task.progress??0)));
 const name=(id:unknown)=>String(data.profiles.find(p=>p.id===id)?.display_name??'Usuario');
 function run(command:string,payload:Record<string,unknown>){start(async()=>{if(!data.connected){setMessage('Vista previa: inicia sesión para registrar entregas.');return;}try{const response=await taskCommand(command,{...payload,task_id:task.id});setMessage(response.message);if(response.ok){if(command==='task.submit')setFiles([]);router.refresh();}}catch{setMessage('No se pudo guardar. Revisa la conexión.');}});}
 async function upload(list:FileList|null){if(!list||uploadLock.current)return;if(!data.connected){setMessage('La subida requiere una sesión conectada.');return;}const chosen=Array.from(list);if(files.length+chosen.length>10){setMessage('Máximo 10 archivos por entrega.');return;}if(chosen.some(f=>!allowed.includes(f.type)||f.size===0||f.size>50*1024*1024)){setMessage('Usa imágenes JPG, PNG, WebP, PDF o videos MP4/WebM de hasta 50 MB por archivo.');return;}uploadLock.current=true;setUploading(true);setMessage('');try{const client=createClient();for(const [index,file] of chosen.entries()){setUploadProgress('Subiendo archivo '+(index+1)+' de '+chosen.length+'…');const extension=file.name.split('.').pop()?.replace(/[^a-zA-Z0-9]/g,'')||'bin';const path=data.userId+'/'+task.id+'/'+crypto.randomUUID()+'.'+extension;const result=await client.storage.from('task-evidence').upload(path,file,{contentType:file.type,upsert:false});if(result.error){setMessage('No se pudo subir '+file.name+'. Revisa que el SQL 13 esté instalado y tu conexión.');break;}setFiles(old=>[...old,{path,file_name:file.name,file_size:file.size,mime_type:file.type,localFile:file}]);}}catch{setMessage('Falló la subida. Los archivos que ya se subieron siguen en la lista.');}finally{uploadLock.current=false;setUploading(false);setUploadProgress('');}}
 const latest=deliveries[0];
 const current=pending??latest;
 const previous=deliveries.filter(entry=>entry.id!==current?.id);
 const evidence=(submission:Row)=>(data.taskEvidence??[]).filter(file=>file.submission_id===submission.id);
 function showFile(file:Row){start(async()=>{try{if(!data.connected){setMessage('Abre tu sesión para consultar la evidencia real.');return;}const result=await evidenceUrl(String(file.id));if(result.ok)setFileView({url:result.url,mime:result.mime,name:result.name});else setMessage(result.message);}catch{setMessage('No se pudo abrir el archivo. Intenta otra vez.');}});}
 function submission(entry:Row){return <article className="delivery-history" key={String(entry.id)}>
   <div className="task-delivery-heading"><strong>{entry.status==='pending'?'Entrega por revisar':entry.status==='approved'?'Entrega aprobada':'Entrega con correcciones'}</strong><span className="tag">{entry.requested_progress??100}% solicitado</span></div>
   <p className="form-help">{name(entry.submitted_by)} · {date(entry.submitted_at)}{entry.confirmed_progress!=null&&<> · {entry.confirmed_progress}% validado</>}</p>
   <p className="task-full-description">{entry.summary}</p>
   <div className="delivery-file-list">{evidence(entry).map(file=><button type="button" key={String(file.id)} className="button secondary small" disabled={busy} onClick={()=>showFile(file)}>{String(file.mime_type).startsWith('image/')?'Ver foto: ':'Abrir archivo: '}{file.file_name}</button>)}</div>
   {!evidence(entry).length&&<p className="form-help">Esta entrega no tiene archivos adjuntos.</p>}
   {entry.reviewed_by&&<div className="delivery-review-note"><strong>{name(entry.reviewed_by)} · {date(entry.reviewed_at)}</strong><p>{entry.review_comment||'Conformidad registrada.'}</p></div>}
   <details className="workflow-options"><summary>Criterios y comprobaciones de esta entrega</summary><p className="task-full-description">{entry.criteria_snapshot}</p><AutomaticReviewPanel submission={entry} evidence={evidence(entry)}/></details>
 </article>;}
 return <section className="task-delivery task-workflow" aria-label="Entrega y revisión de la tarea">
   <div className="task-delivery-heading"><h3>Entrega y revisión</h3><span className="tag">{task.status_code==='completed'?'Tarea completada':pending?'En revisión':task.status_code==='needs_changes'?'Requiere corrección':'En preparación'}</span></div>
   <ol className="workflow-steps"><li className={!pending&&editable?'is-current':'is-done'}><span>1</span>Enviar avance</li><li className={pending?'is-current':task.status_code==='completed'?'is-done':''}><span>2</span>Revisar evidencias</li><li className={task.status_code==='completed'?'is-current':''}><span>3</span>Validar avance</li></ol>
   {message&&<p className="notice" role="status">{message}</p>}
   <div className="workflow-context"><strong>Qué debe cumplir</strong><p className="task-full-description">{task.acceptance_criteria||task.description||task.title}</p><p className="form-help">Avance aprobado: {task.progress??0}%. {canReview?'Puedes revisar esta entrega.':hasReviewers?'Revisan: '+authorizedReviewers.map(r=>r.display_name).join(', '):'Falta asignar un supervisor que no ejecute esta tarea.'}</p></div>
   {pending&&<p className="notice">{canReview?'Abre las evidencias y registra una sola decisión al final.':worker?'Tu avance fue enviado. Espera la revisión de otro supervisor.':'La entrega está pendiente de un supervisor autorizado.'}</p>}
   {worker&&reviewer&&pending&&<p className="form-help">Como ejecutor de esta tarea, no puedes aprobar tu propia entrega.</p>}
   {current&&<div ref={historyRef} className="review-evidence-section"><h4>{pending?'1. Comprueba la entrega':'Última entrega'}</h4>{submission(current)}</div>}
   {worker&&editable&&<form className="delivery-submit" onSubmit={e=>{e.preventDefault();if(busy||uploading)return;const fd=new FormData(e.currentTarget);run('task.submit',{preferred_reviewer_member_id:fd.get('preferred_reviewer_member_id'),summary:fd.get('summary'),requested_progress:Number(requestedProgress),files:files.map(({localFile,...metadata})=>metadata)});}}>
     <h4>{task.status_code==='needs_changes'?'Corregir y reenviar avance':'Enviar avance'}</h4>
     <label>Avance total que reportas (%)<input name="requested_progress" type="number" inputMode="numeric" required min={Number(task.progress)} max={100} step={1} value={requestedProgress} onChange={e=>setRequestedProgress(e.target.value)}/></label>
     <p className="form-help">Incluye el avance anterior. La tarea termina cuando un supervisor aprueba el 100%.</p>
     <label>¿Qué hiciste?<textarea name="summary" rows={3} required minLength={10} maxLength={5000} placeholder="Explica el resultado y cómo cumple lo solicitado."/></label>
     <fieldset className="evidence-upload" disabled={uploading||busy} aria-busy={uploading}>
       <legend>Evidencias del avance</legend>
       <div className="evidence-upload-actions">
         <button type="button" className="button secondary" onClick={()=>cameraRef.current?.click()}>Tomar foto</button>
         <button type="button" className="button secondary" onClick={()=>attachmentRef.current?.click()}>Elegir fotos o archivos</button>
       </div>
       <input ref={cameraRef} aria-label="Tomar foto de la evidencia" type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={e=>{void upload(e.target.files);e.target.value='';}}/>
       <input ref={attachmentRef} aria-label="Elegir evidencias" type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf,video/mp4,video/webm" hidden onChange={e=>{void upload(e.target.files);e.target.value='';}}/>
       <p className="form-help">{files.length}/10 archivos adjuntos. Fotos JPG, PNG o WebP, PDF y videos MP4/WebM de hasta 50 MB. Adjunta al menos uno.</p>
       <p className="form-help">Puedes usar la cámara del celular o elegir archivos de tu galería.</p>
       <p role="status" aria-live="polite">{uploadProgress}</p>
       <ul className="evidence-selected-list">{files.map(file=><li key={file.path}><EvidenceThumbnail file={file.localFile}/><div><strong>{file.file_name}</strong><small>{(file.file_size/1024/1024).toFixed(1)} MB · Listo para enviar</small></div><button type="button" className="button secondary small" aria-label={'Quitar '+file.file_name} onClick={()=>setFiles(old=>old.filter(item=>item.path!==file.path))}>Quitar</button></li>)}</ul>
     </fieldset>
     <details className="workflow-options"><summary>Elegir supervisor (opcional)</summary><label>Supervisor preferido<select name="preferred_reviewer_member_id" disabled={busy}><option value="">Cualquier supervisor autorizado</option>{authorizedReviewers.map(r=><option key={String(r.member_id)} value={String(r.member_id)}>{r.display_name}</option>)}</select></label></details>
     {!hasReviewers&&<p className="form-error">Pide al jefe del proyecto que asigne un revisor antes de enviar.</p>}
     <button className="button primary" disabled={busy||uploading||!files.length||!hasReviewers}>{busy?'Enviando…':'Enviar a revisión'}</button>
   </form>}
   {canReview&&pending&&<form key={String(pending.id)} ref={reviewRef} className="delivery-review" onSubmit={e=>{
     e.preventDefault();if(busy)return;const fd=new FormData(e.currentTarget);const comment=String(fd.get('comment')??'').trim();const confirmed=Number(fd.get('confirmed_progress'));
     if((decision==='needs_changes'||confirmed<Number(pending.requested_progress))&&comment.length<10){setMessage('Explica la corrección o el menor avance en al menos 10 caracteres.');return;}
     if(decision==='approved'&&fd.get('evidence_checked')!=='on'){setMessage('Confirma que comprobaste las evidencias antes de aprobar.');return;}
     if(reviewMode==='presencial'&&decision==='approved'&&(!fieldChecks.physical||!fieldChecks.criteria||!fieldChecks.materials)){setMessage('Completa las tres comprobaciones presenciales o solicita correcciones.');return;}
     run('task.review',{submission_id:pending.id,decision,confirmed_progress:confirmed,evidence_checked:fd.get('evidence_checked')==='on'?'on':'',comment:reviewMode==='presencial'?'[Revisión presencial] '+fieldInspector+'. '+comment:comment});
   }}>
     <h4>2. Registra tu decisión</h4>
     <label>Decisión<select required value={decision} onChange={e=>setDecision(e.target.value)} disabled={busy}><option value="">Elige una decisión</option><option value="approved">Aprobar avance</option><option value="needs_changes">Pedir corrección</option></select></label>
     {decision==='approved'&&<label>Avance total que apruebas (%)<input name="confirmed_progress" type="number" inputMode="numeric" required min={Number(task.progress)} max={Number(pending.requested_progress??100)} step={1} defaultValue={Number(pending.requested_progress??100)}/><small>No puede superar el {pending.requested_progress}% reportado. Si apruebas menos, explica el motivo.</small></label>}
     <label>{decision==='needs_changes'?'¿Qué debe corregir?':'Comentario (opcional si apruebas todo)'}<textarea name="comment" rows={3} maxLength={4500} required={decision==='needs_changes'} minLength={decision==='needs_changes'?10:undefined} placeholder={decision==='needs_changes'?'Indica qué falta y cómo corregirlo.':'Registra una observación si es necesario.'}/></label>
     <details className="workflow-options"><summary>Tipo de revisión</summary><label>Cómo comprobaste el trabajo<select value={reviewMode} onChange={e=>setReviewMode(e.target.value as 'remote'|'presencial')}><option value="remote">Con fotos y archivos</option><option value="presencial">En el lugar de trabajo</option></select></label>{reviewMode==='presencial'&&<fieldset className="workflow-checks"><legend>Comprobación presencial</legend><label>Evaluador<input value={fieldInspector} onChange={e=>setFieldInspector(e.target.value)} required/></label>{([['physical','Comprobé el trabajo realizado.'],['criteria','Comprobé los criterios de aceptación.'],['materials','Comprobé los materiales reportados.']] as const).map(([key,text])=><label className="delivery-checkbox" key={key}><input type="checkbox" checked={fieldChecks[key]} onChange={e=>setFieldChecks(old=>({...old,[key]:e.target.checked}))}/>{text}</label>)}</fieldset>}</details>
     <label className="delivery-checkbox"><input type="checkbox" name="evidence_checked" required={decision==='approved'}/>{decision==='approved'?'Comprobé las evidencias y respaldan el avance que apruebo.':'Comprobé la entrega para indicar qué debe corregirse.'}</label>
     <button className="button primary" disabled={busy||!decision}>{busy?'Guardando…':decision==='needs_changes'?'Enviar correcciones':'Guardar aprobación'}</button>
   </form>}
   {!current&&!worker&&<p className="form-help">El responsable debe enviar un avance con evidencias para iniciar la revisión.</p>}
   {previous.length>0&&<details className="workflow-options"><summary>Entregas anteriores ({previous.length})</summary>{previous.map(submission)}</details>}
   {manager&&editable&&<details className="delivery-settings"><summary>Configurar tarea y equipo</summary><form onSubmit={e=>{e.preventDefault();const fd=new FormData(e.currentTarget);run('task.configure',{acceptance_criteria:fd.get('acceptance_criteria'),reviewer_member_id:data.assignees.find(a=>a.task_id===task.id&&a.assignment_type==='reviewer')?.member_id??'',evidence_required:true});}}><label>Qué debe cumplir la entrega<textarea name="acceptance_criteria" rows={3} maxLength={5000} defaultValue={String(task.acceptance_criteria??'')}/></label><button className="button secondary" disabled={busy}>Guardar criterios</button></form><TaskTeamEditor key={String(task.id)+data.assignees.filter(a=>a.task_id===task.id).map(a=>a.member_id+':'+a.assignment_type).join(',')} task={task} data={data}/></details>}
   {fileView&&<Dialog title={fileView.name} className="evidence-dialog" wide onClose={()=>setFileView(null)}><div className="evidence-preview">{fileView.mime.startsWith('image/')?<img src={fileView.url} alt={fileView.name}/>:fileView.mime.startsWith('video/')?<video src={fileView.url} controls preload="metadata"/>:<iframe src={fileView.url} title={fileView.name}/>}<a className="button secondary" href={fileView.url} target="_blank" rel="noreferrer">Abrir en otra pestaña</a></div></Dialog>}
 </section>;
}
