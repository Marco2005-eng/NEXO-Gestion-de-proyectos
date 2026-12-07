import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';
import { previewData } from '../src/features/workspace/infrastructure/preview-data';

test('inspección: cambiar proyecto actualiza la firma y descarta responsables inactivos', () => {
 const states: unknown[] = [];
 let cursor = 0;
 const dependencies: Record<string, unknown> = {
  'react/jsx-runtime': jsxRuntime,
  react: {
   useState(initial: any) {
    const index = cursor++;
    if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
    return [states[index], (value: unknown) => { states[index] = value; }];
   },
   useMemo: (factory: () => unknown) => factory()
  },
  '@/components/shared/icon': { Icon: 'icon' },
  '@/features/workspace/components/labels': { date: String, label: String }
 };
 const source = ts.transpileModule(readFileSync('src/features/tasks/field-inspection-sheet.tsx', 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX }
 }).outputText;
 const module = { exports: {} as any };
 new Function('require', 'module', 'exports', source)((name: string) => {
  assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
  return dependencies[name];
 }, module, module.exports);
 const data = { ...previewData,
  organizations: [{id:'o',name:'Empresa'}],
  projects: ['p1','p2','p3'].map(id => ({id,organization_id:'o',name:id})),
  tasks: [],
  members: [
   {id:'m1',user_id:'u1',status:'active'},
   {id:'m2',user_id:'u2',status:'active'},
   {id:'m3',user_id:'u3',status:'inactive'}
  ],
  profiles: [{id:'u1',display_name:'Ana'},{id:'u2',display_name:'Luis'},{id:'u3',display_name:'Inactivo'}],
  projectMembers: [1,2,3].map(n => ({id:`pm${n}`,project_id:`p${n}`,member_id:`m${n}`,is_project_manager:true,left_at:null}))
 };
 function render() {
  cursor = 0;
  return module.exports.FieldInspectionSheet({data,organizationId:'o',projectId:'p1',onClose() {}});
 }
 function nodes(node: any): any[] {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== 'object') return [];
  return [node, ...nodes(node.props?.children)];
 }
 const resident = (tree: any) => nodes(tree).find(n => n.type === 'input' && n.props.placeholder === 'Nombre del jefe / residente');
 const select = (tree: any) => nodes(tree).find(n => n.type === 'select' && n.props.value?.startsWith('p'));
 let tree = render();
 assert.equal(resident(tree).props.value, 'Ana');
 resident(tree).props.onChange({target:{value:'Firma manual'}});
 tree = render();
 assert.equal(resident(tree).props.value, 'Firma manual');
 select(tree).props.onChange({target:{value:'p2'}});
 tree = render();
 assert.equal(resident(tree).props.value, 'Luis');
 assert.ok(nodes(tree).some(n => n.type === 'strong' && n.props.children === 'Luis'));
 select(tree).props.onChange({target:{value:'p3'}});
 assert.equal(resident(render()).props.value, 'Residente de Proyecto');
});
