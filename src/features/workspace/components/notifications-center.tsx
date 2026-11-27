'use client';
import { useEffect, useRef, useState, useTransition, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Icon } from '@/components/shared/icon';
import type { Row } from '../domain/types';
import { readNotifications, markNotificationsRead } from '../application/notifications';
import { createClient } from '@/lib/supabase/client';

function formatRelativeTime(iso: unknown): string {
  if (!iso) return 'Ahora';
  try {
    const date = new Date(String(iso));
    const diffMs = Date.now() - date.getTime();
    if (Number.isNaN(diffMs)) return '';
    const mins = Math.floor(diffMs / 60000);
    if (mins < 1) return 'Hace un momento';
    if (mins < 60) return `Hace ${mins} min`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `Hace ${hours} h`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `Hace ${days} d`;
    return date.toLocaleDateString('es-PE', { day: '2-digit', month: 'short' });
  } catch {
    return '';
  }
}

function getNotificationIcon(n: Row): { icon: string; tone: string } {
  const text = `${String(n.title ?? '')} ${String(n.action_url ?? '')}`.toLowerCase();
  if (text.includes('solicitud') || text.includes('aprob') || text.includes('compra')) {
    return { icon: 'approvals', tone: 'tone-accent' };
  }
  if (text.includes('tarea') || text.includes('revisi') || text.includes('entrega')) {
    return { icon: 'tasks', tone: 'tone-emerald' };
  }
  if (text.includes('alerta') || text.includes('venc') || text.includes('stock')) {
    return { icon: 'bell', tone: 'tone-amber' };
  }
  if (text.includes('documento')) {
    return { icon: 'documents', tone: 'tone-violet' };
  }
  return { icon: 'bell', tone: 'tone-accent' };
}

