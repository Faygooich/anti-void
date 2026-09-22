import { NET } from '../config/net';
import type { SubspaceData } from '../types/subspace';
import { Store } from '../utils/emitter';
import { generateRoomCode } from '../utils/random';
import type { AssetRepository } from './assetTransfer';
import { RoomAuthority } from './authority/RoomAuthority';
import { createLoopbackPair, type Link } from './link';
import type { ErrorCode } from './protocol';
import { RoomClient, type Hello } from './RoomClient';
import { connectServer } from './server/ServerConnection';
import { createManualInvite } from './signaling/ManualSignaling';
import { JoinError, type HostHandle, type SignalingProvider, type SignalingStatus } from './signaling/SignalingProvider';

export type SessionKind = 'p2p' | 'server';
export type SessionRole = 'owner' | 'guest';

export class RoomJoinError extends Error {
  constructor(readonly code: ErrorCode | JoinError['code'] | 'unreachable') {
    super(code);
  }
}

export interface SessionOptions {
  hello: Omit<Hello, 'code' | 'ownerToken'>;
  assets: AssetRepository;
}

/** One live room connection, whatever the topology. */
export class NetworkSession {
  readonly code: Store<string>;
  readonly signaling = new Store<SignalingStatus | 'none'>('none');
  ownerToken: string | null = null;
  private hostHandle: HostHandle | null = null;

  constructor(
    readonly kind: SessionKind,
    readonly role: SessionRole,
    readonly client: RoomClient,
    code: string,
    readonly authority: RoomAuthority | null,
    readonly serverUrl: string | null,
  ) {
    this.code = new Store(code);
  }

  /** P2P owner: a copy-paste invitation for a guest when no signaling broker is reachable. */
  async createManualInvite(): Promise<{ text: string; accept(answer: string): Promise<void>; cancel(): void }> {
    const authority = this.authority;
    if (!authority) throw new Error('only the P2P owner can invite manually');
    const invite = await createManualInvite();
    return {
      text: invite.text,
      accept: async (answer) => authority.addPeer(await invite.accept(answer), { canEdit: false }),
      cancel: invite.cancel,
    };
  }

  attachHost(handle: HostHandle): void {
    this.hostHandle = handle;
  }

  close(): void {
    this.hostHandle?.close();
    this.client.close();
    this.authority?.close();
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

/**
 * Creates and joins rooms. Topologies:
 *  - P2P owner: the RoomAuthority runs in this tab; the owner's own client talks to it over an
 *    in-memory loopback link; guests arrive over WebRTC (automatic signaling or manual).
 *  - P2P guest: a WebRTC data channel to the owner's tab.
 *  - Server owner/guest: one WebSocket to an Anti-void server where the authority lives.
 */
export const RoomManager = {
  async hostP2P(subspace: SubspaceData, opts: SessionOptions, signaling: SignalingProvider, presetCode?: string): Promise<NetworkSession> {
    // A code shown to the user before the room went live is kept; otherwise a fresh one.
    const code = presetCode ?? generateRoomCode();
    const authority = new RoomAuthority({ code, subspace, assets: opts.assets });
    const [authoritySide, clientSide] = createLoopbackPair();
    authority.addPeer(authoritySide, { canEdit: true });
    const client = new RoomClient(clientSide, opts.assets, { ...opts.hello, code, ownerToken: null }, subspace);
    const session = new NetworkSession('p2p', 'owner', client, code, authority, null);
    const ready = whenReady(client);
    client.join();
    await ready;
    // Signaling runs in the background: the room is already playable without it.
    void RoomManager.announce(session, authority, signaling, code);
    return session;
  },

  async announce(session: NetworkSession, authority: RoomAuthority, signaling: SignalingProvider, code: string, attempt = 0): Promise<void> {
    try {
      const handle = await signaling.host(
        code,
        (link) => authority.addPeer(link, { canEdit: false }),
        (s) => session.signaling.set(s),
      );
      session.attachHost(handle);
    } catch (err) {
      // A fresh code on the (astronomically rare) collision; otherwise stay offline-but-playable.
      if (err instanceof JoinError && err.code === 'codeTaken' && attempt < 3) {
        const next = generateRoomCode();
        session.code.set(next);
        return RoomManager.announce(session, authority, signaling, next, attempt + 1);
      }
      session.signaling.set('offline');
    }
  },

  async joinP2P(code: string, opts: SessionOptions, signaling: SignalingProvider): Promise<NetworkSession> {
    let link: Link;
    try {
      link = await signaling.join(code);
    } catch (err) {
      throw new RoomJoinError(err instanceof JoinError ? err.code : 'signalingFailed');
    }
    return RoomManager.joinOverLink(link, code, opts, 'p2p', null);
  },

  async joinOverLink(link: Link, code: string, opts: SessionOptions, kind: SessionKind, serverUrl: string | null, ownerToken: string | null = null): Promise<NetworkSession> {
    const placeholder = emptyPlaceholder();
    const client = new RoomClient(link, opts.assets, { ...opts.hello, code, ownerToken }, placeholder);
    const ready = whenReady(client);
    client.join();
    await ready;
    const session = new NetworkSession(kind, client.canEdit ? 'owner' : 'guest', client, client.code || code, null, serverUrl);
    session.ownerToken = ownerToken;
    return session;
  },

  async hostServer(serverUrl: string, subspace: SubspaceData, opts: SessionOptions): Promise<NetworkSession> {
    const link = await connectServer(serverUrl).catch(() => {
      throw new RoomJoinError('unreachable');
    });
    const client = new RoomClient(link, opts.assets, { ...opts.hello, code: null, ownerToken: null }, subspace);
    let token: string | null = null;
    const off = client.events.on('created', (c) => {
      token = c.ownerToken;
    });
    const ready = whenReady(client);
    client.createOnServer(subspace, null);
    await ready;
    off();
    const session = new NetworkSession('server', 'owner', client, client.code, null, serverUrl);
    session.ownerToken = token;
    return session;
  },

  async joinServer(serverUrl: string, code: string, opts: SessionOptions, ownerToken: string | null): Promise<NetworkSession> {
    const link = await connectServer(serverUrl).catch(() => {
      throw new RoomJoinError('unreachable');
    });
    return RoomManager.joinOverLink(link, code, opts, 'server', serverUrl, ownerToken);
  },
};

function emptyPlaceholder(): SubspaceData {
  const now = new Date(0).toISOString();
  return { id: 'pending', name: '', createdAt: now, modifiedAt: now, room: { width: 12, depth: 12, height: 4.5 }, objects: [], variables: {}, spawn: { x: 0, y: 0 } };
}
