import type { WebSocket } from 'ws';
import { pollDrain, type Link } from '../src/network/link';

/** Adapts a `ws` socket to the transport-agnostic Link used by the room authority. */
export function wsLink(socket: WebSocket): Link {
  const link: Link & { closed: boolean } = {
    closed: false,
    get bufferedAmount() {
      return socket.bufferedAmount;
    },
    onMessage: null,
    onClose: null,
    send(data) {
      if (link.closed || socket.readyState !== socket.OPEN) return;
      socket.send(data);
    },
    close() {
      if (link.closed) return;
      link.closed = true;
      socket.close();
      link.onClose?.();
    },
    drain: () => pollDrain(link),
  };
  socket.on('message', (raw, isBinary) => {
    if (link.closed) return;
    const buf = Array.isArray(raw) ? Buffer.concat(raw) : Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (isBinary) link.onMessage?.(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    else link.onMessage?.(buf.toString('utf8'));
  });
  const closed = () => {
    if (link.closed) return;
    link.closed = true;
    link.onClose?.();
  };
  socket.on('close', closed);
  socket.on('error', closed);
  return link;
}