export function NotificationsCenter({
  initial,
  connected,
  onCounts,
}: {
  initial: Row[];
  connected: boolean;
  onCounts?: (counts: { pendingCount: number; alertCount: number }) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Row[]>(initial);
  const [dismissedLiveIds, setDismissedLiveIds] = useState<Set<string>>(new Set());
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState('');
  const [busy, start] = useTransition();
  const anchorRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setItems(initial);
  }, [initial]);

  const refresh = useCallback(() => {
    if (!connected) return;
    start(async () => {
      try {
        const data = await readNotifications();
        if (!data.error) {
          setItems(data.items);
          onCounts?.({ pendingCount: data.pendingCount, alertCount: data.alertCount });
        }
      } catch {
        // Conserva el último estado si hay corte momentáneo
      }
    });
  }, [connected, onCounts]);

  // Refrescar automáticamente en montaje, cada 15s, al recuperar foco y por Realtime
  useEffect(() => {
    if (!connected) return;
    refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, 15000);
    window.addEventListener('focus', refresh);

    let cleanupRealtime: (() => void) | undefined;
    try {
      const supabase = createClient();
      if (supabase) {
        const channel = supabase
          .channel('nexo-notifications-live')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'notifications' },
            () => refresh()
          )
          .subscribe();
        cleanupRealtime = () => {
          supabase.removeChannel(channel);
        };
      }
    } catch {
      // Realtime opcional
    }

    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      cleanupRealtime?.();
    };
  }, [connected, refresh]);

  // Cerrar al hacer clic fuera o presionar Escape
  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (anchorRef.current && !anchorRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const normalizedItems = items.map(n => {
    const id = String(n.id ?? '');
    if (dismissedLiveIds.has(id) && !n.read_at) {
      return { ...n, read_at: new Date().toISOString() };
    }
    return n;
  });

  const unreadCount = normalizedItems.filter(n => !n.read_at).length;
  const visibleItems = normalizedItems.filter(n => !unreadOnly || !n.read_at);

  function mark(id?: string, url?: unknown) {
    if (id && (id.startsWith('pending-') || id.startsWith('alert-'))) {
      setDismissedLiveIds(prev => new Set(prev).add(id));
    } else if (!id) {
      const allLive = normalizedItems
        .map(n => String(n.id ?? ''))
        .filter(k => k.startsWith('pending-') || k.startsWith('alert-'));
      setDismissedLiveIds(prev => {
        const next = new Set(prev);
        allLive.forEach(k => next.add(k));
        return next;
      });
    }

    start(async () => {
      try {
        if (connected) {
          const result = await markNotificationsRead(id);
          if (!result.ok) {
            setError('No se pudo marcar como leído.');
            return;
          }
          const fresh = await readNotifications();
          if (!fresh.error) {
            setItems(fresh.items);
          }
        } else {
          setItems(old =>
            old.map(n => (!id || n.id === id ? { ...n, read_at: new Date().toISOString() } : n))
          );
        }
        setError('');
        if (typeof url === 'string' && url.startsWith('/')) {
          setOpen(false);
          router.push(connected ? url : '/vista-previa?modulo=' + url.slice(1));
        }
      } catch {
        setError('No se pudo actualizar. Revisa tu conexión.');
      }
    });
  }

  return (
    <div className="fb-popover-anchor" ref={anchorRef}>
      <button
        type="button"
        className={'fb-icon-circle notification-anchor ' + (open ? 'is-active' : '')}
        aria-label={'Ver notificaciones' + (unreadCount ? ' · ' + unreadCount + ' sin leer' : '')}
        aria-expanded={open}
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next && connected) refresh();
        }}
      >
        <Icon name="bell" size={19} />
        {unreadCount > 0 && (
          <span className="notification-count">{unreadCount > 99 ? '99+' : unreadCount}</span>
        )}
      </button>

      {open && (
        <div className="fb-notifications-popover" role="dialog" aria-label="Notificaciones">
          <div className="fb-popover-top">
            <h2>Notificaciones</h2>
            {unreadCount > 0 && (
              <button
                type="button"
                className="fb-mark-all-btn"
                disabled={busy}
                onClick={() => mark()}
              >
                Marcar todas como leídas
              </button>
            )}
          </div>

          <div className="fb-pill-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={!unreadOnly}
              className={'fb-pill-tab ' + (!unreadOnly ? 'is-selected' : '')}
              onClick={() => setUnreadOnly(false)}
            >
              Todas
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={unreadOnly}
              className={'fb-pill-tab ' + (unreadOnly ? 'is-selected' : '')}
              onClick={() => setUnreadOnly(true)}
            >
              No leídas {unreadCount > 0 ? `(${unreadCount})` : ''}
            </button>
          </div>

          {error && (
            <p className="fb-popover-error" role="alert">
              {error}
            </p>
          )}

          <div className="fb-notifications-list">
            {visibleItems.map(n => {
              const isUnread = !n.read_at;
              const { icon, tone } = getNotificationIcon(n);
              return (
                <div
                  key={String(n.id)}
                  className={'fb-notif-row ' + (isUnread ? 'is-unread' : '')}
                  onClick={() => mark(String(n.id), n.action_url)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      mark(String(n.id), n.action_url);
                    }
                  }}
                >
                  <span className={'fb-notif-avatar ' + tone}>
                    <Icon name={icon} size={18} />
                  </span>

                  <div className="fb-notif-content">
                    <strong>{String(n.title)}</strong>
                    <p>{String(n.body)}</p>
                    <time className={isUnread ? 'is-unread-time' : ''}>
                      {formatRelativeTime(n.created_at)}
                    </time>
                  </div>

                  {isUnread && (
                    <span
                      className="fb-unread-dot"
                      title="Sin leer"
                      onClick={e => {
                        e.stopPropagation();
                        mark(String(n.id));
                      }}
                    />
                  )}
                </div>
              );
            })}

            {!visibleItems.length && (
              <div className="fb-notif-empty">
                <span className="fb-notif-empty-icon">
                  <Icon name="check" size={24} />
                </span>
                <strong>{unreadOnly ? 'No tienes notificaciones sin leer' : 'Sin notificaciones'}</strong>
                <p>
                  Aquí aparecerán automáticamente tus pendientes, revisiones, solicitudes y alertas.
                </p>
              </div>
            )}
          </div>

          <div className="fb-popover-bottom">
            <Link href="/pendientes" onClick={() => setOpen(false)}>
              Ver mis pendientes
            </Link>
            <span>·</span>
            <Link href="/alertas" onClick={() => setOpen(false)}>
              Centro de alertas
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
