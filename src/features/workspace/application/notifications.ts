'use server';
import { requireUser } from '@/features/auth/application/session';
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

  const stored = ((list.data ?? []) as Row[]);
  const existingSignatures = new Set(
    stored.map(n => `${String(n.title ?? '')}|${String(n.body ?? '')}`)
  );

  const liveItems: Row[] = [];
  const pendingRows = (pendingRes.data ?? []) as Row[];
  const alertRows = (alertsRes.data ?? []) as Row[];

  const catMap: Record<string, string> = {
    review: 'Entrega pendiente de revisión',
    approve: 'Solicitud pendiente de aprobación',
    action: 'Acción operativa pendiente',
    correction: 'Observación pendiente de subsanar',
  };

  for (const item of pendingRows) {
    const title = catMap[String(item.category)] ?? 'Pendiente asignado';
    const body = `${String(item.title ?? '')}${item.project_name ? ' · ' + String(item.project_name) : ''}`;
    const sig = `${title}|${body}`;
    if (!existingSignatures.has(sig)) {
      existingSignatures.add(sig);
      liveItems.push({
        id: `pending-${String(item.entity_type)}-${String(item.entity_id)}`,
        title,
        body,
        action_url: String(item.link ?? '/pendientes'),
        read_at: null,
        created_at: String(item.waiting_since ?? new Date().toISOString()),
        kind: String(item.category ?? 'pending'),
      });
    }
  }

  for (const alert of alertRows) {
    const title = String(alert.title ?? 'Alerta del sistema');
    const body = `${String(alert.message ?? '')}${alert.project_name ? ' · ' + String(alert.project_name) : ''}`;
    const sig = `${title}|${body}`;
    if (!existingSignatures.has(sig)) {
      existingSignatures.add(sig);
      liveItems.push({
        id: `alert-${String(alert.alert_key ?? alert.entity_id)}`,
        title,
        body,
        action_url: String(alert.link ?? '/alertas'),
        read_at: null,
        created_at: new Date().toISOString(),
        kind: 'alert',
      });
    }
  }

  const combined = [...liveItems, ...stored].slice(0, 100);
  const unreadCount = combined.filter(n => !n.read_at).length;

  return {
    items: combined,
    count: unreadCount,
    error: !!list.error,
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
