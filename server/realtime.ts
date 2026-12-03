import type http from 'node:http';
import type { Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import { verifyStaffToken } from './auth.ts';
import type { StaffRole } from '../src/types.ts';

export type RealtimeEventType =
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

export interface RealtimeEvent {
  type: RealtimeEventType;
  tableNumber?: number;
  payload?: Record<string, unknown>;
  timestamp?: string;
}

interface ClientMeta {
  channel: 'staff' | 'public';
  role?: StaffRole;
  tableNumber?: number;
}

const PUBLIC_SAFE_EVENTS = new Set<RealtimeEventType>([
  'order:created',
  'order:updated',
  'bill:created',
  'bill:updated',
  'table:updated',
  'menu:updated',
  'data:deleted',
]);

export class RealtimeHub {
  private wss: WebSocketServer;
  private wsClients = new Map<WebSocket, ClientMeta>();
  private sseClients = new Map<Response, ClientMeta>();
  private heartbeatTimer: NodeJS.Timeout;

  constructor(httpServer: http.Server) {
    this.wss = new WebSocketServer({ noServer: true });

    httpServer.on('upgrade', (req, socket, head) => {
      const host = req.headers.host || 'localhost';
      let url: URL;
      try {
        url = new URL(req.url || '/', `http://${host}`);
      } catch {
        return;
      }
      if (url.pathname !== '/ws') {
        return;
      }

      const requestedChannel = url.searchParams.get('channel') === 'staff' ? 'staff' : 'public';
      const token = url.searchParams.get('token') || '';
      const tableParam = Number(url.searchParams.get('table'));
      const tableNumber = Number.isInteger(tableParam) && tableParam >= 1 && tableParam <= 12 ? tableParam : undefined;

      let meta: ClientMeta = { channel: 'public', tableNumber };
      if (requestedChannel === 'staff') {
        const verified = token ? verifyStaffToken(token) : null;
        if (!verified) {
          socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
          socket.destroy();
          return;
        }
        meta = { channel: 'staff', role: verified.role };
      }

      this.wss.handleUpgrade(req, socket, head, (ws) => {
        this.wsClients.set(ws, meta);
        ws.on('close', () => {
          this.wsClients.delete(ws);
        });
        ws.on('error', () => {
          this.wsClients.delete(ws);
        });
        ws.send(
          JSON.stringify({
            type: 'connected',
            channel: meta.channel,
            timestamp: new Date().toISOString(),
          })
        );
      });
    });

    this.heartbeatTimer = setInterval(() => {
      for (const [ws] of this.wsClients) {
        if (ws.readyState === WebSocket.OPEN) {
          try {
            ws.ping();
          } catch {
            this.wsClients.delete(ws);
          }
        }
      }
      for (const [res] of this.sseClients) {
        try {
          res.write(': keepalive\n\n');
        } catch {
          this.sseClients.delete(res);
        }
      }
    }, 25000);
    this.heartbeatTimer.unref();
  }

  registerSseClient(req: Request, res: Response): void {
    const requestedChannel = req.query.channel === 'staff' ? 'staff' : 'public';
    const headerAuth = req.headers.authorization;
    const bearerToken =
      typeof headerAuth === 'string' && headerAuth.startsWith('Bearer ')
        ? headerAuth.slice(7).trim()
        : '';
    const token = typeof req.query.token === 'string' ? req.query.token : bearerToken;
    const tableParam = Number(req.query.table);
    const tableNumber = Number.isInteger(tableParam) && tableParam >= 1 && tableParam <= 12 ? tableParam : undefined;

    let meta: ClientMeta = { channel: 'public', tableNumber };
    if (requestedChannel === 'staff') {
      const verified = token ? verifyStaffToken(token) : null;
      if (!verified) {
        res.status(401).json({ error: 'Authentication required for live staff stream.' });
        return;
      }
      meta = { channel: 'staff', role: verified.role };
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    this.sseClients.set(res, meta);
    res.write(
      `data: ${JSON.stringify({
        type: 'connected',
        channel: meta.channel,
        timestamp: new Date().toISOString(),
      })}\n\n`
    );

    req.on('close', () => {
      this.sseClients.delete(res);
    });
  }

  private formatForClient(event: RealtimeEvent, meta: ClientMeta): string | null {
    const ts = event.timestamp ?? new Date().toISOString();
    if (meta.channel === 'staff') {
      return JSON.stringify({
        type: event.type,
        tableNumber: event.tableNumber,
        payload: event.payload,
        timestamp: ts,
      });
    }

    if (!PUBLIC_SAFE_EVENTS.has(event.type)) {
      return null;
    }

    if (
      meta.tableNumber !== undefined &&
      event.tableNumber !== undefined &&
      event.tableNumber !== meta.tableNumber &&
      event.type !== 'menu:updated'
    ) {
      return null;
    }

    return JSON.stringify({
      type: event.type,
      tableNumber: event.tableNumber,
      timestamp: ts,
    });
  }

  broadcast(event: RealtimeEvent): void {
    const normalized: RealtimeEvent = {
      ...event,
      timestamp: event.timestamp ?? new Date().toISOString(),
    };

    for (const [ws, meta] of this.wsClients) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const body = this.formatForClient(normalized, meta);
      if (!body) continue;
      try {
        ws.send(body);
      } catch {
        this.wsClients.delete(ws);
      }
    }

    for (const [res, meta] of this.sseClients) {
      const body = this.formatForClient(normalized, meta);
      if (!body) continue;
      try {
        res.write(`data: ${body}\n\n`);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }
}
