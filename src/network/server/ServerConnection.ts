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

/**
 * The page itself is served by an Anti-void server (anti-void.ru, LAN play). The wait is generous:
 * on a slow phone link 1.5 s was not enough and the game said there was no server.
 */
export async function detectSameOriginServer(): Promise<string | null> {
  if (!/^https?:$/.test(location.protocol)) return null;
  return (await probeServer(location.origin, 5000)) ? location.origin : null;
}

/**
 * WebSocket → Link. A class, not an object literal: Rollup took the literal's `onClose: null` for
 * a constant and dropped the `onClose?.()` calls from the production bundle, so a lost server
 * went unnoticed. It does not guess instance fields like that.
 */
class SocketLink implements Link {
  closed = false;
  onMessage: Link['onMessage'] = null;
  onClose: Link['onClose'] = null;

  constructor(private readonly socket: WebSocket) {
    socket.addEventListener('message', (e: MessageEvent<string | ArrayBuffer>) => this.onMessage?.(e.data));
    socket.addEventListener('close', () => this.gone());
  }

  get bufferedAmount(): number {
    return this.socket.bufferedAmount;
  }

  send(data: string | ArrayBuffer): void {
    if (!this.closed && this.socket.readyState === WebSocket.OPEN) this.socket.send(data);
  }

  close(): void {
    if (this.closed) return;
    this.socket.close();
    this.gone();
  }

  drain(): Promise<void> {
    return pollDrain(this);
  }

  private gone(): void {
    if (this.closed) return;
    this.closed = true;
    this.onClose?.();
  }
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
    const link = new SocketLink(socket);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(link);
    });
    socket.addEventListener('close', () => {
      clearTimeout(timer);
      reject(new Error('closed'));
    });
  });
}
