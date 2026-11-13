import type { Row } from './types';

const PENDING_CATEGORY_TITLES: Record<string, string> = {
  review: 'Entrega pendiente de revisión',
  approve: 'Solicitud pendiente de aprobación',
  action: 'Acción operativa pendiente',
  correction: 'Observación pendiente de subsanar',
};

/** Combina notificaciones persistidas con pendientes y alertas en vivo sin duplicados. */
export function mergeLiveNotifications(
  persisted: Row[],
  pendingActions: Row[],
  systemAlerts: Row[]
): Row[] {
  const existingSignatures = new Set(
    persisted.map(n => `${String(n.title ?? '')}|${String(n.body ?? '')}`)
  );
  const liveItems: Row[] = [];
  const nowIso = new Date().toISOString();

  for (const item of pendingActions) {
    const title = PENDING_CATEGORY_TITLES[String(item.category)] ?? 'Pendiente asignado';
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
        created_at: String(item.waiting_since ?? nowIso),
        kind: String(item.category ?? 'pending'),
      });
    }
  }

  for (const alert of systemAlerts) {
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
        created_at: nowIso,
        kind: 'alert',
      });
    }
  }

  return [...liveItems, ...persisted].slice(0, 100);
}
