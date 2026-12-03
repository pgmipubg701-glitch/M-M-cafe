import { useEffect, useRef } from 'react';

export type ClientRealtimeEventType =
  | 'connected'
  | 'order:created'
  | 'order:updated'
  | 'call:created'
  | 'call:updated'
  | 'table:updated'
  | 'bill:created'
  | 'bill:updated'
  | 'menu:updated'
  | 'expense:created'
  | 'inventory:updated'
  | 'staff:updated'
  | 'customer:updated'
  | 'reservation:updated'
  | 'event:updated'
  | 'settings:updated'
  | 'data:deleted';

export interface ClientRealtimeMessage {
  type: ClientRealtimeEventType;
  tableNumber?: number;
  payload?: Record<string, unknown>;
  timestamp?: string;
}

interface UseRealtimeSyncOptions {
  channel: 'public' | 'staff';
  token?: string | null;
  tableNumber?: number;
  enabled?: boolean;
  onEvent: (msg: ClientRealtimeMessage) => void;
  onReconnect?: () => void;
}

const LOCAL_CHANNEL_NAME = 'mm_restro_live_sync';
const LOCAL_WINDOW_EVENT = 'mm-restro-live-sync';

function inferEventTypeFromUrl(url: string): ClientRealtimeEventType {
  if (url.includes('/api/orders') || url.includes('/api/kds/orders')) return 'order:updated';
  if (url.includes('/api/calls') || url.includes('/api/waiter/calls')) return 'call:updated';
  if (url.includes('/api/cashier/bills')) return 'bill:updated';
  if (url.includes('/api/tables')) return 'table:updated';
  if (url.includes('/api/menu')) return 'menu:updated';
  if (url.includes('/api/admin/expenses')) return 'expense:created';
  if (url.includes('/api/admin/inventory')) return 'inventory:updated';
  if (url.includes('/api/admin/staff') || url.includes('/api/staff/') || url.includes('/api/panels/')) {
    return 'staff:updated';
  }
  if (url.includes('/api/admin/customers')) return 'customer:updated';
  if (url.includes('/api/admin/reservations')) return 'reservation:updated';
  if (url.includes('/api/admin/events') || url.includes('/api/events')) return 'event:updated';
  if (url.includes('/api/admin/settings')) return 'settings:updated';
  if (url.includes('/api/privacy/delete-data')) return 'data:deleted';
  return 'order:updated';
}

/**
 * Broadcasts an instantaneous hint across tabs/windows in the same browser
 * whenever any panel completes a server mutation, guaranteeing 0ms local sync
 * alongside server WebSocket/SSE broadcasts.
 */
export function broadcastLocalSyncHint(url: string): void {
  if (typeof window === 'undefined') return;
  const eventPayload = {
    type: inferEventTypeFromUrl(url),
    timestamp: new Date().toISOString(),
  };

  try {
    window.dispatchEvent(new CustomEvent(LOCAL_WINDOW_EVENT, { detail: eventPayload }));
  } catch {
    // Ignore CustomEvent failure
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel(LOCAL_CHANNEL_NAME);
      bc.postMessage(eventPayload);
      bc.close();
    }
  } catch {
    // Ignore BroadcastChannel restriction
  }
}

/**
 * Connects all panels (Customer QR menu, Chef, Waiter, Cashier, Manager, Owner)
 * to the server's live event stream via WebSocket (/ws) with automatic SSE
 * fallback (/api/live/stream), same-browser BroadcastChannel sync, focus
 * reconciliation, and exponential auto-reconnect.
 */
