import {test} from 'node:test';
import assert from 'node:assert/strict';
import {alertTarget} from '../src/features/alerts/domain/alert-target';

const base={entity_type:'material',entity_id:'material-1',project_id:'project-2',alert_key:'stock_low:material-1:warehouse-3',link:'/materiales'};
test('alertas: stock bajo abre reposición con material, proyecto y almacén exactos',()=>{
 const url=new URL(alertTarget({...base,rule_code:'stock_low'}),'https://nexo.test');
 assert.equal(url.pathname,'/materiales/compras');
 assert.equal(url.searchParams.get('material'),'material-1');
 assert.equal(url.searchParams.get('almacen'),'warehouse-3');
 assert.equal(url.searchParams.get('proyecto'),'project-2');
 assert.equal(url.searchParams.get('registrar'),'1');
 const readonly=new URL(alertTarget({...base,rule_code:'stock_low'},false),'https://nexo.test');
 assert.equal(readonly.pathname,'/materiales');assert.equal(readonly.searchParams.get('id'),'material-1');
 assert.equal(readonly.searchParams.get('registrar'),null);
});
test('alertas: solicitudes abren atención, tareas abren revisión y presupuesto abre balance',()=>{
 for(const rule of ['reservation_stale','returnable_overdue']){
 const url=new URL(alertTarget({...base,rule_code:rule}),'https://nexo.test');
 assert.equal(url.pathname,'/solicitudes');assert.equal(url.searchParams.get('id'),'material-1');assert.equal(url.searchParams.get('atender'),rule);
 }
 assert.match(alertTarget({...base,rule_code:'task_in_review_stale'}),/revision=material-1/);
 assert.match(alertTarget({...base,rule_code:'task_overdue'}),/id=material-1/);
 assert.match(alertTarget({...base,rule_code:'budget_threshold'}),/proyecto=project-2#balance-proyecto$/);
 assert.match(alertTarget({...base,alert_type:'purchase_pending'}),/^\/materiales\/compras\?.*id=material-1/);
 assert.match(alertTarget({...base,rule_code:'document_expiring'}),/^\/documentos\?.*id=material-1/);
});
test('alertas: compatibilidad con claves antiguas y rechazo de destinos externos',()=>{
 assert.match(alertTarget(base),/^\/materiales\/compras/);
 assert.equal(alertTarget({...base,rule_code:'unknown',link:'https://evil.test'}),'/alertas');
 assert.equal(alertTarget({...base,rule_code:'unknown',link:'//evil.test'}),'/alertas');
 assert.equal(alertTarget({...base,rule_code:'unknown',link:'/materiales\\evil'}),'/alertas');
});
