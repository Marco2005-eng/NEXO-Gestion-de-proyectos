import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { workspaceQueryKeys } from '../src/features/workspace/domain/load-plan';

function loader(failedTable?: string) {
  const calls: string[] = [];
  const rows: Record<string, unknown[]> = {
    organizations: [{ id: 'org', name: 'Organización' }],
    projects: [{ id: 'project', organization_id: 'org', name: 'Proyecto' }],
    profiles: [{ id: 'user', display_name: 'Usuario Prueba' }],
    organization_members: [{ id: 'member', organization_id: 'org', user_id: 'user', status: 'active' }],
    roles: [{ id: 'role', organization_id: 'org', is_active: true }],
    member_role_assignments: [{ member_id: 'member', role_id: 'role', organization_id: 'org', scope_type: 'organization', valid_from: '2020-01-01' }],
    permissions: [{ id: 'permission', code: 'project.view' }],
    role_permissions: [{ role_id: 'role', permission_id: 'permission' }],
  };
  const client = {
    rpc(name: string) {
      calls.push(name);
      return Promise.resolve({ data: name === 'nexo_is_platform_admin' ? false : [], error: null });
    },
    from(table: string) {
      calls.push(table);
      const response = { data: rows[table] ?? [], error: table === failedTable ? { code: 'test', message: 'Failed' } : null };
      const query: Record<string, unknown> = {};
      for (const method of ['select', 'eq', 'is', 'order', 'limit', 'range']) query[method] = () => query;
      query.then = (resolve: (value: unknown) => unknown) => Promise.resolve(response).then(resolve);
      return query;
    },
  };
  const module = { exports: {} as Record<string, (...args: any[]) => Promise<any>> };
  const code = ts.transpileModule(readFileSync('src/features/workspace/infrastructure/load-workspace.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const dependencies: Record<string, unknown> = {
    'server-only': {},
    react: { cache: (fn: (...args: any[]) => unknown) => {
      const memo = new Map();
      return (...args: any[]) => {
        const key = JSON.stringify(args);
        if (!memo.has(key)) memo.set(key, fn(...args));
        return memo.get(key);
      };
    } },
    '@/features/auth/application/session': { requireUser: async () => ({ client, user: { id: 'user', email: 'user@example.test' } }) },
    '@/lib/supabase/config': { getSupabaseConfig: () => ({}) },
    '../domain/load-plan': { workspaceQueryKeys },
  };
  new Function('require', 'module', 'exports', code)((name: string) => {
    assert.ok(name in dependencies, `Unexpected dependency: ${name}`);
    return dependencies[name];
  }, module, module.exports);
  return { loadShellContext: module.exports.loadShellContext, loadWorkspace: module.exports.loadWorkspace, calls };
}

test('project navigation shares grants with the layout and avoids inventory and activity RPCs', async () => {
  const subject = loader();
  const [shell, page] = await Promise.all([subject.loadShellContext(), subject.loadWorkspace('proyectos')]);
  assert.deepEqual(page.grants, shell.grants);
  assert.ok(page.grants[0].codes.includes('project.view'));
  assert.equal(page.projects[0].name, 'Proyecto');
  assert.equal(subject.calls.filter(name => name === 'member_role_assignments').length, 1);
  for (const name of ['material_stock', 'inventory_availability', 'material_requests', 'material_purchases', 'nexo_list_members', 'get_my_pending_actions', 'get_system_alerts']) {
    assert.ok(!subject.calls.includes(name), `Projects must not wait for ${name}`);
  }
});

test('request editors retain task assignment data, inventory and request lifecycle details', async () => {
  const subject = loader();
  await subject.loadWorkspace('solicitudes');
  for (const name of ['task_assignees', 'project_members', 'inventory_availability', 'material_request_item_balances', 'material_delivery_items', 'material_return_items', 'material_usage_reports']) {
    assert.ok(subject.calls.includes(name), `Missing request dependency: ${name}`);
  }
  assert.ok(!subject.calls.includes('warehouse_transfers'));
});

test('module query failures survive merging the shared context', async () => {
  const page = await loader('tasks').loadWorkspace('tareas');
  assert.ok(page.errors.includes('tasks'));
  assert.ok(page.grants.length);
});
