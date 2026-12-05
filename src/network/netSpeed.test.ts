import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../model/character';
import { createEmptySubspace, createNpcObject, createSpatialObject } from '../model/subspace';
import type { Kv, StoreName } from '../storage/db';
import type { PlayerState } from '../types/player';
import type { RoomMember } from '../types/room';
import type { NpcObject, SubspaceObject } from '../types/subspace';
import { defaultAccess } from './authority/access';
import { RoomAuthority, type AuthorityHooks } from './authority/RoomAuthority';
import type { AssetRepository } from './assetTransfer';
import { createLoopbackPair } from './link';
import { decodeMove, encodeMove, isMovePacket } from './moveCodec';
import { applyObjectPatch, objectPatch, type ServerMessage } from './protocol';
import { RoomCache } from './roomCache';
import { RoomClient } from './RoomClient';

class MemoryAssets implements AssetRepository {
  map = new Map<string, { mime: string; bytes: Uint8Array }>();
  async has(id: string) {
    return this.map.has(id);
  }
  async get(id: string) {
    return this.map.get(id) ?? null;
  }
  async put(id: string, mime: string, bytes: Uint8Array) {
    this.map.set(id, { mime, bytes });
  }
}

class TestKv implements Kv {
  readonly persistent = false;
  data = new Map<string, unknown>();
  async get<T>(store: StoreName, key: string) {
    return structuredClone(this.data.get(`${store}/${key}`)) as T | undefined;
  }
  async put<T>(store: StoreName, key: string, value: T) {
    this.data.set(`${store}/${key}`, structuredClone(value));
  }
  async delete(store: StoreName, key: string) {
    this.data.delete(`${store}/${key}`);
  }
  async keys(store: StoreName) {
    return [...this.data.keys()].filter((k) => k.startsWith(`${store}/`)).map((k) => k.slice(store.length + 1));
  }
}

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));
const OWNER: RoomMember = { id: 'u_owner', username: 'owner' };

const hooks: AuthorityHooks = {
  verifyPassword: async () => false,
  hashPassword: async (p) => p,
  resolveMembers: async () => [],
  claimHandle: async () => false,
};

function room(epoch: string | undefined) {
  const subspace = createEmptySubspace('test');
  subspace.objects = [createSpatialObject('box', 0, 0)];
  return new RoomAuthority({ room: { id: 's_test', handle: 'test_room', name: 'Test' }, subspace, assets: new MemoryAssets(), access: { ...defaultAccess(OWNER.id), access: 'public' }, hooks, cacheEpoch: epoch });
}

function connect(authority: RoomAuthority, member: RoomMember, cache?: { store: RoomCache; offered: Awaited<ReturnType<RoomCache['find']>> }) {
  const [a, c] = createLoopbackPair();
  authority.addPeer(a, member);
  const wire: (ServerMessage | 'move')[] = [];
  const client = new RoomClient(c, new MemoryAssets(), { playerId: member.id, token: null, room: 'test_room', password: null, character: createDefaultCharacter(member.username) }, createEmptySubspace('x'), { trusted: true, ...(cache ? { cache } : {}) });
  const handle = c.onMessage!;
  c.onMessage = (d) => {
    wire.push(typeof d === 'string' ? (JSON.parse(d) as ServerMessage) : 'move');
    handle(d);
  };
  client.join();
  return { client, wire };
}

describe('moves as bytes', () => {
  const s: PlayerState = { position: { x: 1.5, y: 0, z: -4250.25 }, velocity: { x: 0.5, y: -2, z: 0 }, facing: -1, motion: 'run', emote: 'wave', scale: 2, activity: 'type', over: 'o_chair', solo: true };

  it('reads back what was written, the player id only from the authority', () => {
    const plain = decodeMove(encodeMove(s));
    expect(plain).toEqual({ s });
    const relayed = decodeMove(encodeMove({ ...s, emote: null, scale: undefined, activity: undefined, over: undefined }, 'u_someone'));
    expect(relayed?.playerId).toBe('u_someone');
    expect(relayed?.s).toEqual({ position: s.position, velocity: s.velocity, facing: -1, motion: 'run', emote: null });
  });

  it('is never taken for an asset chunk, and refuses what is out of range or cut short', () => {
    const buf = encodeMove(s);
    expect(isMovePacket(buf)).toBe(true);
    // An asset chunk starts with a big-endian length of at most 2048: its first byte is 0.
    expect(isMovePacket(new Uint8Array(64).buffer)).toBe(false);
    expect(decodeMove(buf.slice(0, buf.byteLength - 1))).toBeNull();
    const far = encodeMove({ ...s, position: { x: 1e9, y: 0, z: 0 } });
    expect(decodeMove(far)).toBeNull();
    const bad = new Uint8Array(encodeMove(s));
    bad[3] = 250; // no such emote
    expect(decodeMove(bad.buffer)).toBeNull();
  });
});

