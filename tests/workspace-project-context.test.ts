import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import * as jsx from 'react/jsx-runtime';
import {previewData} from '../src/features/workspace/infrastructure/preview-data';
import {modules} from '../src/features/shared/module-catalog';
import {projectTiming} from '../src/features/projects/lifecycle';
import {hasGrant} from '../src/features/workspace/domain/types';

test('el proyecto activo filtra el resumen, inventario y solicitudes; entrar cambia el contexto', () => {
 const states: any[] = [], refs: any[] = [], previous: any[][] = [];
 let stateIndex = 0, refIndex = 0, effectIndex = 0;
 let effects: Array<() => unknown> = [];
 const params = new URLSearchParams();
 let activeModule='resumen'; let navigated='';
 const setProjectId = (id:string) => {selection.projectId=id;};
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
  'next/navigation': {useSearchParams: () => params, useRouter: () => ({refresh() {}, push(url:string) {navigated=url;}})},
  'next/link': {__esModule:true, default:'a'},
  'next/dynamic': {__esModule:true, default: () => 'dynamic'},
  '@/features/shared/module-catalog': {modules},
  '@/features/projects/lifecycle': {projectTiming},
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
  const tree = module.exports.Workspace({data,module:activeModule});
  effects.forEach(fn => fn());
  return tree;
 }
 function nodes(n: any): any[] { return Array.isArray(n) ? n.flatMap(nodes) : n && typeof n === 'object' ? [n,...nodes(n.props?.children)] : []; }

 function text(n:any):string {return Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.props?.children):String(n??'');}
 render();
 let tree=render();
 assert.equal(nodes(tree).find(n=>n.type==='ReviewQueue').props.projectId,'p1');
 assert.ok(text(nodes(tree).find(n=>n.props?.className==='metrics')).includes('2 / 6'));
 selection.projectId='p2'; render();tree=render();
 assert.equal(nodes(tree).find(n=>n.type==='ReviewQueue').props.projectId,'p2');
 assert.equal(nodes(tree).filter(n=>n.type==='article'&&String(n.props.className).includes('project-card')).length,1);
 assert.ok(text(nodes(tree).find(n=>n.props?.className==='metrics')).includes('0 / 0'));
 activeModule='materiales';render();tree=render();
 assert.equal(nodes(tree).find(n=>typeof n.type==='function'&&n.type.name==='Empty').props.title,'Sin existencias en este proyecto');
 activeModule='solicitudes';render();tree=render();
 assert.equal(nodes(tree).filter(n=>n.type==='RequestNextStep').length,0);
 activeModule='proyectos';render();tree=render();
 const enter=nodes(tree).find(n=>n.type==='button'&&n.props.className==='button primary project-enter');
 enter.props.onClick();
 assert.equal(selection.projectId,'p1');assert.equal(navigated,'/vista-previa');
});
