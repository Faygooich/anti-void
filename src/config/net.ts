/** Networking constants. */
export const PROTOCOL_VERSION = 11;
/** GitHub Pages build: a hosted subspace registers at the PeerJS broker as prefix + @handle. */
export const PEER_ID_PREFIX = 'anti-void-v2-';

export const NET = {
  moveSendHz: 12,
  /** Render remote Матии this far in the past so there are always two snapshots to blend. */
  interpolationDelayMs: 120,
  maxExtrapolationMs: 250,
  pingIntervalMs: 3000,
  /**
   * A player silent this long (no PING, no anything — a phone that lost the network) is dropped.
   * Generous: a tab hidden for a while may have its 3 s PING timer throttled to once a minute.
   */
  peerTimeoutMs: 75_000,
  /** A connection that has not said HELLO this long after opening is closed. */
  helloTimeoutMs: 15_000,
  /** How often the authority looks for silent connections. */
  idleSweepMs: 5000,
  /** After asking for a full snapshot, wait this long for it before asking again. */
  resyncRetryMs: 5000,
  connectTimeoutMs: 15000,
  chunkSize: 16 * 1024,
  /** Pause sending asset chunks while the channel buffer is above this. */
  highWaterMark: 1024 * 1024,
  lowWaterMark: 256 * 1024,
  maxMessageBytes: 4 * 1024 * 1024,
  maxPlayers: 12,
  /** Invalid messages tolerated from one peer before it is dropped. */
  maxStrikes: 20,
} as const;

/** STUN only: the manual fallback needs no server of ours. */
export const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];
