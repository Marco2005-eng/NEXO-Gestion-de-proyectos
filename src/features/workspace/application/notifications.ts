'use server';
import { requireUser } from '@/features/auth/application/session';
import { mergeLiveNotifications } from '../domain/notifications';
import type { Row } from '../domain/types';

export async function readNotifications() {
  const { client, user } = await requireUser();
  const [list, pendingRes, alertsRes] = await Promise.all([
    client
      .from('notifications')
      .select('id,organization_id,title,body,action_url,read_at,created_at')
      .eq('recipient_user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(100),
    client.rpc('get_my_pending_actions'),
    client.rpc('get_system_alerts'),
  ]);

  const combined = mergeLiveNotifications(
    (list.data ?? []) as Row[],
    (pendingRes.data ?? []) as Row[],
    (alertsRes.data ?? []) as Row[]
  );
  const unreadCount = combined.filter(n => !n.read_at).length;

  return {
    items: combined,
    count: unreadCount,
    pendingCount: (pendingRes.data ?? []).length,
    alertCount: (alertsRes.data ?? []).length,
    error: !!(list.error || pendingRes.error || alertsRes.error),
  };
}

export async function markNotificationsRead(id?: string) {
  const { client, user } = await requireUser();
  if (id && (id.startsWith('pending-') || id.startsWith('alert-'))) {
    return { ok: true };
  }
  let query = client
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('recipient_user_id', user.id)
    .is('read_at', null);
  if (id) query = query.eq('id', id);
  const { error } = await query;
  return { ok: !error };
}
