import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as jsxRuntime from 'react/jsx-runtime';
import { previewData } from '../src/features/workspace/infrastructure/preview-data';
import { hasGrant } from '../src/features/workspace/domain/types';
import { itemAccounting } from '../src/features/materials/domain/request-guidance';
import { deliveryCodeStatus } from '../src/features/materials/domain/delivery-code';

test('renewal sends the request ID and keeps the new code tied to its delivery', async () => {
  const states: any[] = [];
  let cursor = 0;
  const calls: any[] = [];
  const dependencies: Record<string, unknown> = {
    'react/jsx-runtime': jsxRuntime,
    react: { useState(initial: any) {
      const index = cursor++;
      if (!(index in states)) states[index] = typeof initial === 'function' ? initial() : initial;
      return [states[index], (value: any) => { states[index] = typeof value === 'function' ? value(states[index]) : value; }];
    } },
    '@/features/workspace/domain/types': { hasGrant },
    '@/features/workspace/application/actions': { mutateWorkspace: async (...args: any[]) => {
      calls.push(args);
      return { ok: true, message: 'Renovado', data: { code: '123456', expires_at: '2099-01-01T00:00:00Z' } };
    } },
    '@/features/workspace/components/dialog': { Dialog: 'dialog' },
    '@/features/workspace/components/labels': { date: String, label: String },
    '@/components/shared/icon': { Icon: 'icon' },
    './delivery-voucher-modal': { DeliveryVoucherModal: 'voucher' },
    './return-voucher-modal': { ReturnVoucherModal: 'return-voucher' },
    '../domain/request-guidance': { itemAccounting },
    '../domain/delivery-code': { deliveryCodeStatus },
  };
  const code = ts.transpileModule(readFileSync('src/features/materials/components/request-flow.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const module = { exports: {} as any };
  new Function('require', 'module', 'exports', code)((name: string) => {
    assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
    return dependencies[name];
  }, module, module.exports);
  const request = { id: 'req', organization_id: 'org', project_id: 'project' };
  const data = { ...previewData, userId: 'warehouse', platformAdmin: false,
    projects: [{ id: 'project', organization_id: 'org' }],
    grants: [{ organizationId: 'org', scope: 'project', projectId: 'project', codes: ['material.manage_stock'] }],
    deliveries: ['first', 'second'].map(id => ({ id, request_id: 'req', requires_confirmation_code: true, code_expires_at: '2020-01-01', code_attempts: 5 })),
  };
  function render(mode = 'codes') {
    cursor = 0;
    return module.exports.RequestFlow({ mode, request, data, connected: true, onSaved() {}, onClose() {} });
  }
  function nodes(node: any): any[] {
    if (Array.isArray(node)) return node.flatMap(nodes);
    if (!node || typeof node !== 'object') return [];
    return [node, ...nodes(node.props?.children)];
  }
  const button = (tree: any) => nodes(tree).find(n => n.type === 'button' && nodes(n).length && JSON.stringify(n.props.children).includes('Regenerar código'));
  await button(render()).props.onClick();
  assert.deepEqual(calls, [['request.regenerate_code', { request_id: 'req', delivery_id: 'first' }]]);
  const renewed = render('receive');
  assert.ok(JSON.stringify(renewed).includes('123456'));
  assert.equal(nodes(renewed).find(n => n.type === 'input' && n.props.autoComplete === 'one-time-code').props.disabled, false);
  nodes(renewed).find(n => n.type === 'select').props.onChange({ target: { value: 'second' } });
  const other = render('receive');
  assert.ok(!JSON.stringify(other).includes('123456'));
  assert.equal(nodes(other).find(n => n.type === 'input' && n.props.autoComplete === 'one-time-code').props.disabled, true);
});
