import { NET, PROTOCOL_VERSION } from '../../config/net';
import { pollDrain, type Link } from '../link';

/**
 * Optional Anti-void server (LAN over RadminVPN/Hamachi, or a VPS). Unlike P2P rooms, a room
 * hosted there keeps living without the creator's tab; the traffic goes over one WebSocket.
 */
export interface ServerInfo {
  app: 'anti-void';
  version: string;
  proto: number;
  rooms: number;
}

/** "192.168.1.5:8080", "http://x", "https://y/" → canonical http(s) origin. */
export function normalizeServerUrl(input: string): string | null {
  let text = input.trim();
  if (!text) return null;
  if (!/^https?:\/\//i.test(text)) text = `http://${text}`;
  try {
    const url = new URL(text);
    return url.origin;
  } catch {
    return null;
  }
}

export async function probeServer(origin: string, timeoutMs = 2500): Promise<ServerInfo | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(`${origin}/api/info`, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) return null;
    const info = (await res.json()) as Partial<ServerInfo>;
    return info.app === 'anti-void' && info.proto === PROTOCOL_VERSION ? (info as ServerInfo) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The page itself is served by an Anti-void server (typical for LAN play). */
export async function detectSameOriginServer(): Promise<string | null> {
  if (!/^https?:$/.test(location.protocol)) return null;
  return (await probeServer(location.origin, 1500)) ? location.origin : null;
}

export function connectServer(origin: string): Promise<Link> {
  const wsUrl = origin.replace(/^http/, 'ws') + '/ws';
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(wsUrl);
    socket.binaryType = 'arraybuffer';
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error('timeout'));
    }, NET.connectTimeoutMs);
    const link: Link & { closed: boolean } = {
      closed: false,
      get bufferedAmount() {
        return socket.bufferedAmount;
      },
      onMessage: null,
      onClose: null,
      send(data) {
        if (!link.closed && socket.readyState === WebSocket.OPEN) socket.send(data);
      },
      close() {
        if (link.closed) return;
        link.closed = true;
        socket.close();
        link.onClose?.();
      },
      drain: () => pollDrain(link),
    };
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(link);
    });
    socket.addEventListener('message', (e: MessageEvent<string | ArrayBuffer>) => link.onMessage?.(e.data));
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      if (!link.closed) {
        link.closed = true;
        link.onClose?.();
      }
      reject(new Error('closed'));
    });
  });
}
