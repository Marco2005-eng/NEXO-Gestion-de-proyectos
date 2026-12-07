import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {previewData} from '../src/features/workspace/infrastructure/preview-data';
import {modules} from '../src/features/shared/module-catalog';
import {hasGrant} from '../src/features/workspace/domain/types';

test('actualizar datos conserva el flujo activo y no reabre el detalle del enlace', () => {
 const states: any[] = [], refs: any[] = [], previous: any[][] = [];
 let stateIndex = 0, refIndex = 0, effectIndex = 0;
 let effects: Array<() => unknown> = [];
 const params = new URLSearchParams('id=r1');
 const setProjectId = () => {};
 const selection = {organizationId:'preview-org', projectId:'p1', ready:true, setProjectId, setOrganizationId() {}};
 const dependencies: Record<string, any> = {
  react: {
   useState(initial: any) { const i = stateIndex++; if (!(i in states)) states[i] = typeof initial === 'function' ? initial() : initial; return [states[i], (v: any) => { states[i] = typeof v === 'function' ? v(states[i]) : v; }]; },
   useRef(initial: any) { const i = refIndex++; return refs[i] ??= {current:initial}; },
   useMemo: (fn: () => unknown) => fn(),
   useTransition: () => [false, (fn: () => unknown) => fn()],
   useEffect(fn: () => unknown, deps: any[]) { const i = effectIndex++; if (!previous[i] || deps.some((d,j) => d !== previous[i][j])) { effects.push(fn); previous[i] = deps; } }
  },
  'react/jsx-runtime': jsx,
  'next/navigation': {useSearchParams: () => params, useRouter: () => ({refresh() {}, push() {}})},
  'next/link': {__esModule:true, default:'a'},
  'next/dynamic': {__esModule:true, default: () => 'dynamic'},
  '@/features/shared/module-catalog': {modules},
  '../domain/types': {hasGrant},
  '../domain/module-access': {canOpenModule: () => true},
  './selection-provider': {useWorkspaceSelection: () => selection},
  './labels': {label:String,date:String,money:String},
  '@/features/tasks/review-access': {taskReviewAccess: () => ({canReview:false})},
  '@/features/materials/domain/request-guidance': {itemAccounting: () => ({returned:0,used:0}),requestStage: () => 0}
 };
 const code = ts.transpileModule(readFileSync('src/features/workspace/components/workspace.tsx','utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
 const module = {exports:{} as any};
 new Function('require','module','exports',code)((name: string) => dependencies[name] ?? new Proxy({}, {get: (_target,key) => String(key)}), module, module.exports);
 let data = {...previewData};
 function render() {
  stateIndex = refIndex = effectIndex = 0; effects = [];
  const tree = module.exports.Workspace({data,module:'solicitudes'});
  effects.forEach(fn => fn());
  return tree;
 }
 function nodes(n: any): any[] { return Array.isArray(n) ? n.flatMap(nodes) : n && typeof n === 'object' ? [n,...nodes(n.props?.children)] : []; }
 render();
 let tree = render();
 assert.equal(nodes(tree).filter(n => n.type === 'Dialog').length, 1);
 const guidance = nodes(tree).find(n => n.type === 'RequestNextStep' && n.props.request.id === 'r1' && !n.props.compact);
 guidance.props.onAction('regenerate_code');
 tree = render();
 assert.equal(nodes(tree).filter(n => n.type === 'Dialog').length, 0);
 assert.equal(nodes(tree).find(n => n.type === 'RequestFlow').props.mode, 'codes');
 // Una actualización del servidor reemplaza los arreglos, igual que router.refresh().
 data = {...data,requests:data.requests.map(r => ({...r})),projects:data.projects.map(p => ({...p})),tasks:[...data.tasks]};
 render();
 tree = render();
 assert.equal(nodes(tree).filter(n => n.type === 'Dialog').length, 0);
 const flow = nodes(tree).find(n => n.type === 'RequestFlow');
 assert.equal(flow.props.mode, 'codes');
 flow.props.onClose();
 render();
 assert.equal(nodes(render()).filter(n => n.type === 'Dialog' || n.type === 'RequestFlow').length, 0);
 // Otro enlace sí abre la solicitud correspondiente.
 params.set('id','r2'); render();
 assert.equal(nodes(render()).find(n => n.type === 'Dialog').props.title, 'SOL-002');
});
