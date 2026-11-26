import { NET } from '../config/net';
import { createMusic, createSurfaces } from '../model/subspace';
import { createAmbience } from '../model/ambience';
import type { SubspaceData } from '../types/subspace';
import { Store } from '../utils/emitter';
import type { AssetRepository } from './assetTransfer';
import type { Link } from './link';
import type { ErrorCode } from './protocol';
import { RoomClient, type Hello, type RoomClientOptions } from './RoomClient';
import type { JoinErrorCode, SignalingStatus } from './signaling/SignalingProvider';

export type SessionKind = 'p2p' | 'server';

export class RoomJoinError extends Error {
  constructor(readonly code: ErrorCode | JoinErrorCode | 'unreachable' | 'timeout') {
    super(code);
  }
}

export interface ManualInvite {
  text: string;
  accept(answer: string): Promise<void>;
  cancel(): void;
}

/** One live room connection, whatever the transport. */
export class NetworkSession {
  /** P2P host only: whether guests can currently find the room by its @id. */
  readonly signaling = new Store<SignalingStatus | 'none'>('none');
  /** P2P host only: a copy-paste invitation for when the signaling broker is unreachable. */
  createManualInvite: (() => Promise<ManualInvite>) | null = null;
  private readonly closers: (() => void)[] = [];

  constructor(
    readonly kind: SessionKind,
    readonly client: RoomClient,
    readonly serverUrl: string | null,
  ) {}

  onClose(fn: () => void): void {
    this.closers.push(fn);
  }

  close(): void {
    this.client.close();
    for (const fn of this.closers.splice(0)) fn();
  }
}

/** Waits for the first ROOM_STATE, or fails on an ERROR / closed link / timeout. */
function whenReady(client: RoomClient): Promise<void> {
  return new Promise((resolve, reject) => {
    const cleanup: (() => void)[] = [];
    const done = (err?: RoomJoinError) => {
      clearTimeout(timer);
      for (const c of cleanup) c();
      if (err) reject(err);
      else resolve();
    };
    const timer = setTimeout(() => done(new RoomJoinError('timeout')), NET.connectTimeoutMs);
    cleanup.push(
      client.events.on('ready', () => done()),
      client.events.on('error', (code) => done(new RoomJoinError(code))),
      client.events.on('closed', () => done(new RoomJoinError('unreachable'))),
    );
  });
}

/** Says HELLO over an open link and resolves once the room's snapshot arrived. */
export async function joinOverLink(link: Link, assets: AssetRepository, hello: Hello, kind: SessionKind, serverUrl: string | null, options: RoomClientOptions = {}): Promise<NetworkSession> {
  const client = new RoomClient(link, assets, hello, emptyPlaceholder(), options);
  const ready = whenReady(client);
  client.join();
  try {
    await ready;
  } catch (err) {
    client.close();
    throw err;
  }
  return new NetworkSession(kind, client, serverUrl);
}

function emptyPlaceholder(): SubspaceData {
  const now = new Date(0).toISOString();
  return { id: 'pending', name: '', createdAt: now, modifiedAt: now, room: { width: 12, depth: 12, height: 4.5 }, objects: [], variables: {}, spawn: { x: 0, y: 0 }, music: createMusic(), surfaces: createSurfaces(), ambience: createAmbience() };
}
