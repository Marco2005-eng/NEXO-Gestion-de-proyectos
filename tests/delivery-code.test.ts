import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deliveryCodeStatus } from '../src/features/materials/domain/delivery-code';

test('delivery code expires at its deadline and can be blocked by attempts', () => {
  const now = Date.parse('2026-12-03T12:00:00Z');
  const delivery = { requires_confirmation_code: true, code_expires_at: '2026-12-03T12:00:00Z', code_attempts: 0 };
  assert.equal(deliveryCodeStatus(delivery, now - 1).blocked, false);
  assert.equal(deliveryCodeStatus(delivery, now).expired, true);
  assert.equal(deliveryCodeStatus({ ...delivery, code_expires_at: '2026-12-06', code_attempts: 5 }, now).locked, true);
});

test('legacy delivery without a code does not request regeneration', () => {
  assert.equal(deliveryCodeStatus({ requires_confirmation_code: false, code_expires_at: '2020-01-01', code_attempts: 5 }).blocked, false);
  assert.equal(deliveryCodeStatus(undefined).blocked, false);
});
