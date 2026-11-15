/**
 * What the WebSocket router checks before it knows who is on the other end: how many connections
 * one address holds, and that the first frame is small enough to be worth reading.
 */
import { NET } from '../src/config/net';

/** Connections one address (an IPv6 /64) may hold at once: a family or a class behind one router fits many times over. */
export const WS_PER_ADDRESS = 40;

/** Counts open connections per address. */
export class ConnectionCounter {
  private readonly open = new Map<string, number>();

  constructor(private readonly max = WS_PER_ADDRESS) {}

  /** Takes a place for the address; false when it has none left (the connection is to be closed). */
  take(key: string): boolean {
    const n = this.open.get(key) ?? 0;
    if (n >= this.max) return false;
    this.open.set(key, n + 1);
    return true;
  }

  release(key: string): void {
    const n = (this.open.get(key) ?? 0) - 1;
    if (n > 0) this.open.set(key, n);
    else this.open.delete(key);
  }
}

/** The first frame is a HELLO: text, and no longer than any message a room takes. Anything else is not parsed at all. */
export function helloFrameOk(data: string | ArrayBuffer): data is string {
  return typeof data === 'string' && data.length <= NET.maxMessageBytes;
}
