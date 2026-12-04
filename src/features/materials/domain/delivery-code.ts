import type { Row } from '@/features/workspace/domain/types';

export function deliveryCodeStatus(delivery: Row | undefined, now = Date.now()) {
  const required = Boolean(delivery?.requires_confirmation_code);
  const expiresAt = delivery?.code_expires_at ? new Date(String(delivery.code_expires_at)).getTime() : NaN;
  const expired = required && Number.isFinite(expiresAt) && expiresAt <= now;
  const locked = required && Number(delivery?.code_attempts ?? 0) >= 5;
  return { required, expired, locked, blocked: expired || locked };
}
