'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {hasGrant,type Row,type WorkspaceData} from '@/features/workspace/domain/types';
import {mutateWorkspace} from '@/features/workspace/application/actions';
import {date,money} from '@/features/workspace/components/labels';
import {loadProjectBalance} from '../budget-actions';

export function MaterialValuation({data,projectId,sku}:{data:WorkspaceData;projectId:string;sku:string}) {
 const router=useRouter();
 const project=data.projects.find(p=>p.id===projectId);
 const canValue=!!data.platformAdmin||['project.manage_budget','organization.manage'].some(code=>hasGrant(data.grants,code,String(project?.organization_id??''),projectId,project?.area_id as string|null));
 const canRead=canValue||['report.view','project.manage'].some(code=>hasGrant(data.grants,code,String(project?.organization_id??''),projectId,project?.area_id as string|null));
 const [rows,setRows]=useState<Row[]>([]),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
 const [busy,setBusy]=useState<string|null>(null),[error,setError]=useState(''),[message,setMessage]=useState('');
 useEffect(()=>{
  let active=true;setRows([]);setError('');setMessage('');setLoading(true);
  if(!data.connected||!canRead){setLoading(false);return;}
  loadProjectBalance(projectId).then(balance=>{if(active)setRows(((balance?.costs??[]) as Row[]).filter(row=>row.sku===sku));}).catch(()=>{if(active)setError('No se pudieron consultar los ingresos históricos. Intenta actualizar.');}).finally(()=>{if(active)setLoading(false);});
  return()=>{active=false;};
 },[data.connected,projectId,sku,canRead,reload]);
 const pending=rows.filter(row=>row.unit_cost===null);
 async function save(event:React.FormEvent<HTMLFormElement>,row:Row){
  event.preventDefault();if(busy)return;
  const values=new FormData(event.currentTarget);setBusy(String(row.id));setError('');setMessage('');
  try{
   const reference=String(values.get('note')??'').trim();
   const support=String(values.get('support_type')??'').trim();
   if(!reference||!support){setError('Selecciona el tipo de sustento y completa su referencia.');return;}
   const result=await mutateWorkspace('budget.value',{project_id:projectId,id:row.id,unit_cost:values.get('unit_cost'),note:support+': '+reference});
   if(!result.ok){setError(result.message);return;}
   // Actualizar solo tras confirmar la operación; nunca volver a ingresar existencias.
   const unitCost=Number(values.get('unit_cost'));
   setRows(current=>current.map(item=>item.id===row.id?{...item,unit_cost:unitCost,amount:Number(item.quantity)*unitCost}:item));
   setMessage('Precio histórico guardado. La cantidad de stock no cambió.');router.refresh();
  }catch{setError('No se pudo guardar la valorización. Revisa la conexión e intenta nuevamente.');}
  finally{setBusy(null);}
 }
 return <section className="material-valuation" aria-labelledby="material-valuation-title">
  <div className="section-heading"><div><h3 id="material-valuation-title">Ingresos históricos del material</h3><p className="form-help">Completa los precios pendientes del Excel o de registros anteriores. Cada ingreso conserva su fecha y cantidad; el precio actual de la ficha es una referencia diferente.</p></div><button type="button" className="button secondary small" disabled={loading||!!busy} onClick={()=>setReload(value=>value+1)}>Actualizar ingresos</button></div>
  {error&&<p className="notice" role="alert">{error}</p>}{message&&<p className="notice" role="status">{message}</p>}
  {!canRead?<p className="form-help">Un administrador con acceso al balance puede consultar y valorizar los ingresos históricos.</p>:loading?<p role="status">Consultando ingresos…</p>:<>
   {!error&&<p><strong>{pending.length} {pending.length===1?'ingreso pendiente':'ingresos pendientes'} de valorizar</strong> en este proyecto.</p>}
   {!canValue&&pending.length>0&&<p className="notice">La valorización requiere un administrador autorizado para gestionar el presupuesto.</p>}
   {pending.map(row=><article className="material-valuation-entry" key={String(row.id)}>
    <div><strong>{date(row.date)} · {row.type==='initial'?'Stock inicial':'Compra'}</strong><p>{row.quantity} {row.unit} · {row.warehouse}</p></div>
    {canValue&&<form onSubmit={event=>save(event,row)}>
     <label>Precio unitario histórico (S/)<input name="unit_cost" type="number" required min="0" max="1000000" step="0.0001" placeholder="Según comprobante original" disabled={!!busy}/></label>
     <label>Tipo de sustento<select name="support_type" required defaultValue="" disabled={!!busy}><option value="" disabled>Selecciona una recomendación</option><option value="Factura">Factura</option><option value="Boleta">Boleta</option><option value="Guía de remisión">Guía de remisión</option><option value="Acta de inventario">Acta de inventario</option><option value="Excel original">Excel original</option><option value="Otro sustento">Otro sustento</option></select></label>
     <label className="valuation-reference">Número, archivo o detalle de referencia<input name="note" required pattern=".*\S.*" maxLength={1000} placeholder="Ej.: F001-240, inventario.xlsx / fila 12 o detalle del respaldo" disabled={!!busy}/><small className="form-help">Selecciona el tipo arriba y completa la referencia real que respalda el precio.</small></label>
     <button className="button primary small" disabled={!!busy}>{busy===String(row.id)?'Guardando…':'Guardar precio histórico'}</button>
    </form>}
   </article>)}
   {!pending.length&&!error&&<p className="form-help">No hay precios históricos pendientes para este material. No necesitas importar nuevamente las cantidades.</p>}
   {rows.some(row=>row.unit_cost!==null)&&<details><summary>Ver ingresos valorizados ({rows.length-pending.length})</summary>{rows.filter(row=>row.unit_cost!==null).map(row=><p key={String(row.id)}>{date(row.date)} · {row.warehouse} · {row.quantity} {row.unit} × {money(row.unit_cost)} = {money(row.amount)}</p>)}</details>}
  </>}
 </section>;
}
