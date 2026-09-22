import { NET } from '../../config/net';
import type { Link } from '../link';

/**
 * Text messages above this size are split: DataChannel message limits differ between browsers
 * (Firefox ↔ Chromium interop is safe around 64 KiB), while an initial room snapshot can be larger.
 */
const FRAGMENT_CHARS = 16 * 1024;
const FRAGMENT_MARK = '\u0001';

/**
 * WebRTC DataChannel → Link. Game data flows directly between the two browsers; signaling
 * (however it happened) is no longer involved once this exists.
 */
export function dataChannelLink(channel: RTCDataChannel, pc: RTCPeerConnection | null, onGone?: () => void): Link {
  channel.binaryType = 'arraybuffer';
  channel.bufferedAmountLowThreshold = NET.lowWaterMark;
  let fragSeq = 0;
  const partial = new Map<string, string[]>();

  const link: Link & { closed: boolean } = {
    closed: false,
    get bufferedAmount() {
      return channel.bufferedAmount;
    },
    onMessage: null,
    onClose: null,
    send(data) {
      if (link.closed || channel.readyState !== 'open') return;
      if (typeof data === 'string' && data.length > FRAGMENT_CHARS) {
        const id = (fragSeq++).toString(36);
        const total = Math.ceil(data.length / FRAGMENT_CHARS);
        for (let i = 0; i < total; i++) channel.send(`${FRAGMENT_MARK}${id}:${i}:${total}:${data.slice(i * FRAGMENT_CHARS, (i + 1) * FRAGMENT_CHARS)}`);
        return;
      }
      channel.send(data as string & ArrayBuffer);
    },
    close() {
      if (link.closed) return;
      link.closed = true;
      try {
        channel.close();
        pc?.close();
      } catch {
        /* already gone */
      }
      link.onClose?.();
      onGone?.();
    },
    drain() {
      return new Promise<void>((resolve) => {
        if (link.closed || channel.bufferedAmount <= NET.lowWaterMark) return resolve();
        const done = () => {
          channel.removeEventListener('bufferedamountlow', done);
          channel.removeEventListener('close', done);
          resolve();
        };
        channel.addEventListener('bufferedamountlow', done);
        channel.addEventListener('close', done);
      });
    },
  };

  channel.addEventListener('message', (e: MessageEvent<string | ArrayBuffer>) => {
    if (link.closed) return;
    const data = e.data;
    if (typeof data === 'string' && data.startsWith(FRAGMENT_MARK)) {
      // The first character is the fragment mark (checked above).
      const m = /^.([0-9a-z]+):(\d+):(\d+):/.exec(data);
      if (!m) return;
      const [head, id, idx, tot] = m as unknown as [string, string, string, string];
      const total = Number(tot);
      if (total > 512) return;
      let parts = partial.get(id);
      if (!parts) partial.set(id, (parts = new Array<string>(total)));
      parts[Number(idx)] = data.slice(head.length);
      if (parts.filter((p) => p !== undefined).length === total) {
        partial.delete(id);
        link.onMessage?.(parts.join(''));
      }
      return;
    }
    link.onMessage?.(data);
  });
  const gone = () => {
    if (link.closed) return;
    link.closed = true;
    link.onClose?.();
    onGone?.();
  };
  channel.addEventListener('close', gone);
  channel.addEventListener('error', gone);
  // A channel whose ICE dies can linger without 'close' — watch the connection too.
  pc?.addEventListener('iceconnectionstatechange', () => {
    if (pc.iceConnectionState === 'failed' || pc.iceConnectionState === 'closed') gone();
  });
  return link;
}

/** Resolves when a data channel is open (or rejects on close/timeout). */
export function whenOpen(channel: RTCDataChannel, timeoutMs: number = NET.connectTimeoutMs): Promise<void> {
  if (channel.readyState === 'open') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
    channel.addEventListener('open', () => {
      clearTimeout(timer);
      resolve();
    });
    channel.addEventListener('close', () => {
      clearTimeout(timer);
      reject(new Error('closed'));
    });
  });
}