export function useRealtimeSync({
  channel,
  token,
  tableNumber,
  enabled = true,
  onEvent,
  onReconnect,
}: UseRealtimeSyncOptions): void {
  const onEventRef = useRef(onEvent);
  const onReconnectRef = useRef(onReconnect);

  useEffect(() => {
    onEventRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    onReconnectRef.current = onReconnect;
  }, [onReconnect]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;
    if (channel === 'staff' && !token) return;

    let disposed = false;
    let ws: WebSocket | null = null;
    let sse: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let connectTimeout: number | null = null;
    let retryCount = 0;
    let hasConnectedOnce = false;

    const buildQuery = () => {
      const params = new URLSearchParams();
      params.set('channel', channel);
      if (channel === 'staff' && token) {
        params.set('token', token);
      }
      if (channel === 'public' && typeof tableNumber === 'number') {
        params.set('table', String(tableNumber));
      }
      return params.toString();
    };

    const handleIncoming = (raw: string) => {
      try {
        const parsed = JSON.parse(raw) as ClientRealtimeMessage;
        if (!parsed?.type) return;
        if (parsed.type === 'connected') {
          if (hasConnectedOnce) {
            onReconnectRef.current?.();
          }
          hasConnectedOnce = true;
          return;
        }
        onEventRef.current(parsed);
      } catch {
        // Ignore malformed heartbeat frames
      }
    };

    const scheduleReconnect = (useSseFallback: boolean) => {
      if (disposed) return;
      const delay = Math.min(6000, 500 * Math.pow(1.5, retryCount));
      retryCount += 1;
      reconnectTimer = window.setTimeout(() => {
        if (!disposed) {
          if (useSseFallback) {
            connectSse();
          } else {
            connectWs();
          }
        }
      }, delay);
    };

    const connectSse = () => {
      if (disposed || typeof EventSource === 'undefined') return;
      try {
        const streamUrl = `/api/live/stream?${buildQuery()}`;
        sse = new EventSource(streamUrl);
        sse.onopen = () => {
          retryCount = 0;
        };
        sse.onmessage = (ev) => {
          handleIncoming(ev.data);
        };
        sse.onerror = () => {
          sse?.close();
          sse = null;
          scheduleReconnect(retryCount % 2 === 0);
        };
      } catch {
        scheduleReconnect(false);
      }
    };

    const connectWs = () => {
      if (disposed) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const wsUrl = `${proto}//${window.location.host}/ws?${buildQuery()}`;
        let opened = false;
        ws = new WebSocket(wsUrl);

        // If WS upgrade hangs behind a reverse proxy, fall back quickly to SSE
        connectTimeout = window.setTimeout(() => {
          if (!opened && ws && !disposed) {
            try {
              ws.close();
            } catch {
              // Ignore close error
            }
          }
        }, 2500);

        ws.onopen = () => {
          opened = true;
          retryCount = 0;
          if (connectTimeout !== null) {
            window.clearTimeout(connectTimeout);
            connectTimeout = null;
          }
        };
        ws.onmessage = (ev) => {
          if (typeof ev.data === 'string') {
            handleIncoming(ev.data);
          }
        };
        ws.onerror = () => {
          // Handled in onclose
        };
        ws.onclose = () => {
          if (connectTimeout !== null) {
            window.clearTimeout(connectTimeout);
            connectTimeout = null;
          }
          ws = null;
          if (!disposed) {
            if (!opened) {
              connectSse();
            } else {
              scheduleReconnect(false);
            }
          }
        };
      } catch {
        connectSse();
      }
    };

    // Instant cross-tab & same-window BroadcastChannel sync
    let bc: BroadcastChannel | null = null;
    const onLocalHint = (msg: ClientRealtimeMessage) => {
      if (!disposed && msg?.type) {
        onReconnectRef.current?.();
      }
    };

    const handleWindowHint = (ev: Event) => {
      const customEv = ev as CustomEvent<ClientRealtimeMessage>;
      onLocalHint(customEv.detail);
    };
    window.addEventListener(LOCAL_WINDOW_EVENT, handleWindowHint);

    try {
      if (typeof BroadcastChannel !== 'undefined') {
        bc = new BroadcastChannel(LOCAL_CHANNEL_NAME);
        bc.onmessage = (ev) => {
          onLocalHint(ev.data as ClientRealtimeMessage);
        };
      }
    } catch {
      // Ignore BroadcastChannel restriction
    }

    // Immediate sync when user switches back to this tab or focuses the window
    const handleWakeSync = () => {
      if (!disposed && document.visibilityState !== 'hidden') {
        onReconnectRef.current?.();
      }
    };
    window.addEventListener('focus', handleWakeSync);
    document.addEventListener('visibilitychange', handleWakeSync);

    connectWs();

    return () => {
      disposed = true;
      window.removeEventListener(LOCAL_WINDOW_EVENT, handleWindowHint);
      window.removeEventListener('focus', handleWakeSync);
      document.removeEventListener('visibilitychange', handleWakeSync);
      if (bc) {
        bc.close();
      }
      if (connectTimeout !== null) {
        window.clearTimeout(connectTimeout);
      }
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      if (ws) {
        ws.onclose = null;
        ws.close();
      }
      if (sse) {
        sse.close();
      }
    };
  }, [channel, token, tableNumber, enabled]);
}
