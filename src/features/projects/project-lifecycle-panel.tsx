"use client";
import {useEffect,useState,useTransition} from 'react';
import {useRouter} from 'next/navigation';
import type {Row} from '@/features/workspace/domain/types';
import {date} from '@/features/workspace/components/labels';
import {loadProjectLifecycle,projectLifecycleCommand} from './actions';
import {limaToday,projectTiming,type ProjectLifecycleContext,type ProjectSignoff} from './lifecycle';
import './project-lifecycle.css';
const decisionLabel=(value:string)=>({pending:'Pendiente',approved:'Confirmado',observed:'Por corregir',superseded:'Reemplazado',reopened:'Reabierto'}[value]??value);
export function ProjectLifecyclePanel({project,connected,userId}:{project:Row;connected:boolean;userId:string}) {
 const router=useRouter();const [context,setContext]=useState<ProjectLifecycleContext|null>(null);
 const [error,setError]=useState('');const [notice,setNotice]=useState('');const [loaded,setLoaded]=useState(false);
 const [busy,start]=useTransition();const [actual,setActual]=useState(limaToday());const [summary,setSummary]=useState('');
 const [deadline,setDeadline]=useState('');const [reason,setReason]=useState('');const [review,setReview]=useState('');
 const [confirmed,setConfirmed]=useState(false);
 useEffect(()=>{let active=true;setLoaded(false);setContext(null);setError('');
  if(!connected){setLoaded(true);return;}
  void loadProjectLifecycle(String(project.id)).then(result=>{if(!active)return;if(result.ok){setContext(result.context);const pending=result.context.history.find(h=>h.kind==='closure'&&h.status==='pending');if(pending?.actual_end_date)setActual(pending.actual_end_date);}else setError(result.message);setLoaded(true);});
  return()=>{active=false;};
 },[project.id,project.status_code,connected]);
 function run(command:string,payload:Record<string,unknown>){start(async()=>{
  setError('');setNotice('');const result=await projectLifecycleCommand(command,{...payload,project_id:project.id});
  if(!result.ok){setError(result.message);return;}
  setNotice(result.message);setConfirmed(false);setReview('');
  const fresh=await loadProjectLifecycle(String(project.id));if(fresh.ok)setContext(fresh.context);else setError(fresh.message);
  router.refresh();
 });}
 const current=context?.project;const state=current?.status_code??String(project.status_code);
 const timing=projectTiming(current?.planned_end_date??(String(project.planned_end_date??'')||null),current?.actual_end_date);
 const closure=context?.history.find(h=>h.kind==='closure'&&h.status==='pending');
 const pendingDeadline=context?.history.find(h=>h.kind==='deadline'&&h.status==='pending');
 const closed=state==='completed'&&Boolean(current?.closed_at);
 function requestReview(request:ProjectSignoff){const own=request.votes.find(v=>v.user_id===userId);return <article className="project-signoff" key={request.id}>
  <div className="task-delivery-heading"><h4>{request.kind==='closure'?'Confirmación del cierre':'Confirmación de ampliación'}</h4><span className="tag">{request.votes.filter(v=>v.decision==='approved').length}/{request.votes.length} jefes</span></div>
  <p>{request.summary}</p><p className="form-help">{request.kind==='closure'?'Terminación del trabajo: '+date(request.actual_end_date):'Plazo propuesto: '+date(request.proposed_deadline)}. Solicitado el {date(request.requested_at)}.</p>
  <ul className="project-signoff-votes">{request.votes.map(v=><li key={v.member_id}><strong>{v.display_name}</strong><span>{decisionLabel(v.decision)}{v.decided_at?' · '+date(v.decided_at):''}</span>{v.comment&&<p>{v.comment}</p>}</li>)}</ul>
  {!request.heads_match&&<p className="notice">Los jefes activos cambiaron. Un jefe debe renovar esta solicitud para recoger todas las confirmaciones.</p>}
  {context?.is_head&&(own?.decision==='pending'||own?.decision==='approved')&&request.heads_match&&<form className="project-closure-form" onSubmit={e=>{e.preventDefault();run('approve',{request_id:request.id,comment:review,confirmed});}}>
   <label>Observaciones<textarea rows={3} maxLength={5000} value={review} onChange={e=>setReview(e.target.value)} placeholder="Si devuelves a corrección, explica qué debe resolverse."/></label>
   <label className="delivery-checkbox"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Revisé el resultado, las fechas y los pendientes, y confirmo mi conformidad.</label>
   <div className="action-row"><button className="button primary" disabled={busy||!confirmed||own?.decision==='approved'}>{busy?'Guardando…':'Confirmar como jefe'}</button><button type="button" className="button secondary" disabled={busy||review.trim().length<10} onClick={()=>run('observe',{request_id:request.id,comment:review})}>Pedir correcciones</button></div>
  </form>}
  {context?.is_head&&own?.decision==='approved'&&<p className="notice">Tu confirmación está registrada. Se requiere la decisión de todos los jefes.</p>}
 </article>;}
 return <section className="panel project-lifecycle" aria-label="Cierre y fechas del proyecto">
  <div className="task-delivery-heading"><div><h3>Cierre y fechas del proyecto</h3><p className="muted">El 100% de avance prepara el cierre. Todos los jefes activos deben confirmarlo.</p></div><span className="tag">{closed?'Proyecto cerrado':state==='closing'?'En cierre':state==='completed'?'Cierre histórico por regularizar':'En seguimiento'}</span></div>
  <div className="project-dates"><div><span>Entrega prevista vigente</span><strong>{date(current?.planned_end_date??project.planned_end_date)}</strong></div><div><span>Fecha prevista original registrada</span><strong>{date(current?.original_planned_end_date??project.planned_end_date)}</strong></div><div><span>Terminación real del trabajo</span><strong>{current?.actual_end_date?date(current.actual_end_date):'Por confirmar'}</strong></div><div><span>Confirmación final del cierre</span><strong>{current?.closed_at?date(current.closed_at):'Pendiente'}</strong></div></div>
  <p className={'project-timing '+timing.tone}>{timing.label}</p>
  {current?.original_planned_end_date&&current.original_planned_end_date!==current.planned_end_date&&<p className="form-help">Respecto al plazo original: {projectTiming(current.original_planned_end_date,current.actual_end_date).label.toLowerCase()}.</p>}
  {state==='completed'&&!closed&&context&&<p className="notice">Este proyecto se marcó como completado sin el cierre formal. Un jefe puede solicitar su confirmación o reabrirlo para regularizar los pendientes.</p>}
  {error&&<p className="notice" role="alert">{error}</p>}{notice&&<p className="notice" role="status">{notice}</p>}
  {!connected?<p className="form-help">Inicia sesión para consultar pendientes y solicitar o confirmar el cierre.</p>:!loaded?<p role="status">Comprobando tareas, materiales y jefes…</p>:context&&<>
   {!closed&&<div className="project-close-checks"><h4>Qué falta para cerrar</h4>{context.blockers.length?<ul>{context.blockers.map(item=><li key={item}>{item}</li>)}</ul>:<p>No hay pendientes que impidan solicitar el cierre.</p>}<p className="form-help">Jefes que deben confirmar: {context.heads.map(h=>h.display_name).join(', ')||'Sin jefes activos asignados'}.</p></div>}
   {closure&&requestReview(closure)}{pendingDeadline&&requestReview(pendingDeadline)}
   {context.is_head&&!closed&&state!=='cancelled'&&(!closure||!closure.heads_match)&&<form className="project-closure-form" onSubmit={e=>{e.preventDefault();run('request_closure',{actual_end_date:actual,summary});}}>
    <h4>{closure?'Renovar solicitud de cierre':'Solicitar cierre formal'}</h4>
    <label>Fecha en que terminó el trabajo<input type="date" required max={limaToday()} value={actual} onChange={e=>setActual(e.target.value)}/></label>
    <p className="form-help">Los jefes confirmarán esta fecha y la conciliación de los saldos finales. La fecha de aprobación se registra aparte y no modifica cuándo terminó el trabajo.</p>
    <label>Resultado final y conciliación de materiales<textarea required minLength={10} maxLength={5000} rows={3} value={summary} onChange={e=>setSummary(e.target.value)} placeholder="Describe lo entregado y el destino de los materiales o saldos restantes."/></label>
    <button className="button primary" disabled={busy||context.blockers.length>0}>{busy?'Guardando…':'Enviar a confirmación de los jefes'}</button>
   </form>}
   {context.is_head&&!closed&&state!=='closing'&&state!=='cancelled'&&(!pendingDeadline||!pendingDeadline.heads_match)&&<details className="workflow-options"><summary>Solicitar ampliación del plazo</summary><form className="project-closure-form" onSubmit={e=>{e.preventDefault();run('request_deadline',{proposed_deadline:deadline,summary:reason});}}><label>Nueva fecha prevista<input type="date" required min={current?.planned_end_date??undefined} value={deadline} onChange={e=>setDeadline(e.target.value)}/></label><label>Motivo de la ampliación<textarea required minLength={10} maxLength={5000} rows={3} value={reason} onChange={e=>setReason(e.target.value)}/></label><p className="form-help">Solo se aplica cuando todos los jefes confirman. La fecha original se conserva.</p><button className="button secondary" disabled={busy}>Solicitar ampliación</button></form></details>}
   {state==='completed'&&context.is_head&&<details className="workflow-options"><summary>Reabrir proyecto</summary><form className="project-closure-form" onSubmit={e=>{e.preventDefault();run('reopen',{comment:reason});}}><label>Motivo de reapertura<textarea required minLength={10} maxLength={5000} value={reason} onChange={e=>setReason(e.target.value)} rows={3}/></label><button className="button secondary" disabled={busy}>Reabrir conservando el historial</button></form></details>}
   {context.history.length>0&&<details className="workflow-options"><summary>Historial de cierres y ampliaciones ({context.history.length})</summary>{context.history.filter(h=>h.status!=='pending').map(h=><article className="project-signoff" key={h.id}><strong>{h.kind==='closure'?'Cierre':'Ampliación'} · {decisionLabel(h.status)}</strong><p>{h.summary}</p><p className="form-help">{h.kind==='closure'?'Terminación: '+date(h.actual_end_date):'Plazo anterior: '+date(h.based_on_deadline)+' · Propuesto: '+date(h.proposed_deadline)} · Solicitud: {date(h.requested_at)} · Decisión: {date(h.decided_at)}</p>{h.reopen_reason&&<p>Reapertura: {h.reopen_reason}</p>}<ul className="project-signoff-votes">{h.votes.map(v=><li key={v.member_id}><strong>{v.display_name}</strong><span>{decisionLabel(v.decision)} · {date(v.decided_at)}</span>{v.comment&&<p>{v.comment}</p>}</li>)}</ul></article>)}</details>}
  </>}
 </section>;
}
