import type {Request, Response} from 'express';

export type SyncScope = 'settings' | 'bh' | 'wifi' | 'pisonet' | 'all' | 'init';

let currentRevision = Date.now();
const sseClients = new Set<Response>();

export function getCurrentRevision(): number {
  return currentRevision;
}

export function getScopeFromPath(reqPath: string): SyncScope {
  if (reqPath.startsWith('/settings')) return 'settings';
  if (reqPath.startsWith('/bh')) return 'bh';
  if (reqPath.startsWith('/wifi')) return 'wifi';
  if (reqPath.startsWith('/pisonet')) return 'pisonet';
  return 'all';
}

export function broadcastDataChange(scope: SyncScope): number {
  currentRevision = Math.max(currentRevision + 1, Date.now());
  const payload = JSON.stringify({
    scope,
    revision: currentRevision,
    timestamp: new Date().toISOString(),
  });
  const frame = `event: sync\ndata: ${payload}\n\n`;

  for (const client of sseClients) {
    try {
      client.write(frame);
    } catch {
      sseClients.delete(client);
    }
  }
  return currentRevision;
}

export function attachSseClient(req: Request, res: Response): void {
  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const initPayload = JSON.stringify({
    scope: 'init',
    revision: currentRevision,
    timestamp: new Date().toISOString(),
  });
  res.write(`event: sync\ndata: ${initPayload}\n\n`);

  sseClients.add(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(heartbeat);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    sseClients.delete(res);
  });
}
