import { NET } from '../config/net';

/**
 * One reliable, ordered, bidirectional message pipe between a client and a room authority.
 * Implemented by a WebRTC DataChannel, a WebSocket, or an in-memory loopback — the room code
 * above it never knows which.
 */
export interface Link {
  send(data: string | ArrayBuffer): void;
  readonly bufferedAmount: number;
  onMessage: ((data: string | ArrayBuffer) => void) | null;
  onClose: (() => void) | null;
  close(): void;
  readonly closed: boolean;
  /** Resolves when the outgoing buffer is below the low-water mark (flow control for assets). */
  drain(): Promise<void>;
}

/** Polling drain helper for transports without a buffered-amount-low event. */
export function pollDrain(link: Pick<Link, 'bufferedAmount' | 'closed'>): Promise<void> {
  return new Promise((resolve) => {
    const check = () => {
      if (link.closed || link.bufferedAmount <= NET.lowWaterMark) resolve();
      else setTimeout(check, 20);
    };
    check();
  });
}

/**
 * Two links wired to each other in memory. The host's own client talks to the authority in its
 * tab through this, so the host follows exactly the same code path as a remote guest.
 */
export function createLoopbackPair(): [Link, Link] {
  type LoopLink = { -readonly [K in keyof Link]: Link[K] } & { peer: Link | null };
  const make = (): LoopLink => ({
    peer: null,
    closed: false,
    bufferedAmount: 0,
    onMessage: null,
    onClose: null,
    send(data) {
      if (this.closed) return;
      const target = this.peer;
      // Asynchronous delivery, like a real network: no re-entrancy surprises.
      queueMicrotask(() => {
        if (target && !target.closed) target.onMessage?.(data);
      });
    },
    close() {
      if (this.closed) return;
      this.closed = true;
      this.onClose?.();
      const other = this.peer;
      if (other && !other.closed) other.close();
    },
    drain: () => Promise.resolve(),
  });
  const a = make();
  const b = make();
  a.peer = b;
  b.peer = a;
  return [a, b];
}
