import Peer, { type DataConnection, type PeerOptions } from 'peerjs';
import { NET, PEER_ID_PREFIX } from '../../config/net';
import type { Link } from '../link';
import { dataChannelLink, whenOpen } from '../webrtc/WebRTCTransport';
import { JoinError, type HostHandle, type SignalingProvider, type SignalingStatus } from './SignalingProvider';

const RECONNECT_MS = 3000;

/**
 * Signaling through a PeerJS broker (the free public PeerJS cloud by default, or your own
 * PeerServer via VITE_PEER_HOST/PORT/PATH/SECURE). The broker only relays the handshake; PeerJS
 * is used purely to set up the RTCPeerConnection — all game traffic goes over the raw
 * RTCDataChannel wrapped by our own transport.
 */
export class PeerJsSignaling implements SignalingProvider {
  readonly name = 'peerjs';

  private options(): PeerOptions {
    const env = import.meta.env;
    const o: PeerOptions = { debug: 0 };
    if (env.VITE_PEER_HOST) {
      o.host = env.VITE_PEER_HOST;
      o.port = Number(env.VITE_PEER_PORT ?? 443);
      o.path = env.VITE_PEER_PATH ?? '/';
      o.secure = (env.VITE_PEER_SECURE ?? 'true') !== 'false';
    }
    return o;
  }

  private adopt(conn: DataConnection, onGone?: () => void): Link {
    return dataChannelLink(conn.dataChannel, conn.peerConnection, onGone);
  }

  host(code: string, onLink: (link: Link) => void, onStatus: (s: SignalingStatus) => void): Promise<HostHandle> {
    return new Promise((resolve, reject) => {
      onStatus('connecting');
      const peer = new Peer(PEER_ID_PREFIX + code, this.options());
      let ready = false;
      peer.on('open', () => {
        ready = true;
        onStatus('online');
        resolve({ close: () => peer.destroy() });
      });
      peer.on('connection', (conn) => {
        conn.on('open', () => onLink(this.adopt(conn)));
      });
      // Losing the broker doesn't end running games (WebRTC is direct); only new guests wait.
      peer.on('disconnected', () => {
        onStatus('offline');
        const retry = () => {
          if (peer.destroyed || !peer.disconnected) return;
          try {
            peer.reconnect();
          } catch {
            /* still down */
          }
          setTimeout(retry, RECONNECT_MS);
        };
        setTimeout(retry, RECONNECT_MS / 3);
      });
      peer.on('error', (err) => {
        if (ready) return;
        peer.destroy();
        onStatus('offline');
        reject(new JoinError(err.type === 'unavailable-id' ? 'codeTaken' : 'signalingFailed'));
      });
    });
  }

  join(code: string): Promise<Link> {
    return new Promise((resolve, reject) => {
      const peer = new Peer(this.options());
      let done = false;
      const fail = (code: JoinError['code']) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        peer.destroy();
        reject(new JoinError(code));
      };
      const timer = setTimeout(() => fail('timeout'), NET.connectTimeoutMs);
      peer.on('error', (err) => fail(err.type === 'peer-unavailable' ? 'roomNotFound' : 'signalingFailed'));
      peer.on('open', () => {
        const conn = peer.connect(PEER_ID_PREFIX + code, { reliable: true, serialization: 'raw' });
        conn.on('open', () => {
          if (done) return;
          void whenOpen(conn.dataChannel).then(() => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            // The broker socket is not needed any more once the channel is up.
            resolve(this.adopt(conn, () => peer.destroy()));
          });
        });
        conn.on('error', () => fail('signalingFailed'));
      });
    });
  }
}