describe('object patches', () => {
  it('sends only the fields that changed, one level into the NPC (not its whole brain)', () => {
    const npc = createNpcObject(createDefaultCharacter('n'), 0, 0);
    const moved: NpcObject = { ...npc, position: { ...npc.position, x: 3 }, npc: { ...npc.npc, live: { state: 'a', since: 1, phase: 'walk' } } };
    const msg = objectPatch(npc, moved, 7);
    expect(msg).toMatchObject({ type: 'OBJECT_PATCH', version: 7, id: npc.id });
    const set = (msg as Extract<ServerMessage, { type: 'OBJECT_PATCH' }>).set;
    expect(Object.keys(set).sort()).toEqual(['npc.live', 'position']);
    expect(applyObjectPatch(npc, set)).toEqual(moved);
    // A field taken away goes as `unset`.
    const stopped = { ...moved } as SubspaceObject;
    delete (stopped as { position?: unknown }).position;
    const gone = objectPatch(moved, stopped, 8) as Extract<ServerMessage, { type: 'OBJECT_PATCH' }>;
    expect(gone.unset).toEqual(['position']);
  });

  it('sends the whole object when most of it changed', () => {
    const box = createSpatialObject('box', 0, 0);
    expect(objectPatch(box, structuredClone(box), 2)).toBeNull();
  });
});

describe('a room kept in the browser', () => {
  it('is not sent again while it is current; a few ops behind, only those ops come', async () => {
    const authority = room('ep1');
    const store = new RoomCache(async () => new TestKv());
    const first = connect(authority, OWNER, { store, offered: null });
    await tick();
    expect(first.wire.find((m) => m !== 'move' && m.type === 'ROOM_STATE')).toMatchObject({ epoch: 'ep1', subspace: expect.any(Object) });
    first.client.close();
    await tick();

    // Back at once: nothing of the room comes but its version.
    const kept = await store.find('@test_room');
    expect(kept).toMatchObject({ epoch: 'ep1', id: 's_test', version: authority.state.version });
    const again = connect(authority, OWNER, { store, offered: kept });
    await tick();
    const state = again.wire.find((m) => m !== 'move' && m.type === 'ROOM_STATE') as Extract<ServerMessage, { type: 'ROOM_STATE' }>;
    expect(state.subspace).toBeUndefined();
    expect(again.client.state.subspace.objects).toEqual(authority.state.subspace.objects);
    again.client.close();
    await tick();

    // The room changed meanwhile: the copy plus the ops after it make the room as it is.
    const old = await store.find('s_test');
    const box = authority.state.subspace.objects[0]!;
    authority.commit({ op: 'objectUpdate', object: { ...box, name: 'renamed' } as SubspaceObject });
    authority.commit({ op: 'varSet', name: 'n', value: 3 });
    const late = connect(authority, OWNER, { store, offered: old });
    await tick();
    const lateState = late.wire.find((m) => m !== 'move' && m.type === 'ROOM_STATE') as Extract<ServerMessage, { type: 'ROOM_STATE' }>;
    expect(lateState.subspace).toBeUndefined();
    expect(late.client.state.version).toBe(authority.state.version);
    expect(late.client.state.subspace.objects).toEqual(authority.state.subspace.objects);
    expect(late.client.state.subspace.variables).toEqual({ n: 3 });
    late.client.close();
    authority.close();
  });

  it('is refused under another epoch (the server crashed since): the whole room comes', async () => {
    const before = room('ep1');
    const store = new RoomCache(async () => new TestKv());
    const first = connect(before, OWNER, { store, offered: null });
    await tick();
    first.client.close();
    await tick();
    before.close();
    const after = room('ep2');
    const back = connect(after, OWNER, { store, offered: await store.find('test_room') });
    await tick();
    const state = back.wire.find((m) => m !== 'move' && m.type === 'ROOM_STATE') as Extract<ServerMessage, { type: 'ROOM_STATE' }>;
    expect(state.subspace).toBeDefined();
    expect(state.epoch).toBe('ep2');
    back.client.close();
    after.close();
  });

  it('a P2P room (no epoch) offers nothing to keep', async () => {
    const authority = room(undefined);
    const store = new RoomCache(async () => new TestKv());
    const c = connect(authority, OWNER, { store, offered: null });
    await tick();
    expect(c.wire.find((m) => m !== 'move' && m.type === 'ROOM_STATE')).not.toHaveProperty('epoch');
    c.client.close();
    await tick();
    expect(await store.find('test_room')).toBeNull();
    authority.close();
  });
});
