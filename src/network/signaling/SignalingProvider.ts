import type { Link } from '../link';

export type SignalingStatus = 'connecting' | 'online' | 'offline';

export interface HostHandle {
  close(): void;
}

/** Why joining failed — mapped to calm messages by the UI. */
export type JoinErrorCode = 'roomNotFound' | 'timeout' | 'signalingFailed' | 'codeTaken';

export class JoinError extends Error {
  constructor(readonly code: JoinErrorCode) {
    super(code);
  }
}

/**
 * Automatic signaling: a room code → a WebRTC data channel. The provider only brokers the
 * offer/answer/ICE exchange; it never sees characters, subspaces or images — those flow over the
 * data channel it returns. Swap the implementation to change the broker (PeerJS cloud, an own
 * PeerServer, a WebSocket relay…); manual copy-paste signaling needs no provider at all.
 */
export interface SignalingProvider {
  readonly name: string;
  /** Claim `code` and hand every incoming guest's data channel to `onLink`. */
  host(code: string, onLink: (link: Link) => void, onStatus: (status: SignalingStatus) => void): Promise<HostHandle>;
  /** Connect to the room announced under `code`. */
  join(code: string): Promise<Link>;
}
