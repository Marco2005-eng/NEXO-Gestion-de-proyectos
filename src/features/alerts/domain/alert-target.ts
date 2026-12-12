type AlertTargetSource={alert_type?:string;rule_code?:string;entity_type:string;entity_id:string;project_id:string|null;alert_key:string;link:string;metadata?:Record<string,unknown>};

export function alertTarget(alert:AlertTargetSource,canPurchase=true){
 const rule=alert.rule_code??alert.alert_type??alert.alert_key.split(':')[0];
 const params=new URLSearchParams();
 if(alert.project_id)params.set('proyecto',alert.project_id);
 const target=(path:string)=>path+(params.size?'?'+params.toString():'');
 if(rule==='stock_low'){
  params.set('material',alert.entity_id);
  const warehouse=String(alert.metadata?.warehouse_id??alert.alert_key.split(':')[2]??'');
  if(warehouse)params.set('almacen',warehouse);
  if(canPurchase){params.set('registrar','1');return target('/materiales/compras');}
  params.set('id',alert.entity_id);return target('/materiales');
 }
 if(rule==='budget_threshold')return target('/materiales')+'#balance-proyecto';
 if(rule.startsWith('task_')){params.set(rule==='task_in_review_stale'?'revision':'id',alert.entity_id);return target('/tareas');}
 if(['reservation_stale','returnable_overdue'].includes(rule)){
  params.set('id',alert.entity_id);params.set('atender',rule);return target('/solicitudes');
 }
 if(rule==='purchase_pending'){params.set('id',alert.entity_id);return target('/materiales/compras');}
 if(rule==='document_expiring'){params.set('id',alert.entity_id);return target('/documentos');}
 // Solo destinos internos conocidos; no aceptar enlaces externos desde una alerta.
 if(/^\/(?:tareas|solicitudes|materiales|proyectos|documentos|pendientes)(?:[/?#]|$)/.test(alert.link)&&!alert.link.includes('\\'))return alert.link;
 return '/alertas';
}
