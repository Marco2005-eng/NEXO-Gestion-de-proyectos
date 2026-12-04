import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewData } from '../src/features/workspace/infrastructure/preview-data';
import { itemAccounting, requestGuidance } from '../src/features/materials/domain/request-guidance';
import type { WorkspaceData, Row } from '../src/features/workspace/domain/types';

const request: Row = { id: 'req', organization_id: 'org', project_id: 'project', requested_by_member_id: 'owner', status_code: 'delivered', received_at: '2026-11-01' };
const item: Row = { id: 'item', request_id: 'req', material_id: 'material', quantity_delivered: 10, quantity_reserved: 0 };
function fixture(codes = ['material.request']): WorkspaceData {
  return { ...previewData, connected: true, userId: 'user', platformAdmin: false,
    projects: [{ id: 'project', organization_id: 'org', area_id: 'area' }],
    members: [{ id: 'owner', user_id: 'user', organization_id: 'org', status: 'active' }],
    grants: [{ organizationId: 'org', scope: 'project', projectId: 'project', areaId: null, codes }],
    materials: [{ id: 'material', organization_id: 'org', material_kind: 'consumable' }],
    requests: [request], requestItems: [item], returns: [], returnItems: [], usageReports: [], usageReportItems: [], deliveries: [], deliveryItems: [], requestBalances: [],
  };
}
const ids = (r: Row, data: WorkspaceData) => requestGuidance(r, data).actions.map(action => action.id);

test('own pending request cannot be approved, even with approver permissions', () => {
  assert.ok(!ids({ ...request, status_code: 'pending' }, fixture(['material.approve'])).includes('approve'));
});
test('permissions from another project do not authorize managing this request', () => {
  const data = fixture(['material.manage_stock']);
  data.userId = 'other';
  data.grants[0] = { ...data.grants[0], projectId: 'another-project' };
  assert.ok(!ids({ ...request, status_code: 'approved' }, data).includes('reserve'));
});
test('partial delivery offers reception before the remaining delivery for a requester who manages stock', () => {
  const data = fixture(['material.manage_stock']);
  data.deliveries = [{ id: 'delivery', request_id: 'req', confirmed_at: null }];
  data.requestItems = [{ ...item, quantity_reserved: 5 }];
  assert.deepEqual(ids({ ...request, status_code: 'partially_delivered' }, data), ['receive', 'deliver', 'regenerate_code', 'cancel']);
});
test('rejected consumption can be corrected and does not consume available quantities', () => {
  const data = fixture();
  data.usageReports = [{ id: 'report', request_id: 'req', status: 'rejected' }];
  data.usageReportItems = [{ id: 'line', usage_report_id: 'report', request_item_id: 'item', quantity_used: 10 }];
  assert.equal(itemAccounting(item, data).available, 10);
  assert.equal(requestGuidance({ ...request, status_code: 'usage_reported' }, data).actions[0].label, 'Corregir consumo');
});
test('consumption and returns remain available after partial reconciliation and prevent early closure', () => {
  const data = fixture();
  data.usageReports = [{ id: 'report', request_id: 'req', status: 'verified' }];
  data.usageReportItems = [{ usage_report_id: 'report', request_item_id: 'item', quantity_used: 6 }];
  assert.equal(itemAccounting(item, data).available, 4);
  assert.ok(ids({ ...request, status_code: 'usage_reported' }, data).includes('return'));
  assert.ok(!ids({ ...request, status_code: 'usage_reported' }, data).includes('close'));
});
test('pending return verification prevents closure; verified return allows it', () => {
  const data = fixture();
  data.returns = [{ id: 'ret', request_id: 'req', status: 'registered' }];
  data.returnItems = [{ return_id: 'ret', request_item_id: 'item', quantity: 10 }];
  assert.ok(!ids({ ...request, status_code: 'returned' }, data).includes('close'));
  data.returns[0] = { ...data.returns[0], status: 'verified' };
  assert.deepEqual(ids({ ...request, status_code: 'returned' }, data), ['close']);
});
test('tools offer return rather than consumption, and closed requests have no mutation actions', () => {
  const data = fixture();
  data.materials[0] = { ...data.materials[0], material_kind: 'returnable' };
  assert.deepEqual(ids(request, data), ['return']);
  assert.deepEqual(ids({ ...request, status_code: 'closed' }, data), []);
});


test('warehouse can recover pending delivery codes without being the requester', () => {
  const data = fixture(['material.manage_stock']);
  data.userId = 'warehouse';
  data.deliveries = [{ id: 'delivery', request_id: 'req', confirmed_at: null, requires_confirmation_code: true, code_expires_at: '2020-01-01' }];
  assert.deepEqual(ids(request, data), ['regenerate_code']);
  data.grants[0] = { ...data.grants[0], projectId: 'another-project' };
  assert.deepEqual(ids(request, data), []);
});

test('pending reception prevents return until renewed code is confirmed', () => {
  const data = fixture();
  data.deliveries = [{ id: 'delivery', request_id: 'req', confirmed_at: null, requires_confirmation_code: true, code_expires_at: '2020-01-01' }];
  assert.deepEqual(ids(request, data), ['receive']);
  data.deliveries[0].confirmed_at = '2026-12-03';
  assert.ok(ids(request, data).includes('return'));
  assert.ok(!ids(request, data).includes('regenerate_code'));
});
