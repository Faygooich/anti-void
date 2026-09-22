/** Networking constants. */
export const PROTOCOL_VERSION = 1;
export const PEER_ID_PREFIX = 'anti-void-v1-';
export const ROOM_CODE_PREFIX = 'AV-';
export const ROOM_CODE_LENGTH = 6;
/** No 0/O/1/I: codes are read aloud and typed by hand. 32 symbols → 5 bits each. */
export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';

export const NET = {
  moveSendHz: 12,
  /** Render remote Матии this far in the past so there are always two snapshots to blend. */
  interpolationDelayMs: 120,
  maxExtrapolationMs: 250,
  pingIntervalMs: 3000,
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
