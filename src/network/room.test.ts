import { describe, expect, it, vi } from 'vitest';
import { NET, PROTOCOL_VERSION } from '../config/net';
import { createDefaultCharacter } from '../model/character';
import { createAmbience } from '../model/ambience';
import { BUILTIN_PROFILES } from '../model/profiles';
import { subspaceSchema } from '../model/schemas';
import { createBlinkieObject, createEmptySubspace, createNpcObject, createSpatialObject } from '../model/subspace';
import type { InteractionRule, VarValue } from '../types/interaction';
import type { PlayerState } from '../types/player';
import type { ChatMessage, GuestbookEntry, RoomMember } from '../types/room';
import type { MusicTrack, NpcObject, SpatialObject, SubspaceData, SubspaceObject } from '../types/subspace';
import { pathAt } from '../model/path';
import { createNpcState } from '../model/npc';
import { sha256Hex } from '../utils/hash';
import { defaultAccess, type AccessRecord } from './authority/access';
import type { AuthorityHooks } from './authority/RoomAuthority';
import { RoomAuthority } from './authority/RoomAuthority';
import type { AssetRepository } from './assetTransfer';
import { createLoopbackPair } from './link';
import { opMessage, type ClientMessage, type PlayerSnapshot, type ServerMessage } from './protocol';
import { decodeMove } from './moveCodec';
import { RoomClient } from './RoomClient';
import type { ThingObject } from '../types/subspace';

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

const tick = (ms = 30) => new Promise((r) => setTimeout(r, ms));

const OWNER: RoomMember = { id: 'u_owner', username: 'owner' };
const known: RoomMember[] = [OWNER, { id: 'u_guest', username: 'guest' }, { id: 'u_other', username: 'other' }];

function memoryGuestbook() {
  const entries: GuestbookEntry[] = [];
  return {
    entries,
    list: async (limit: number) => entries.slice(0, limit),
    get: async (id: string) => entries.find((e) => e.id === id) ?? null,
    add: async (e: GuestbookEntry) => void entries.unshift(e),
    remove: async (id: string) => void entries.splice(entries.findIndex((e) => e.id === id), 1),
    lastPostAt: async (authorId: string) => {
      const e = entries.find((x) => x.authorId === authorId);
      return e ? Date.parse(e.createdAt) : null;
    },
  };
}

/** Remembered player variables, shared by every room of a test (like the database). */
const rememberedVars = new Map<string, Record<string, VarValue>>();
const memoryPlayerVars = {
  load: async (id: string) => ({ ...(rememberedVars.get(id) ?? {}) }),
  save: (id: string, name: string, value: VarValue | null) => {
    const mine = { ...(rememberedVars.get(id) ?? {}) };
    if (value === null) delete mine[name];
    else mine[name] = value;
    rememberedVars.set(id, mine);
  },
  reset: (name: string) => {
    for (const vars of rememberedVars.values()) delete vars[name];
  },
};

function hooks(saved: { access?: AccessRecord } = {}): AuthorityHooks {
  return {
    guestbook: memoryGuestbook(),
    verifyPassword: async (p, h) => h === `hash:${p}`,
    hashPassword: async (p) => `hash:${p}`,
    resolveMembers: async (names) => known.filter((m) => names.includes(m.username) || names.includes(m.id)),
    claimHandle: async (h) => h !== 'taken_handle',
    onAccessChanged: (a) => (saved.access = structuredClone(a)),
    playerVars: memoryPlayerVars,
  };
}

function room(access: AccessRecord = defaultAccess(OWNER.id), saved: { access?: AccessRecord } = {}, opts: { now?: () => number; subspace?: SubspaceData } = {}) {
  const assets = new MemoryAssets();
  const authority = new RoomAuthority({ room: { id: 's_test', handle: 'test_room', name: 'Test' }, subspace: opts.subspace ?? createEmptySubspace('test'), assets, access, hooks: hooks(saved), now: opts.now });
  return { authority, assets };
}

/** A hand-driven peer: sends exactly what the test says (no PINGs), records what comes back. */
function rawPeer(authority: RoomAuthority, member: RoomMember | null) {
  const [a, c] = createLoopbackPair();
  authority.addPeer(a, member);
  const received: ServerMessage[] = [];
  c.onMessage = (d) => {
    if (typeof d === 'string') received.push(JSON.parse(d) as ServerMessage);
    else {
      // Moves travel as bytes (moveCodec): kept here as the message they stand for.
      const move = decodeMove(d);
      if (move?.playerId) received.push({ type: 'PLAYER_MOVE', playerId: move.playerId, s: move.s });
    }
  };
  const send = (msg: ClientMessage) => c.send(JSON.stringify(msg));
  const hello = () => send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: 'raw', token: null, room: 'test_room', password: null, character: createDefaultCharacter(member?.username ?? 'raw') });
  return { link: c, received, send, hello };
}

/** A client over a loopback link; `member` = an identity the host vouches for (like a server account). */
function connect(authority: RoomAuthority, member: RoomMember | null, opts: { secret?: string; password?: string | null; name?: string; assets?: AssetRepository } = {}) {
  const [a, c] = createLoopbackPair();
  authority.addPeer(a, member);
  const client = new RoomClient(c, opts.assets ?? new MemoryAssets(), { playerId: opts.secret ?? 'secret', token: null, room: 'test_room', password: opts.password ?? null, character: createDefaultCharacter(opts.name ?? member?.username ?? 'P2P') }, createEmptySubspace('x'));
  const errors: string[] = [];
  const kicked: string[] = [];
  client.events.on('error', (e) => errors.push(e));
  client.events.on('kicked', (k) => kicked.push(k));
  client.join();
  return { client, errors, kicked };
}

describe('room authority over loopback links', () => {
  it('takes room files over HTTP first and asks the room only for what HTTP had not', async () => {
    const http = new Uint8Array(30_000).map((_, i) => i % 199);
    const linkOnly = new Uint8Array(30_000).map((_, i) => i % 197);
    const [httpId, linkId] = await Promise.all([sha256Hex(http), sha256Hex(linkOnly)]);
    const subspace = createEmptySubspace('test');
    for (const [name, id] of [['http', httpId], ['link', linkId]] as const) {
      const obj = createSpatialObject(name, 0, 0);
      obj.sprite.assetId = id;
      subspace.objects.push(obj);
    }
    const { authority, assets: roomAssets } = room(defaultAccess(OWNER.id), {}, { subspace });
    await roomAssets.put(httpId, 'image/png', http);
    await roomAssets.put(linkId, 'image/png', linkOnly);
    // The browser's store: the server's HTTP gives one file, the other one isn't there yet.
    class HttpAssets extends MemoryAssets {
      async download(id: string) {
        if (id !== httpId) return false;
        await this.put(id, 'image/png', http);
        return true;
      }
    }
    const mine = new HttpAssets();
    const [a, c] = createLoopbackPair();
    authority.addPeer(a, known[1]!);
    const asked: string[] = [];
    const send = c.send.bind(c);
    c.send = (d) => {
      if (typeof d === 'string' && d.includes('"ASSET_REQUEST"')) asked.push(...(JSON.parse(d) as { ids: string[] }).ids);
      send(d);
    };
    const client = new RoomClient(c, mine, { playerId: 'x', token: null, room: 'test_room', password: null, character: createDefaultCharacter('guest') }, createEmptySubspace('x'));
    const pending: number[] = [];
    client.events.on('assets', ({ pending: n }) => pending.push(n));
    client.join();
    await vi.waitFor(async () => expect(await mine.has(linkId)).toBe(true), { timeout: 3000 });

    expect(asked).toEqual([linkId]);
    expect(await mine.has(httpId)).toBe(true);
    expect(pending.at(-1)).toBe(0);
    client.close();
  });

  it('syncs objects, relays characters and moves assets in chunks with checksums', async () => {
    const { authority, assets: roomAssets } = room();
    const owner = connect(authority, OWNER);
    const guestAssets = new MemoryAssets();
    const bytes = new Uint8Array(40_000).map((_, i) => i % 251);
    const assetId = await sha256Hex(bytes);
    await guestAssets.put(assetId, 'image/png', bytes);
    const [a, c] = createLoopbackPair();
    authority.addPeer(a, known[1]!);
    const guestChar = createDefaultCharacter('Гость');
    guestChar.parts.head.sprite.assetId = assetId;
    const guest = new RoomClient(c, guestAssets, { playerId: 'x', token: null, room: 'test_room', password: null, character: guestChar }, createEmptySubspace('x'));
    guest.join();
    await tick(80);

    expect(owner.client.role.get()).toBe('owner');
    expect(guest.role.get()).toBe('guest');
    expect(await roomAssets.has(assetId)).toBe(true);

    const obj = createSpatialObject('Дверь', 1, 1);
    obj.rules.push({
      id: 'r1',
      enabled: true,
      trigger: { type: 'interact' },
      conditions: [{ type: 'always' }],
      actions: [
        { type: 'playAnimation', mode: 'toggle' },
        { type: 'setCollision', mode: 'toggle' },
        { type: 'showText', text: 'Открыто', seconds: 2 },
      ],
      cooldown: 0,
    });
    owner.client.createObject(obj);
    await tick();
    expect(guest.state.subspace.objects).toHaveLength(1);
    expect(guest.state.version).toBe(owner.client.state.version);

    const fx: string[] = [];
    owner.client.events.on('fx', (f) => fx.push(f.kind));
    guest.interact(obj.id, 'interact');
    await tick();
    const synced = guest.state.getObject(obj.id);
    expect((synced as ThingObject | undefined)?.animation.playing).toBe(true);
    expect(synced?.kind === 'spatial' && synced.collision.enabled).toBe(false);
    expect(fx).toContain('text');
  });

  it('shows the older tab of the same account out with a reason, so it does not rejoin', async () => {
    const { authority } = room();
    const first = connect(authority, OWNER);
    await tick();
    const second = connect(authority, OWNER);
    await tick(80);
    expect(first.kicked).toEqual(['elsewhere']);
    expect(second.kicked).toEqual([]);
    expect(second.client.role.get()).toBe('owner');
  });

  it('runs the actions after a pause later, and ignores the rule while it waits', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick();
    const obj = createSpatialObject('Лампа', 0, 0);
    obj.rules.push({
      id: 'r',
      enabled: true,
      trigger: { type: 'click' },
      conditions: [],
      actions: [
        { type: 'showText', text: 'щёлк', seconds: 1 },
        { type: 'wait', seconds: 0.1 },
        { type: 'setVar', scope: 'local', name: 'n', op: 'add', value: 1 },
      ],
      cooldown: 0,
    });
    owner.client.createObject(obj);
    await tick();
    const texts: string[] = [];
    owner.client.events.on('fx', (f) => f.kind === 'text' && texts.push(f.text));
    owner.client.interact(obj.id, 'click');
    await tick(20);
    owner.client.interact(obj.id, 'click'); // still waiting — ignored
    await tick(20);
    expect(texts).toEqual(['щёлк']);
    expect(owner.client.state.getObject(obj.id)?.localVars.n).toBeUndefined();
    await tick(120);
    expect(owner.client.state.getObject(obj.id)?.localVars.n).toBe(1);
    await tick(150); // past the minimum cooldown between two firings
    owner.client.interact(obj.id, 'click');
    await tick(20);
    expect(texts).toEqual(['щёлк', 'щёлк']);
    authority.close();
  });

  it('shares the ambience with everyone (late joiners too), and personal effects only with their player', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    const night = { ...createAmbience(), light: { brightness: 0.2, tint: '#8899ff', vignette: 0.3, sky: true } };
    guest.client.setAmbience(night);
    await tick();
    expect(guest.errors).toEqual(['forbidden']);

    const obj = createSpatialObject('Выключатель', 0, 0);
    obj.rules.push({
      id: 'r',
      enabled: true,
      trigger: { type: 'click' },
      conditions: [],
      actions: [
        { type: 'setLight', brightness: 0.2, tint: '#8899ff', vignette: 0.3, fade: 2, audience: 'all' },
        { type: 'setFog', mode: 'dense', color: null, density: 0.8, near: 0, fade: 1, audience: 'self' },
        { type: 'shake', strength: 0.4, seconds: 0.3, audience: 'self' },
      ],
      cooldown: 0,
    });
    owner.client.createObject(obj);
    await tick();
    const ownerFx: string[] = [];
    const guestFx: string[] = [];
    owner.client.events.on('fx', (f) => ownerFx.push(f.kind));
    guest.client.events.on('fx', (f) => guestFx.push(f.kind));
    guest.client.interact(obj.id, 'click');
    await tick();
    expect(guestFx).toEqual(['ambience', 'shake']);
    expect(ownerFx).toEqual([]);
    expect(owner.client.state.subspace.ambience.light.brightness).toBe(0.2);

    const late = connect(authority, known[2]!);
    await tick();
    expect(late.client.state.subspace.ambience).toEqual(night);
    authority.close();
  });

  it('rejects world edits from guests', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    guest.client.createObject(createSpatialObject('чужой', 0, 0));
    await tick();
    expect(guest.errors).toEqual(['forbidden']);
    expect(owner.client.state.subspace.objects).toHaveLength(0);
  });

  it('lets a room hold six NPCs, no more', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick();
    const me = createDefaultCharacter('Лиса');
    for (let i = 0; i < 7; i++) owner.client.createObject(createNpcObject({ ...me, name: `npc${i}` }, i - 3, 0));
    await tick();
    expect(authority.state.subspace.objects.filter((o) => o.kind === 'npc')).toHaveLength(6);
    expect(owner.errors).toEqual(['invalid']);
  });

  it('reorders objects for everyone, clamps the place to the list, and only for editors', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    for (const name of ['a', 'b', 'c']) owner.client.createObject(createSpatialObject(name, 0, 0));
    await tick();
    const names = () => guest.client.state.subspace.objects.map((o) => o.name);
    const idOf = (name: string) => owner.client.state.subspace.objects.find((o) => o.name === name)!.id;
    owner.client.moveObject(idOf('a'), 2);
    await tick();
    expect(names()).toEqual(['b', 'c', 'a']);
    owner.client.moveObject(idOf('a'), 0);
    await tick();
    expect(names()).toEqual(['a', 'b', 'c']);
    owner.client.moveObject(idOf('b'), 99);
    await tick();
    expect(names()).toEqual(['a', 'c', 'b']);
    expect(authority.state.subspace.objects.map((o) => o.name)).toEqual(['a', 'c', 'b']);
    guest.client.moveObject(idOf('b'), 0);
    await tick();
    expect(guest.errors).toEqual(['forbidden']);
    expect(names()).toEqual(['a', 'c', 'b']);
  });

  it('moves the spawn point for everyone, keeps it inside the room, and only for editors', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    owner.client.setSpawn({ x: 2.5, y: -1 });
    await tick();
    expect(guest.client.state.subspace.spawn).toEqual({ x: 2.5, y: -1 });
    expect(authority.state.subspace.spawn).toEqual({ x: 2.5, y: -1 });
    const { width, depth } = authority.state.subspace.room;
    owner.client.setSpawn({ x: 50, y: -50 });
    await tick();
    expect(owner.client.state.subspace.spawn).toEqual({ x: width / 2, y: -depth / 2 });
    guest.client.setSpawn({ x: 0, y: 0 });
    await tick();
    expect(guest.errors).toEqual(['forbidden']);
    expect(owner.client.state.subspace.spawn).toEqual({ x: width / 2, y: -depth / 2 });
  });

  it('holds the spawn height for everyone, under the ceiling, and drops it when set back to the floor', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    owner.client.setSpawn({ x: 1, y: 1, h: 2 });
    await tick();
    expect(guest.client.state.subspace.spawn).toEqual({ x: 1, y: 1, h: 2 });
    owner.client.setSpawn({ x: 1, y: 1, h: 99 });
    await tick();
    expect(authority.state.subspace.spawn.h).toBe(authority.state.subspace.room.height);
    owner.client.setSpawn({ x: 1, y: 1, h: 0 });
    await tick();
    expect(authority.state.subspace.spawn).toEqual({ x: 1, y: 1 });
  });

  it('asks for a resync on a version gap', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    owner.client.createObject(createSpatialObject('a', 0, 0));
    await tick();
    guest.client.state.version -= 1; // a lost delta
    owner.client.createObject(createSpatialObject('b', 1, 0));
    await tick();
    expect(guest.client.state.subspace.objects).toHaveLength(2);
    expect(guest.client.state.version).toBe(owner.client.state.version);
  });

  it('derives untrusted ids from the secret, so nobody can pose as the owner', async () => {
    const { authority } = room();
    const impostor = connect(authority, null, { secret: OWNER.id });
    await tick();
    expect(impostor.client.role.get()).toBe('guest');
    expect(impostor.client.selfId).not.toBe(OWNER.id);
    expect(impostor.client.selfId).toMatch(/^p_[0-9a-f]{24}$/);
  });
});

describe('moderation and privacy', () => {
  it('makes co-editors, kicks and bans — and remembers bans', async () => {
    const saved: { access?: AccessRecord } = {};
    const { authority } = room(defaultAccess(OWNER.id), saved);
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();

    owner.client.moderate('makeEditor', known[1]!);
    await tick();
    expect(guest.client.role.get()).toBe('editor');
    guest.client.createObject(createSpatialObject('можно', 0, 0));
    await tick();
    expect(owner.client.state.subspace.objects).toHaveLength(1);
    expect(owner.client.settings.get()?.editors.map((m) => m.id)).toEqual(['u_guest']);

    // A guest can't moderate.
    guest.client.moderate('kick', OWNER);
    await tick();
    expect(guest.errors).toContain('forbidden');

    owner.client.moderate('ban', known[1]!);
    await tick();
    expect(guest.kicked).toEqual(['ban']);
    expect(saved.access?.bans.map((m) => m.id)).toEqual(['u_guest']);
    expect(saved.access?.editors).toEqual([]);

    const again = connect(authority, known[1]!);
    await tick();
    expect(again.errors).toEqual(['banned']);

    owner.client.moderate('unban', known[1]!);
    await tick();
    const back = connect(authority, known[1]!);
    await tick();
    expect(back.errors).toEqual([]);
    expect(back.client.role.get()).toBe('guest');
  });

  it('asks for the password, checks the whitelist and closes private rooms', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick();
    owner.client.updateSettings({ password: 'secret1' });
    await tick();
    expect(owner.client.settings.get()?.hasPassword).toBe(true);

    expect(connect(authority, known[1]!).errors).toEqual([]);
    await tick();
    const noPass = connect(authority, known[2]!);
    const wrong = connect(authority, known[2]!, { password: 'nope' });
    await tick();
    expect(noPass.errors).toEqual(['passwordRequired']);
    expect(wrong.errors).toEqual(['wrongPassword']);
    const right = connect(authority, known[2]!, { password: 'secret1' });
    await tick();
    expect(right.errors).toEqual([]);

    // Whitelist without "other": they are shown out at once; "guest" stays.
    owner.client.updateSettings({ password: null, access: 'whitelist', whitelist: ['guest'] });
    await tick();
    expect(right.kicked).toEqual(['access']);
    expect(owner.client.settings.get()?.whitelist.map((m) => m.username)).toEqual(['guest']);

    owner.client.updateSettings({ access: 'private' });
    await tick();
    const late = connect(authority, known[1]!);
    await tick();
    expect(late.errors).toEqual(['notAllowed']);
  });

  it('changes the @handle without recreating the room', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    const results: (string | null)[] = [];
    owner.client.events.on('settingsResult', (r) => results.push(r.error));
    owner.client.updateSettings({ handle: 'taken_handle' });
    owner.client.updateSettings({ handle: '@New_Room' });
    owner.client.updateSettings({ handle: '1bad' });
    await tick();
    expect(results).toEqual(['handleTaken', null, 'invalid']);
    expect(guest.client.room.get()).toEqual({ id: 's_test', handle: 'new_room', name: 'Test' });
  });
});

describe('synchronised music', () => {
  it('lets editors control the playlist and anyone report a finished track', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    const tracks = [
      { id: 't1', name: 'one', source: { kind: 'url' as const, url: 'https://example.com/1.mp3' } },
      { id: 't2', name: 'two', source: { kind: 'url' as const, url: 'https://example.com/2.mp3' } },
    ];
    guest.client.configureMusic('list', 0.5, tracks);
    await tick();
    expect(guest.errors).toEqual(['forbidden']);

    owner.client.configureMusic('list', 0.5, tracks);
    owner.client.controlMusic({ kind: 'play', trackId: 't1' });
    await tick();
    const m = guest.client.state.subspace.music;
    expect(m.playing).toBe(true);
    expect(m.playback.trackId).toBe('t1');
    expect(Math.abs(m.playback.startedAt - Date.now())).toBeLessThan(1000);

    // An "ended" right after the start is ignored (stale / duplicate report)…
    guest.client.controlMusic({ kind: 'ended', trackId: 't1' });
    await tick();
    expect(guest.client.state.subspace.music.playback.trackId).toBe('t1');
    expect(guest.client.authorityNow()).toBeGreaterThan(0);
  });
});

describe('chat, hospitality, staff and guestbooks', () => {
  it('broadcasts chat, honours mutes, the off switch and the flood guard', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    const heard: ChatMessage[] = [];
    owner.client.events.on('chat', (m) => heard.push(m));
    guest.client.sendChat('  привет   всем ');
    await tick();
    expect(heard.map((m) => [m.from.username, m.text])).toEqual([['guest', 'привет всем']]);

    owner.client.moderate('mute', known[1]!);
    await tick();
    guest.client.sendChat('ещё');
    await tick();
    expect(guest.errors).toContain('muted');
    owner.client.moderate('unmute', known[1]!);
    owner.client.updateSettings({ chatEnabled: false });
    await tick();
    guest.client.sendChat('а сейчас?');
    await tick();
    expect(guest.errors).toContain('chatOff');
    owner.client.updateSettings({ chatEnabled: true });
    await tick();
    for (let i = 0; i < 7; i++) guest.client.sendChat(`спам ${i}`);
    await tick();
    expect(guest.errors).toContain('tooFast');
    // The first message is still inside the 5 s window: 4 more get through, then the guard.
    expect(heard.length).toBe(5);
  });

  it('closes to guests while the owner is away unless it is always welcoming', async () => {
    const access = { ...defaultAccess(OWNER.id), openWhenAway: false };
    const { authority } = room(access);
    const early = connect(authority, known[1]!);
    await tick();
    expect(early.errors).toEqual(['ownerAway']);
    const owner = connect(authority, OWNER);
    await tick();
    const late = connect(authority, known[2]!);
    await tick();
    expect(late.errors).toEqual([]);
    owner.client.close();
    await tick();
    // Already inside: they stay. New arrivals wait for the owner.
    expect(late.kicked).toEqual([]);
    const next = connect(authority, known[1]!);
    await tick();
    expect(next.errors).toEqual(['ownerAway']);
  });

  it('shares the round trips of everyone and says who is staff', async () => {
    const { authority } = room();
    const owner = rawPeer(authority, OWNER);
    owner.hello();
    await tick();
    const admin = rawPeer(authority, { id: 'u_admin', username: 'faygooich', staff: true, rank: 'admin' });
    admin.hello();
    await tick();
    owner.send({ type: 'PING', t: 1, rtt: 42 });
    admin.send({ type: 'PING', t: 1 });
    await tick();
    (authority as unknown as { sharePings(): void }).sharePings();
    await tick();
    // Only those who told theirs are in it.
    expect(admin.received.filter((m) => m.type === 'PLAYERS_PING').at(-1)).toEqual({ type: 'PLAYERS_PING', pings: { u_owner: 42 } });
    const joined = owner.received.find((m) => m.type === 'PLAYER_JOIN');
    expect(joined?.type === 'PLAYER_JOIN' && joined.player.rank).toBe('admin');
    authority.close();
  });

  it('only staff let an object out of the room or bring it back under the bounds', async () => {
    const { authority } = room();
    const owner = rawPeer(authority, OWNER);
    owner.hello();
    const moderator = rawPeer(authority, { id: 'u_mod', username: 'mod', staff: true, rank: 'moderator' });
    moderator.hello();
    await tick();
    const stored = (id: string) => (authority as unknown as { state: { getObject(id: string): SubspaceObject | undefined } }).state.getObject(id);
    const obj = createSpatialObject('Луна', 0, 0);
    // The owner can't sneak the flag in on a new object or on an old one.
    owner.send({ type: 'OBJECT_CREATE', object: { ...obj, unbounded: true } });
    await tick();
    expect(stored(obj.id)?.unbounded).toBeUndefined();
    owner.send({ type: 'OBJECT_UPDATE', object: { ...obj, unbounded: true } });
    await tick();
    expect(stored(obj.id)?.unbounded).toBeUndefined();
    // A moderator sets it; the owner's later edits keep it (and can't take it off).
    moderator.send({ type: 'OBJECT_UPDATE', object: { ...obj, unbounded: true, position: { x: 40, y: -5, z: 0 } } });
    await tick();
    expect(stored(obj.id)?.unbounded).toBe(true);
    owner.send({ type: 'OBJECT_UPDATE', object: { ...obj, name: 'Луна!' } });
    await tick();
    expect(stored(obj.id)).toMatchObject({ name: 'Луна!', unbounded: true });
    moderator.send({ type: 'OBJECT_UPDATE', object: { ...obj } });
    await tick();
    expect(stored(obj.id)?.unbounded).toBeUndefined();
    authority.close();
  });

  it('admin-only temperaments and their emotes reach the room from admins only', async () => {
    const { authority } = room();
    const owner = rawPeer(authority, OWNER);
    owner.hello();
    await tick();
    const wearing = (name: string) => ({ ...createDefaultCharacter(name), profileId: 'cereteel' });
    const hello = (who: ReturnType<typeof rawPeer>, name: string) =>
      who.send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: name, token: null, room: 'test_room', password: null, character: wearing(name) });
    const admin = rawPeer(authority, { id: 'u_admin', username: 'faygooich', staff: true, rank: 'admin' });
    hello(admin, 'faygooich');
    const guest = rawPeer(authority, { id: 'u_guest', username: 'guest' });
    hello(guest, 'guest');
    await tick();
    const joinOf = (id: string) => owner.received.find((m) => m.type === 'PLAYER_JOIN' && m.player.id === id);
    const profileOf = (m: ServerMessage | undefined) => (m?.type === 'PLAYER_JOIN' ? m.character.profileId : null);
    expect(profileOf(joinOf('u_admin'))).toBe('cereteel');
    expect(profileOf(joinOf('u_guest'))).toBe('calm');
    // Changing the look later, or dressing a custom temperament in its gait, is swapped the same way.
    guest.send({ type: 'CHARACTER_DATA', character: { ...wearing('guest'), profileId: 'mine', customProfile: { ...BUILTIN_PROFILES.find((p) => p.id === 'calm')!, id: 'mine', style: 'cereteel' } } });
    await tick();
    const data = owner.received.filter((m) => m.type === 'CHARACTER_DATA').at(-1);
    expect(data?.type === 'CHARACTER_DATA' && data.character.profileId).toBe('calm');
    expect(data?.type === 'CHARACTER_DATA' && data.character.customProfile).toBeNull();
    const state = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: 'poof' as const };
    guest.send({ type: 'PLAYER_MOVE', s: state });
    admin.send({ type: 'PLAYER_MOVE', s: state });
    await tick();
    const emoteOf = (id: string) => {
      const m = owner.received.filter((x) => x.type === 'PLAYER_MOVE' && x.playerId === id).at(-1);
      return m?.type === 'PLAYER_MOVE' ? m.s.emote : undefined;
    };
    expect(emoteOf('u_guest')).toBeNull();
    expect(emoteOf('u_admin')).toBe('poof');
    // The /size of a Матия: only the admin's reaches the others — not a guest's, not a moderator's.
    const moderator = rawPeer(authority, { id: 'u_mod', username: 'mod', staff: true, rank: 'moderator' });
    hello(moderator, 'mod');
    await tick();
    for (const who of [guest, admin, moderator]) who.send({ type: 'PLAYER_MOVE', s: { ...state, emote: null, scale: 3 } });
    await tick();
    const scaleOf = (id: string) => {
      const m = owner.received.filter((x) => x.type === 'PLAYER_MOVE' && x.playerId === id).at(-1);
      return m?.type === 'PLAYER_MOVE' ? m.s.scale : 'none';
    };
    expect(scaleOf('u_guest')).toBeUndefined();
    expect(scaleOf('u_mod')).toBeUndefined();
    expect(scaleOf('u_admin')).toBe(3);
    authority.close();
  });

  it('an earned emote («Хлопушка») reaches the room only from those who have it', async () => {
    const authority = new RoomAuthority({
      room: { id: 's_test', handle: 'test_room', name: 'Test' },
      subspace: createEmptySubspace('test'),
      assets: new MemoryAssets(),
      access: defaultAccess(OWNER.id),
      hooks: { ...hooks({}), earnedEmotes: (id) => (id === 'u_has' ? ['popper'] : []) },
    });
    const owner = rawPeer(authority, OWNER);
    owner.hello();
    const has = rawPeer(authority, { id: 'u_has', username: 'has' });
    has.hello();
    const not = rawPeer(authority, { id: 'u_not', username: 'not' });
    not.hello();
    await tick();
    const state = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: 'popper' as const };
    has.send({ type: 'PLAYER_MOVE', s: state });
    not.send({ type: 'PLAYER_MOVE', s: state });
    await tick();
    const emoteOf = (id: string) => {
      const m = owner.received.filter((x) => x.type === 'PLAYER_MOVE' && x.playerId === id).at(-1);
      return m?.type === 'PLAYER_MOVE' ? m.s.emote : undefined;
    };
    expect(emoteOf('u_has')).toBe('popper');
    expect(emoteOf('u_not')).toBeNull();
    authority.close();
  });

  it("the admin's /hide: gone for everyone but staff, back where they stand", async () => {
    const { authority } = room();
    const owner = rawPeer(authority, OWNER);
    owner.hello();
    const moderator = rawPeer(authority, { id: 'u_mod', username: 'mod', staff: true, rank: 'moderator' });
    moderator.hello();
    await tick();
    const admin = rawPeer(authority, { id: 'u_admin', username: 'faygooich', staff: true, rank: 'admin' });
    const helloHidden = (who: ReturnType<typeof rawPeer>, name: string) =>
      who.send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: name, token: null, room: 'test_room', password: null, character: createDefaultCharacter(name), hidden: true });
    helloHidden(admin, 'faygooich');
    await tick();
    const about = (peer: ReturnType<typeof rawPeer>, id: string) => peer.received.filter((m) => 'playerId' in m ? m.playerId === id : m.type === 'PLAYER_JOIN' || m.type === 'PLAYER_UPDATE' ? m.player.id === id : false);
    // Came in invisible: the owner is told nothing, the moderator sees them with the mark, the room counts one less.
    expect(about(owner, 'u_admin')).toEqual([]);
    const seen = moderator.received.find((m) => m.type === 'PLAYER_JOIN' && m.player.id === 'u_admin');
    expect(seen?.type === 'PLAYER_JOIN' && seen.player.hidden).toBe(true);
    expect(admin.received.some((m) => m.type === 'ADMIN_STATE' && m.hidden)).toBe(true);
    expect(authority.playerCount).toBe(3);
    expect(authority.visibleCount).toBe(2);
    const state = { position: { x: 1, y: 0, z: 2 }, velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: null };
    admin.send({ type: 'PLAYER_MOVE', s: state });
    await tick();
    expect(about(owner, 'u_admin')).toEqual([]);
    expect(moderator.received.some((m) => m.type === 'PLAYER_MOVE' && m.playerId === 'u_admin')).toBe(true);
    // A new guest's snapshot doesn't list them either.
    const late = rawPeer(authority, { id: 'u_late', username: 'late' });
    late.hello();
    await tick();
    const snap = late.received.find((m) => m.type === 'ROOM_STATE');
    expect(snap?.type === 'ROOM_STATE' && snap.players.map((p) => p.info.id).sort()).toEqual(['u_mod', 'u_owner']);

    // Back: the others see them arrive where they stand.
    admin.send({ type: 'ADMIN', cmd: { action: 'hide', on: false } });
    await tick();
    const join = owner.received.find((m) => m.type === 'PLAYER_JOIN' && m.player.id === 'u_admin');
    expect(join?.type === 'PLAYER_JOIN' && join.player.hidden).toBeUndefined();
    const move = owner.received.find((m) => m.type === 'PLAYER_MOVE' && m.playerId === 'u_admin');
    expect(move?.type === 'PLAYER_MOVE' && move.s.position).toEqual({ x: 1, y: 0, z: 2 });
    expect(authority.visibleCount).toBe(4);

    // And gone again: a PLAYER_LEAVE for the others, and nothing after it.
    admin.send({ type: 'ADMIN', cmd: { action: 'hide', on: true } });
    await tick();
    expect(owner.received.at(-1)).toEqual({ type: 'PLAYER_LEAVE', playerId: 'u_admin' });
    admin.link.close();
    await tick();
    expect(owner.received.filter((m) => m.type === 'PLAYER_LEAVE' && m.playerId === 'u_admin')).toHaveLength(1);
    expect(moderator.received.some((m) => m.type === 'PLAYER_LEAVE' && m.playerId === 'u_admin')).toBe(true);

    // Nobody else can: not the owner, not a moderator; and "hidden" in their HELLO means nothing.
    for (const who of [owner, moderator]) who.send({ type: 'ADMIN', cmd: { action: 'hide', on: true } });
    await tick();
    for (const who of [owner, moderator]) expect(who.received.at(-1)).toEqual({ type: 'ERROR', code: 'forbidden' });
    const sly = rawPeer(authority, { id: 'u_sly', username: 'sly' });
    helloHidden(sly, 'sly');
    await tick();
    expect(owner.received.some((m) => m.type === 'PLAYER_JOIN' && m.player.id === 'u_sly')).toBe(true);
    authority.close();
  });

  it("the admin's /say reaches the room, /sayall every room, and nobody else can", async () => {
    const everywhere: unknown[] = [];
    const assets = new MemoryAssets();
    const authority = new RoomAuthority({
      room: { id: 's_test', handle: 'test_room', name: 'Test' },
      subspace: createEmptySubspace('test'),
      assets,
      access: defaultAccess(OWNER.id),
      hooks: { ...hooks(), announceAll: (a) => everywhere.push(a) },
    });
    const owner = rawPeer(authority, OWNER);
    owner.hello();
    const admin = rawPeer(authority, { id: 'u_admin', username: 'faygooich', staff: true, rank: 'admin' });
    admin.hello();
    await tick();
    admin.send({ type: 'ADMIN', cmd: { action: 'announce', text: '  через   5 минут перезапуск ', all: false } });
    await tick();
    const got = (peer: ReturnType<typeof rawPeer>) => peer.received.filter((m) => m.type === 'ANNOUNCE');
    for (const peer of [owner, admin]) {
      const [m] = got(peer);
      expect(m?.type === 'ANNOUNCE' && m.announcement).toMatchObject({ text: 'через 5 минут перезапуск', from: { username: 'faygooich' }, all: false });
    }
    expect(everywhere).toEqual([]);
    admin.send({ type: 'ADMIN', cmd: { action: 'announce', text: 'всем привет', all: true } });
    await tick();
    // Every room is the server's business: the authority hands it over instead of showing it itself.
    expect(everywhere).toMatchObject([{ text: 'всем привет', all: true }]);
    expect(got(owner)).toHaveLength(1);
    owner.send({ type: 'ADMIN', cmd: { action: 'announce', text: 'я тоже', all: false } });
    await tick();
    expect(owner.received.at(-1)).toEqual({ type: 'ERROR', code: 'forbidden' });
    expect(got(admin)).toHaveLength(1);
    authority.close();
  });

  it("the admin's /goto and /pull reach another subspace, and a pull lets its player in once", async () => {
    const rooms: RoomAuthority[] = [];
    const make = (handle: string, access: AccessRecord) => {
      const authority: RoomAuthority = new RoomAuthority({
        room: { id: `s_${handle}`, handle, name: handle },
        subspace: createEmptySubspace(handle),
        assets: new MemoryAssets(),
        access,
        hooks: {
          ...hooks(),
          findPlayer: (u) => rooms.map((r) => r.locate(u)).find((f) => f) ?? null,
          summon: (target, dest, by) => {
            rooms.find((r) => r.info.id === dest.roomId)?.grantPass(target.id);
            rooms.find((r) => r.info.id === target.roomId)?.summonPlayer(target.id, { handle: dest.handle, arrival: dest.arrival }, by);
          },
        },
      });
      rooms.push(authority);
      return authority;
    };
    const cafe = make('cafe', defaultAccess(OWNER.id));
    // The admin's own subspace is shut to everyone.
    const lair = make('lair', { ...defaultAccess('u_admin'), access: 'private' });
    const say = (peer: ReturnType<typeof rawPeer>, handle: string, name: string) =>
      peer.send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: name, token: null, room: handle, password: null, character: createDefaultCharacter(name) });
    const guestMember = { id: 'u_guest', username: 'Guest' };
    const guest = rawPeer(cafe, guestMember);
    say(guest, 'cafe', 'guest');
    const mod = rawPeer(cafe, { id: 'u_mod', username: 'mod', staff: true, rank: 'moderator' });
    say(mod, 'cafe', 'mod');
    const admin = rawPeer(lair, { id: 'u_admin', username: 'faygooich', staff: true, rank: 'admin' });
    say(admin, 'lair', 'faygooich');
    await tick();
    const idle = { velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: null };
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 2, y: 0, z: -1 } } });
    admin.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -3, y: 0, z: 4 } } });
    await tick();
    const result = () => {
      const m = admin.received.filter((x) => x.type === 'ADMIN_RESULT').at(-1);
      return m?.type === 'ADMIN_RESULT' ? m.result : null;
    };

    admin.send({ type: 'ADMIN', cmd: { action: 'goto', username: '@guest' } });
    await tick();
    expect(result()).toEqual({ kind: 'goto', username: 'guest', handle: 'cafe', arrival: { x: 2, z: -1 } });
    for (const [username, error] of [['nobody', 'notFound'], ['faygooich', 'self']] as const) {
      admin.send({ type: 'ADMIN', cmd: { action: 'goto', username } });
      await tick();
      expect(result()).toEqual({ kind: 'error', error, username });
    }
    admin.send({ type: 'ADMIN', cmd: { action: 'pull', username: 'mod' } });
    await tick();
    expect(result()).toEqual({ kind: 'error', error: 'staff', username: 'mod' });
    expect(mod.received.some((m) => m.type === 'SUMMONED')).toBe(false);

    admin.send({ type: 'ADMIN', cmd: { action: 'pull', username: 'guest' } });
    await tick();
    expect(result()).toEqual({ kind: 'pulled', username: 'guest' });
    expect(guest.received.at(-1)).toEqual({ type: 'SUMMONED', by: 'faygooich', handle: 'lair', arrival: { x: -3, z: 4 } });
    // Through the shut door, once.
    const pulled = rawPeer(lair, guestMember);
    say(pulled, 'lair', 'guest');
    await tick();
    expect(pulled.received.some((m) => m.type === 'ROOM_STATE')).toBe(true);
    pulled.link.close();
    await tick();
    const again = rawPeer(lair, guestMember);
    say(again, 'lair', 'guest');
    await tick();
    expect(again.received).toContainEqual({ type: 'ERROR', code: 'notAllowed' });

    // Nobody else may ask.
    guest.send({ type: 'ADMIN', cmd: { action: 'pull', username: 'faygooich' } });
    mod.send({ type: 'ADMIN', cmd: { action: 'goto', username: 'guest' } });
    await tick();
    expect(guest.received.at(-1)).toEqual({ type: 'ERROR', code: 'forbidden' });
    expect(mod.received.at(-1)).toEqual({ type: 'ERROR', code: 'forbidden' });
    for (const r of rooms) r.close();
  });

  it('staff get the owner powers anywhere and cannot be moderated', async () => {
    const access = { ...defaultAccess(OWNER.id), access: 'private' as const };
    const { authority } = room(access);
    const owner = connect(authority, OWNER);
    const staff = connect(authority, { id: 'u_admin', username: 'faygooich', staff: true });
    await tick();
    expect(staff.errors).toEqual([]);
    expect(staff.client.role.get()).toBe('admin');
    expect(staff.client.settings.get()).not.toBeNull();
    owner.client.moderate('ban', { id: 'u_admin', username: 'faygooich' });
    await tick();
    expect(owner.errors).toContain('invalid');
    expect(staff.kicked).toEqual([]);
    // Nobody can claim staff by themselves: untrusted peers never are.
    const fake = connect(authority, null, { secret: 'x' });
    await tick();
    expect(fake.errors).toEqual(['notAllowed']);
  });

  it('guestbook: on in a new room, off when the owner turns it off, one entry per ten minutes, the author or the owner deletes', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    const results: (string | null)[] = [];
    guest.client.events.on('guestbookResult', (r) => results.push(r.error));
    const draft = { text: 'Уютно!', portrait: null, drawing: null, link: 'my_room' };
    guest.client.postGuestbook(draft);
    await tick();
    owner.client.updateSettings({ guestbookEnabled: false });
    await tick();
    guest.client.postGuestbook({ ...draft, text: 'выключено' });
    await tick();
    owner.client.updateSettings({ guestbookEnabled: true });
    await tick();
    guest.client.postGuestbook({ ...draft, text: 'ещё раз' });
    await tick();
    expect(results).toEqual([null, 'guestbookOff', 'tooFast']);

    let book: GuestbookEntry[] = [];
    owner.client.events.on('guestbook', (g) => (book = g.entries));
    owner.client.openGuestbook();
    await tick();
    expect(book.map((e) => [e.username, e.text, e.link])).toEqual([['guest', 'Уютно!', 'my_room']]);
    const other = connect(authority, known[2]!);
    await tick();
    other.client.deleteGuestbook(book[0]!.id);
    await tick();
    expect(other.errors).toContain('forbidden');
    owner.client.deleteGuestbook(book[0]!.id);
    await tick();
    expect(book).toEqual([]);
  });

  it('blinkie: the jump is sent to whoever used it, nobody else', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    const blinkie = createBlinkieObject('Блинк', 0, 0);
    const action = blinkie.rules[0]!.actions[0]!;
    if (action.type === 'goToSubspace') action.handle = '@friends_place';
    owner.client.createObject(blinkie);
    await tick();
    expect(guest.client.state.getObject(blinkie.id)).toBeTruthy();
    const seen: { who: string; fx: unknown }[] = [];
    owner.client.events.on('fx', (fx) => seen.push({ who: 'owner', fx }));
    guest.client.events.on('fx', (fx) => seen.push({ who: 'guest', fx }));
    guest.client.interact(blinkie.id, 'interact');
    await tick();
    expect(seen).toEqual([{ who: 'guest', fx: { kind: 'portal', playerId: guest.client.selfId, handle: 'friends_place', arrival: null } }]);
  });
});

describe('dead connections', () => {
  it('drops players that fell silent and connections that never said HELLO', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    try {
      const { authority } = room(defaultAccess(OWNER.id), {}, { now: () => Date.now() });
      const owner = connect(authority, OWNER); // pings every few seconds
      const ghost = rawPeer(authority, known[1]!); // a phone that lost the network after joining
      ghost.hello();
      const nameless = rawPeer(authority, known[2]!);
      await vi.advanceTimersByTimeAsync(50);
      expect(authority.playerCount).toBe(2);
      const left: string[] = [];
      owner.client.events.on('playerLeave', (e) => left.push(e.playerId));

      await vi.advanceTimersByTimeAsync(NET.helloTimeoutMs + NET.idleSweepMs);
      expect(nameless.link.closed).toBe(true);
      expect(ghost.link.closed).toBe(false);
      await vi.advanceTimersByTimeAsync(NET.peerTimeoutMs);
      expect(ghost.link.closed).toBe(true);
      expect(left).toEqual(['u_guest']);
      expect(authority.playerIds()).toEqual([OWNER.id]);

      // Nothing keeps ticking once the room is closed.
      authority.close();
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('flood guards', () => {
  const still: PlayerState = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'idle', emote: null };

  it('answers one RESYNC per 2 s and quietly ignores the rest', async () => {
    let clock = 1_000_000;
    const { authority } = room(defaultAccess(OWNER.id), {}, { now: () => clock });
    const peer = rawPeer(authority, OWNER);
    peer.hello();
    await tick();
    const snapshots = () => peer.received.filter((m) => m.type === 'ROOM_STATE').length;
    expect(snapshots()).toBe(1);
    for (let i = 0; i < 50; i++) peer.send({ type: 'RESYNC' });
    await tick();
    expect(snapshots()).toBe(2);
    expect(peer.link.closed).toBe(false); // an old client asking once per missed op is not punished
    clock += 2000;
    peer.send({ type: 'RESYNC' });
    await tick();
    expect(snapshots()).toBe(3);
    authority.close();
  });

  it('relays at most 30 moves a second, and drops a peer that floods far beyond', async () => {
    let clock = 1_000_000;
    const { authority } = room(defaultAccess(OWNER.id), {}, { now: () => clock });
    const owner = connect(authority, OWNER);
    const mover = connect(authority, known[1]!);
    await tick();
    let moves = 0;
    owner.client.events.on('playerMove', () => (moves += 1));
    for (let i = 0; i < 50; i++) mover.client.sendMove(still);
    await tick();
    expect(moves).toBe(30);
    clock += 1000;
    mover.client.sendMove(still);
    await tick();
    expect(moves).toBe(31);
    expect(authority.playerCount).toBe(2);

    clock += 1000;
    for (let i = 0; i < 300; i++) mover.client.sendMove(still);
    await tick();
    expect(authority.playerIds()).toEqual([OWNER.id]);
    authority.close();
  });

  it('a Матия put on mid-game reaches the room with her name, id and pen', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const dresser = connect(authority, known[1]!);
    await tick();
    const seen: { id: string; name: string; redraw?: unknown }[] = [];
    owner.client.events.on('character', (c) => seen.push({ id: c.character.id, name: c.character.name, redraw: c.character.redraw }));
    const next = { ...createDefaultCharacter('Мятная'), redraw: { color: '#d06a8a', width: 1.8 } };
    dresser.client.updateCharacter(next);
    await tick();
    expect(seen.at(-1)).toEqual({ id: next.id, name: 'Мятная', redraw: { color: '#d06a8a', width: 1.8 } });
    authority.close();
  });

  it('holds back a flood of character updates but always relays the latest one', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const dresser = connect(authority, known[1]!);
    await tick();
    const names: string[] = [];
    owner.client.events.on('character', (c) => names.push(c.character.name));
    for (let i = 0; i < 6; i++) dresser.client.updateCharacter(createDefaultCharacter(`v${i}`));
    await tick();
    expect(names).toEqual(['v0', 'v1']);
    await tick(1100);
    expect(names).toEqual(['v0', 'v1', 'v5']);
    authority.close();
  });
});

describe('the client resyncs once per gap', () => {
  it('asks for one snapshot after a missed delta, not one per following op', async () => {
    const [a, c] = createLoopbackPair();
    const asked: string[] = [];
    a.onMessage = (d) => {
      if (typeof d === 'string') asked.push((JSON.parse(d) as ClientMessage).type);
    };
    const client = new RoomClient(c, new MemoryAssets(), { playerId: 'x', token: null, room: 'test_room', password: null, character: createDefaultCharacter('x') }, createEmptySubspace('x'));
    client.join();
    const snapshot = (version: number) =>
      a.send(JSON.stringify({ type: 'ROOM_STATE', room: { id: 's_test', handle: 'test_room', name: 'Test' }, selfId: 'p_self', version, subspace: createEmptySubspace('s'), players: [], role: 'guest', now: Date.now() }));
    const create = (version: number) => a.send(JSON.stringify(opMessage({ op: 'objectCreate', object: createSpatialObject(`o${version}`, 0, 0) }, version)));
    const resyncs = () => asked.filter((t) => t === 'RESYNC').length;
    snapshot(1);
    await tick();
    for (let v = 3; v < 9; v++) create(v); // version 2 was lost
    await tick();
    expect(resyncs()).toBe(1);
    snapshot(8);
    await tick();
    create(10); // another gap after the snapshot: asked again
    await tick();
    expect(resyncs()).toBe(2);
    client.close();
  });
});

describe('skipping music', () => {
  const tracks: MusicTrack[] = ['t1', 't2', 't3'].map((id) => ({ id, name: id, source: { kind: 'url' as const, url: `https://example.com/${id}.mp3` } }));
  const guests: RoomMember[] = [known[1]!, known[2]!];

  /** A room already playing t1, a minute in (well past the stale-report guard). */
  function playing() {
    const clock = { t: 1_000_000 };
    const subspace = createEmptySubspace('test');
    subspace.music = { playing: true, mode: 'list', volume: 1, tracks, playback: { trackId: 't1', startedAt: clock.t - 60_000, pausedAt: null } };
    const { authority } = room(defaultAccess(OWNER.id), {}, { now: () => clock.t, subspace });
    return { authority, clock, track: () => authority.state.subspace.music.playback.trackId };
  }

  it("an editor's report moves on at once", async () => {
    const { authority, track } = playing();
    const owner = connect(authority, OWNER);
    connect(authority, guests[0]!);
    await tick();
    owner.client.controlMusic({ kind: 'ended', trackId: 't1' });
    await tick();
    expect(track()).toBe('t2');
    authority.close();
  });

  it('a guest alone in the room moves on by themselves', async () => {
    const { authority, track } = playing();
    const guest = connect(authority, guests[0]!);
    await tick();
    guest.client.controlMusic({ kind: 'ended', trackId: 't1' });
    await tick();
    expect(track()).toBe('t2');
    authority.close();
  });

  it('with two guests one report is not enough, both are', async () => {
    const { authority, track } = playing();
    const a = connect(authority, guests[0]!);
    const b = connect(authority, guests[1]!);
    await tick();
    a.client.controlMusic({ kind: 'ended', trackId: 't1' });
    a.client.controlMusic({ kind: 'ended', trackId: 't1' }); // repeating it changes nothing
    await tick();
    expect(track()).toBe('t1');
    b.client.controlMusic({ kind: 'ended', trackId: 't1' });
    await tick();
    expect(track()).toBe('t2');
    authority.close();
  });

  it('forgets the reports when the playback changes', async () => {
    const { authority, clock, track } = playing();
    const owner = connect(authority, OWNER);
    const a = connect(authority, guests[0]!);
    const b = connect(authority, guests[1]!);
    await tick();
    a.client.controlMusic({ kind: 'ended', trackId: 't1' }); // 1 of 3
    await tick();
    owner.client.controlMusic({ kind: 'play', trackId: 't1' }); // restarted: a fresh playback
    await tick();
    clock.t += 5000;
    b.client.controlMusic({ kind: 'ended', trackId: 't1' }); // 1 of 3 again, not 2
    await tick();
    expect(track()).toBe('t1');
    expect(authority.state.subspace.music.playback.startedAt).toBe(clock.t - 5000);
    a.client.controlMusic({ kind: 'ended', trackId: 't1' }); // 2 of 3
    await tick();
    expect(track()).toBe('t2');
    authority.close();
  });

  it('when a guest who has not heard the end leaves, the ones who did are the majority', async () => {
    const { authority, track } = playing();
    const a = connect(authority, guests[0]!);
    const b = connect(authority, guests[1]!);
    await tick();
    a.client.controlMusic({ kind: 'ended', trackId: 't1' });
    await tick();
    expect(track()).toBe('t1');
    b.client.close();
    await tick();
    expect(track()).toBe('t2');
    authority.close();
  });
});

describe('what a player is busy with', () => {
  const still: PlayerState = { position: { x: 0, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'idle', emote: null };

  it('reaches everyone and late joiners; only editors are seen building; an unknown kind loses itself, not the move', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = connect(authority, known[1]!);
    await tick();
    const seen = new Map<string, PlayerState>();
    owner.client.events.on('playerMove', (m) => seen.set(m.playerId, m.state));
    guest.client.events.on('playerMove', (m) => seen.set(m.playerId, m.state));
    owner.client.sendMove({ ...still, activity: 'build' });
    guest.client.sendMove({ ...still, activity: 'build' });
    await tick();
    expect(seen.get('u_owner')?.activity).toBe('build');
    expect(seen.get('u_guest')).toBeTruthy();
    expect(seen.get('u_guest')?.activity).toBeUndefined();
    guest.client.sendMove({ ...still, activity: 'write' });
    await tick();
    expect(seen.get('u_guest')?.activity).toBe('write');

    // Someone who comes in later finds them busy.
    const late = connect(authority, known[2]!);
    let players: PlayerSnapshot[] = [];
    late.client.events.on('ready', (r) => (players = r.players));
    await tick();
    expect(players.find((p) => p.info.id === 'u_guest')?.state?.activity).toBe('write');
    expect(players.find((p) => p.info.id === 'u_owner')?.state?.activity).toBe('build');

    // A newer build's activity: the move still comes through, without it.
    const raw = rawPeer(authority, { id: 'u_raw', username: 'raw' });
    raw.hello();
    await tick();
    raw.send({ type: 'PLAYER_MOVE', s: { ...still, position: { x: 1, y: 0, z: 2 }, activity: 'juggle' } } as unknown as ClientMessage);
    await tick();
    expect(seen.get('u_raw')?.position).toEqual({ x: 1, y: 0, z: 2 });
    expect(seen.get('u_raw')?.activity).toBeUndefined();
    authority.close();
  });
});

describe('logic over the network', () => {
  const idle = { velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: null };

  it('believes E only near the object, signals reach another object, and editors get the log', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(60);

    const machine = createSpatialObject('Кофемашина', 3, 0);
    machine.rules.push({ id: 'brew', enabled: true, trigger: { type: 'signal', name: 'кофе' }, conditions: [], actions: [{ type: 'setEnabled', mode: 'off' }], cooldown: 0 });
    const counter = createSpatialObject('Стойка', 0, 0);
    counter.rules.push({ id: 'order', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'sendSignal', name: 'кофе', target: { kind: 'object', id: machine.id } }], cooldown: 0 });
    owner.client.createObject(machine);
    owner.client.createObject(counter);
    await tick();

    // From the far corner: not believed, nothing happens, the editor's log says why.
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -5, y: 0, z: -5 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: counter.id, trigger: 'interact' });
    await tick();
    expect(owner.client.state.getObject(machine.id)?.enabled).toBe(true);
    expect(owner.client.logicLog.get().at(-1)).toMatchObject({ outcome: 'far', objectId: counter.id });
    expect(guest.received.some((m) => m.type === 'LOGIC_LOG')).toBe(false);

    // At the counter: the signal switches the machine off.
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: counter.id, trigger: 'interact' });
    await tick();
    expect(owner.client.state.getObject(machine.id)?.enabled).toBe(false);
    expect(owner.client.logicLog.get().map((l) => [l.objectId, l.outcome])).toEqual(
      expect.arrayContaining([
        [counter.id, 'fired'],
        [machine.id, 'fired'],
      ]),
    );
  });

  it('a zone crossing is checked against the zone of the rule it names', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(60);
    const bell = createSpatialObject('Колокольчик', 0, 0);
    bell.rules.push({ id: 'door', enabled: true, trigger: { type: 'zone', edge: 'in', shape: 'rect', radius: 1, w: 2, d: 1 }, conditions: [], actions: [{ type: 'setEnabled', mode: 'toggle' }], cooldown: 0 });
    owner.client.createObject(bell);
    await tick();
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0, y: 0, z: 4 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: bell.id, trigger: 'zone', ruleId: 'door' });
    await tick();
    expect(owner.client.state.getObject(bell.id)?.enabled).toBe(true);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.8, y: 0, z: 0.3 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: bell.id, trigger: 'zone', ruleId: 'door' });
    await tick();
    expect(owner.client.state.getObject(bell.id)?.enabled).toBe(false);
  });
});

describe('guests and their variables over the network', () => {
  const idle = { velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: null };
  const last = <T extends ServerMessage['type']>(peer: { received: ServerMessage[] }, type: T) => peer.received.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type).at(-1);

  it('a long talk of windows answered one by one never runs out of signal depth', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick(60);
    const host = createSpatialObject('Санс', 0, 0);
    const LINES = 12;
    host.rules.push({ id: 'l0', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'showMenu', title: 'Санс', text: 'окно 0', buttons: [{ label: 'Дальше', price: '', image: null, signal: 's1' }] }], cooldown: 0 });
    for (let i = 1; i < LINES; i++) {
      host.rules.push({ id: `l${i}`, enabled: true, trigger: { type: 'signal', name: `s${i}` }, conditions: [], actions: [{ type: 'showMenu', title: 'Санс', text: `окно ${i}`, buttons: [{ label: 'Дальше', price: '', image: null, signal: `s${i + 1}` }] }], cooldown: 0 });
    }
    owner.client.createObject(host);
    await tick();
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(60);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: host.id, trigger: 'interact' });
    await tick();
    for (let i = 1; i < LINES; i++) {
      const prompt = last(guest, 'PROMPT')!.prompt!;
      expect(prompt).toMatchObject({ text: `окно ${i - 1}` });
      guest.send({ type: 'PROMPT_ANSWER', id: prompt.id, choice: 0 });
      await tick();
    }
    // Each answer is the player's own step, like a click: the twelfth window still opens.
    expect(last(guest, 'PROMPT')!.prompt).toMatchObject({ text: `окно ${LINES - 1}` });
  });

  it('a menu goes to the player, the chosen button signals the object, coins are remembered between visits', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick(60);
    owner.client.setVarDefs([{ name: 'монетки', scope: 'player', initial: 10, remember: true }]);
    const counter = createSpatialObject('Стойка', 0, 0);
    counter.rules.push(
      {
        id: 'menu',
        enabled: true,
        trigger: { type: 'interact' },
        conditions: [],
        actions: [{ type: 'showMenu', title: 'Кофе', text: 'Что будешь?', buttons: [{ label: 'Капучино', price: '3', image: null, signal: 'капучино' }] }],
        cooldown: 0,
      },
      {
        id: 'pay',
        enabled: true,
        trigger: { type: 'signal', name: 'капучино' },
        conditions: [{ type: 'variable', scope: 'player', name: 'монетки', op: 'gte', value: 3 }],
        actions: [{ type: 'setVar', scope: 'player', name: 'монетки', op: 'sub', value: 3 }],
        cooldown: 0,
      },
    );
    owner.client.createObject(counter);
    await tick();

    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(60);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: counter.id, trigger: 'interact' });
    await tick();
    const prompt = last(guest, 'PROMPT')?.prompt;
    expect(prompt).toMatchObject({ kind: 'menu', title: 'Кофе', buttons: [{ label: 'Капучино', price: '3' }] });
    // The guest never sees the signal names.
    expect(JSON.stringify(prompt)).not.toContain('капучино');

    // A forged answer (wrong id) does nothing; the real one pays.
    guest.send({ type: 'PROMPT_ANSWER', id: 'nope', choice: 0 });
    await tick();
    expect(last(guest, 'PLAYER_VARS')?.players['u_guest']?.['монетки']).toBeUndefined();
    guest.send({ type: 'PROMPT_ANSWER', id: prompt!.id, choice: 0 });
    await tick();
    expect(last(guest, 'PLAYER_VARS')?.players).toEqual({ u_guest: { монетки: 7 } });
    // The owner (an editor) sees everyone's variables.
    expect(owner.client.playerVars.get()['u_guest']).toEqual({ монетки: 7 });

    // Gone and back: 7 is still there.
    guest.link.close();
    await tick(60);
    const again = rawPeer(authority, known[1]!);
    again.hello();
    await tick(80);
    expect(last(again, 'PLAYER_VARS')?.players['u_guest']).toEqual({ монетки: 7 });

    // "Сбросить всем": forgotten here and in the store.
    owner.client.resetPlayerVar('монетки');
    await tick();
    expect(last(again, 'PLAYER_VARS')?.players['u_guest']).toEqual({});
    expect(rememberedVars.get('u_guest')).toEqual({});
  });

  it('a question writes the answer into a variable, then signals; chat words set rules off nearby', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick(60);
    const cup = createSpatialObject('Стаканчик', 0, 0);
    cup.rules.push(
      { id: 'ask', enabled: true, trigger: { type: 'chat', words: 'кофе', radius: 3 }, conditions: [], actions: [{ type: 'askPlayer', text: 'Имя?', scope: 'subspace', name: 'имя', signal: 'есть' }], cooldown: 0 },
      { id: 'done', enabled: true, trigger: { type: 'signal', name: 'есть' }, conditions: [], actions: [{ type: 'setEnabled', mode: 'off' }], cooldown: 0 },
    );
    owner.client.createObject(cup);
    await tick();
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(60);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 8, y: 0, z: 0 } } });
    await tick();
    guest.send({ type: 'CHAT', text: 'Кофе!' });
    await tick();
    expect(last(guest, 'PROMPT')).toBeUndefined();
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 1, y: 0, z: 0 } } });
    await tick();
    await tick(1100);
    guest.send({ type: 'CHAT', text: 'один кофе, пожалуйста' });
    await tick();
    const prompt = last(guest, 'PROMPT')?.prompt;
    expect(prompt).toMatchObject({ kind: 'ask', text: 'Имя?' });
    guest.send({ type: 'PROMPT_ANSWER', id: prompt!.id, text: '   Маша    с   третьего   ' });
    await tick();
    expect(owner.client.state.subspace.variables['имя']).toBe('Маша с третьего');
    expect(owner.client.state.getObject(cup.id)?.enabled).toBe(false);
  });

  it('playing as a guest: rules see a guest, variables are a temporary set', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick(60);
    owner.client.setVarDefs([{ name: 'n', scope: 'player', initial: 0, remember: true }]);
    const sign = createSpatialObject('Табличка', 0, 0);
    sign.rules.push({ id: 'g', enabled: true, trigger: { type: 'click' }, conditions: [{ type: 'playerState', state: 'guest' }], actions: [{ type: 'setVar', scope: 'player', name: 'n', op: 'add', value: 1 }], cooldown: 0 });
    owner.client.createObject(sign);
    await tick();
    owner.client.interact(sign.id, 'click');
    await tick();
    expect(owner.client.playerVars.get()['u_owner'] ?? {}).toEqual({});
    owner.client.setAsGuest(true);
    await tick();
    expect(owner.client.asGuest.get()).toBe(true);
    owner.client.interact(sign.id, 'click');
    await tick();
    expect(owner.client.playerVars.get()['u_owner']).toEqual({ n: 1 });
    owner.client.setAsGuest(false);
    await tick();
    expect(owner.client.playerVars.get()['u_owner']).toEqual({});
    expect(rememberedVars.get('u_owner')).toBeUndefined();
  });
});

describe("the room's clock", () => {
  const MSK = 3 * 3600_000;
  /** A moment given in Moscow time on 2026-10-07. */
  const msk = (h: number, m: number, s = 0) => Date.UTC(2026, 9, 7, h, m, s) - MSK;
  const withRule = (rule: Omit<InteractionRule, 'id' | 'enabled' | 'conditions' | 'cooldown'>) => {
    const s = createEmptySubspace('Кафе');
    const o = createSpatialObject('Вывеска', 0, 0);
    o.id = 'o_sign';
    o.rules = [{ id: 'r', enabled: true, conditions: [], cooldown: 0, ...rule }];
    s.objects.push(o);
    return s;
  };

  it('"в 23:00 по Москве" fires once when the clocks show it', async () => {
    let t = msk(22, 59, 58);
    const { authority } = room(undefined, {}, { now: () => t, subspace: withRule({ trigger: { type: 'clock', hour: 23, minute: 0 }, actions: [{ type: 'setVar', scope: 'subspace', name: 'закрыто', op: 'add', value: 1 }] }) });
    await tick(150);
    expect(authority.state.subspace.variables['закрыто']).toBeUndefined();
    t = msk(23, 0, 1);
    await tick(250);
    t = msk(23, 0, 40);
    await tick(250);
    expect(authority.state.subspace.variables['закрыто']).toBe(1);
    authority.close();
  });

  it('"в чч:мм" is not lost to a late or skipped tick, fires once a day, and an edited time starts afresh', async () => {
    let t = msk(15, 50, 30);
    const bump = [{ type: 'setVar', scope: 'subspace', name: 'раз', op: 'add', value: 1 }] as InteractionRule['actions'];
    const { authority } = room(undefined, {}, { now: () => t, subspace: withRule({ trigger: { type: 'clock', hour: 15, minute: 51 }, actions: bump }) });
    await tick(150);
    // The loop stalled for two minutes: the next look is past 15:51 altogether.
    t = msk(15, 52, 20);
    await tick(250);
    expect(authority.state.subspace.variables['раз']).toBe(1);
    t = msk(15, 52, 50);
    await tick(250);
    expect(authority.state.subspace.variables['раз']).toBe(1);
    // Tomorrow the same minute again.
    t = msk(15, 51, 5) + 86_400_000;
    await tick(250);
    expect(authority.state.subspace.variables['раз']).toBe(2);
    // The author moves it later in the day, after it has fired: it fires at the new time.
    t = msk(16, 10) + 86_400_000;
    await tick(250);
    authority.state.subspace.objects[0]!.rules[0]!.trigger = { type: 'clock', hour: 16, minute: 12 };
    await tick(250);
    t = msk(16, 12, 3) + 86_400_000;
    await tick(250);
    expect(authority.state.subspace.variables['раз']).toBe(3);
    authority.close();
  });

  it('"каждые N секунд" changed to another period follows the new one', async () => {
    let t = 1_000_000;
    const { authority } = room(undefined, {}, { now: () => t, subspace: withRule({ trigger: { type: 'every', seconds: 3600 }, actions: [{ type: 'setVar', scope: 'subspace', name: 'тики', op: 'add', value: 1 }] }) });
    await tick(150);
    authority.state.subspace.objects[0]!.rules[0]!.trigger = { type: 'every', seconds: 2 };
    await tick(150);
    t += 2000;
    await tick(150);
    expect(authority.state.subspace.variables['тики']).toBe(1);
    authority.close();
  });

  it('a sleeping room goes on where it stopped: due pauses run, a missed 23:00 fires once', async () => {
    let t = msk(22, 50);
    const s = withRule({ trigger: { type: 'interact' }, actions: [{ type: 'wait', seconds: 60 }, { type: 'setEnabled', mode: 'off' }] });
    s.objects[0]!.rules.push({ id: 'night', enabled: true, conditions: [], cooldown: 0, trigger: { type: 'clock', hour: 23, minute: 0 }, actions: [{ type: 'setVar', scope: 'subspace', name: 'закрыто', op: 'add', value: 1 }] });
    const first = room(undefined, {}, { now: () => t, subspace: s });
    const guest = rawPeer(first.authority, known[1]!);
    guest.hello();
    await tick(80);
    guest.send({ type: 'INTERACTION', objectId: 'o_sign', trigger: 'interact' });
    await tick();
    guest.link.close();
    await tick();
    first.authority.suspend();
    first.authority.close();
    const asleep = structuredClone(first.authority.state.subspace) as SubspaceData;
    expect(asleep.logic?.waits).toHaveLength(1);

    t = msk(23, 30);
    const second = room(undefined, {}, { now: () => t, subspace: asleep });
    await tick(250);
    expect(second.authority.state.getObject('o_sign')?.enabled).toBe(false);
    expect(second.authority.state.subspace.variables['закрыто']).toBe(1);
    expect(second.authority.state.subspace.logic).toBeUndefined();
    await tick(250);
    expect(second.authority.state.subspace.variables['закрыто']).toBe(1);
    second.authority.close();
  });

  it('"каждые N секунд" ticks with nobody inside; "Комната ожила" runs at the start', async () => {
    let t = 1_000_000;
    const s = withRule({ trigger: { type: 'every', seconds: 2 }, actions: [{ type: 'setVar', scope: 'subspace', name: 'тики', op: 'add', value: 1 }] });
    s.objects[0]!.rules.push({ id: 'alive', enabled: true, conditions: [], cooldown: 0, trigger: { type: 'roomStart' }, actions: [{ type: 'setVar', scope: 'subspace', name: 'ожила', op: 'set', value: true }] });
    const { authority } = room(undefined, {}, { now: () => t, subspace: s });
    await tick(150);
    expect(authority.state.subspace.variables['ожила']).toBe(true);
    for (let i = 0; i < 3; i++) {
      t += 2000;
      await tick(150);
    }
    expect(authority.state.subspace.variables['тики']).toBe(3);
    authority.close();
  });

  it('a room asleep in the middle of its own "Подождать" still loads', async () => {
    let t = 1_000_000;
    const s = withRule({ trigger: { type: 'every', seconds: 2 }, actions: [{ type: 'wait', seconds: 60 }, { type: 'setVar', scope: 'subspace', name: 'тики', op: 'add', value: 1 }] });
    const first = room(undefined, {}, { now: () => t, subspace: s });
    await tick(150);
    t += 2000;
    await tick(150);
    first.authority.suspend();
    first.authority.close();
    const asleep = structuredClone(first.authority.state.subspace) as SubspaceData;
    expect(asleep.logic?.waits.length).toBeGreaterThan(0);
    expect(subspaceSchema.safeParse(asleep).success).toBe(true);
  });

  it('players coming and going, and a variable changing, set rules off', async () => {
    const s = withRule({ trigger: { type: 'playerJoin' }, actions: [{ type: 'setVar', scope: 'subspace', name: 'гостей', op: 'add', value: 1 }] });
    const rules = s.objects[0]!.rules;
    rules.push({ id: 'out', enabled: true, conditions: [], cooldown: 0, trigger: { type: 'playerLeave' }, actions: [{ type: 'setVar', scope: 'subspace', name: 'гостей', op: 'sub', value: 1 }] });
    rules.push({ id: 'watch', enabled: true, conditions: [], cooldown: 0, trigger: { type: 'varChanged', scope: 'subspace', name: 'гостей' }, actions: [{ type: 'setVar', scope: 'subspace', name: 'изменений', op: 'add', value: 1 }] });
    const { authority } = room(undefined, {}, { subspace: s });
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(100);
    expect(authority.state.subspace.variables['гостей']).toBe(1);
    guest.link.close();
    await tick(100);
    expect(authority.state.subspace.variables['гостей']).toBe(0);
    expect(authority.state.subspace.variables['изменений']).toBe(2);
    authority.close();
  });
});

describe('things and copies over the network', () => {
  const idle = { velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: null };
  const lastItems = (peer: { received: ServerMessage[] }) => {
    const m = peer.received.filter((x) => x.type === 'PLAYER_ITEMS').at(-1);
    return m?.type === 'PLAYER_ITEMS' ? m.items : undefined;
  };

  it('a cup in the hand is seen by everyone; E at the sink with it takes it; G drops only a droppable thing', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick(60);
    const counter = createSpatialObject('Стойка', 0, 0);
    counter.rules.push({ id: 'give', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'giveItem', name: 'чашка', image: null, droppable: false }], cooldown: 0 });
    const sink = createSpatialObject('Мойка', 6, 0);
    sink.rules.push({ id: 'wash', enabled: true, trigger: { type: 'useItem', item: 'чашка' }, conditions: [], actions: [{ type: 'takeItem', item: '' }, { type: 'setVar', scope: 'subspace', name: 'вымыто', op: 'add', value: 1 }], cooldown: 0 });
    owner.client.createObject(counter);
    owner.client.createObject(sink);
    await tick();
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(60);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: counter.id, trigger: 'interact' });
    await tick();
    expect(owner.client.heldItems.get()).toEqual({ u_guest: { name: 'чашка', image: null, droppable: false } });
    guest.send({ type: 'DROP_ITEM' });
    await tick();
    expect(owner.client.heldItems.get()['u_guest']?.name).toBe('чашка');
    // Far from the sink: not believed. At the sink: washed.
    guest.send({ type: 'INTERACTION', objectId: sink.id, trigger: 'useItem' });
    await tick();
    expect(owner.client.state.subspace.variables['вымыто']).toBeUndefined();
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 5.4, y: 0, z: 0 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: sink.id, trigger: 'useItem' });
    await tick();
    expect(owner.client.state.subspace.variables['вымыто']).toBe(1);
    expect(lastItems(guest)).toEqual({});
  });

  it('a droppable thing goes with G, and any thing goes when its player leaves', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick(60);
    const box = createSpatialObject('Коробка', 0, 0);
    box.rules.push({ id: 'give', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'giveItem', name: 'мяч', image: null, droppable: true }], cooldown: 0 });
    owner.client.createObject(box);
    await tick();
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(60);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.4, y: 0, z: 0 } } });
    await tick();
    guest.send({ type: 'INTERACTION', objectId: box.id, trigger: 'interact' });
    await tick();
    expect(owner.client.heldItems.get()['u_guest']?.name).toBe('мяч');
    guest.send({ type: 'DROP_ITEM' });
    await tick();
    expect(owner.client.heldItems.get()).toEqual({});
    await tick(300);
    guest.send({ type: 'INTERACTION', objectId: box.id, trigger: 'interact' });
    await tick(300);
    expect(owner.client.heldItems.get()['u_guest']?.name).toBe('мяч');
    guest.link.close();
    await tick();
    expect(owner.client.heldItems.get()).toEqual({});
  });

  it('«Выкинул предмет» fires for the thing thrown off the top of the stack, with whoever threw it', async () => {
    const { authority } = room();
    const owner = connect(authority, OWNER);
    await tick(60);
    const stand = createSpatialObject('Санс', 0, 0);
    stand.rules.push(
      { id: 'give', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'giveItem', name: 'хот-дог', image: null, droppable: true, slot: 'head', stack: true }, { type: 'setVar', scope: 'player', name: 'dogs', op: 'add', value: 1 }], cooldown: 0 },
      { id: 'lost', enabled: true, trigger: { type: 'itemDropped', item: 'хот-дог' }, conditions: [], actions: [{ type: 'setVar', scope: 'player', name: 'dogs', op: 'sub', value: 1 }], cooldown: 0 },
      { id: 'other', enabled: true, trigger: { type: 'itemDropped', item: 'мяч' }, conditions: [], actions: [{ type: 'setVar', scope: 'subspace', name: 'balls', op: 'add', value: 1 }], cooldown: 0 },
    );
    owner.client.createObject(stand);
    await tick();
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(60);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.4, y: 0, z: 0 } } });
    await tick();
    for (let i = 0; i < 2; i++) {
      guest.send({ type: 'INTERACTION', objectId: stand.id, trigger: 'interact' });
      await tick(300);
    }
    expect(owner.client.playerVars.get()['u_guest']?.['dogs']).toBe(2);
    guest.send({ type: 'DROP_ITEM' });
    await tick();
    expect(owner.client.playerVars.get()['u_guest']?.['dogs']).toBe(1);
    expect(owner.client.state.subspace.variables['balls']).toBeUndefined();
  });

  it('copies appear, vanish when their time is up, never sleep with the room, and stop at the limit', async () => {
    let t = 1_000_000;
    const s = createEmptySubspace('Кафе');
    const tmpl = createSpatialObject('Чашка', 5, 5);
    tmpl.id = 'o_cup';
    tmpl.visible = false;
    const machine = createSpatialObject('Машина', 0, 0);
    machine.id = 'o_machine';
    machine.rules = [{ id: 'pour', enabled: true, trigger: { type: 'every', seconds: 1 }, conditions: [], actions: [{ type: 'spawnCopy', template: 'o_cup', relative: true, x: 1, y: 0, z: 0, minutes: 1 }], cooldown: 0 }];
    s.objects.push(tmpl, machine);
    const { authority } = room(undefined, {}, { now: () => t, subspace: s });
    await tick(150);
    t += 1000;
    await tick(150);
    const copies = () => authority.state.subspace.objects.filter((o): o is ThingObject => o.kind !== 'group' && !!o.temp);
    expect(copies()).toHaveLength(1);
    expect(copies()[0]).toMatchObject({ visible: true, position: { x: 1, y: 0, z: 0 }, temp: { from: 'o_cup' } });
    t += 61_000;
    await tick(150);
    // The old one is gone; the clock made one fresh copy since.
    expect(copies()).toHaveLength(1);
    expect(copies()[0]!.temp!.until).toBe(t + 60_000);
    for (let i = 0; i < 60; i++) {
      t += 1000;
      await tick(110);
    }
    expect(copies().length).toBe(50);
    authority.suspend();
    expect(copies()).toHaveLength(0);
    authority.close();
  }, 20_000);
});

describe('life in the room', () => {
  const idle = { velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: null };

  it('a walk ends at its last point, "Дошёл" fires, and a sleeping room finishes it on waking', async () => {
    let t = 1_000_000;
    const s = createEmptySubspace('Кафе');
    const barista = createSpatialObject('Бариста', 0, 0);
    barista.id = 'o_b';
    barista.rules = [
      { id: 'go', enabled: true, trigger: { type: 'roomStart' }, conditions: [], actions: [{ type: 'walkRoute', points: [{ x: 2, z: 0 }, { x: 2, z: 2 }], loop: false, speed: 2 }], cooldown: 0 },
      { id: 'there', enabled: true, trigger: { type: 'arrived' }, conditions: [], actions: [{ type: 'setVar', scope: 'subspace', name: 'дошёл', op: 'add', value: 1 }], cooldown: 0 },
    ];
    s.objects.push(barista);
    const first = room(undefined, {}, { now: () => t, subspace: s });
    await tick(150);
    expect(first.authority.state.getObject('o_b')).toMatchObject({ path: { start: t, speed: 2 } });
    t += 1500;
    await tick(150);
    expect(first.authority.state.subspace.variables['дошёл']).toBeUndefined();
    t += 1000;
    await tick(150);
    const b = first.authority.state.getObject('o_b');
    expect(b?.kind === 'spatial' && b.position).toMatchObject({ x: 2, z: 2 });
    expect(b?.kind === 'spatial' && b.path).toBeUndefined();
    expect(first.authority.state.subspace.variables['дошёл']).toBe(1);
    first.authority.close();
  });

  it('an NPC goes around a table, waits for a Матия in its way, goes on when she steps aside, and arrives', async () => {
    let t = 1_000_000;
    const s = createEmptySubspace('Кафе');
    const table = createSpatialObject('Стол', 0, 0);
    table.size = { w: 2, h: 0.8 };
    table.hitbox = { mode: 'sprite', rects: [] };
    table.collision = { enabled: true, width: 2, depth: 0.6 };
    const npc = createNpcObject(createDefaultCharacter('Бариста'), 0, -2);
    npc.id = 'o_npc';
    npc.rules = [
      { id: 'go', enabled: true, trigger: { type: 'roomStart' }, conditions: [], actions: [{ type: 'walkTo', relative: false, x: 0, z: 2, speed: 1 }], cooldown: 0 },
      { id: 'there', enabled: true, trigger: { type: 'arrived' }, conditions: [], actions: [{ type: 'setVar', scope: 'subspace', name: 'дошёл', op: 'add', value: 1 }], cooldown: 0 },
    ];
    s.objects.push(table, npc);
    const { authority } = room(undefined, {}, { now: () => t, subspace: s });
    await tick(150);
    const walk = () => (authority.state.getObject('o_npc') as NpcObject).path!;
    // Not straight through the table: a corner beside it.
    expect(walk().points.length).toBeGreaterThan(2);
    expect(Math.max(...walk().points.map((p) => Math.abs(p.x)))).toBeGreaterThan(1);
    // A Матия steps right in front of it: it stops.
    const at = pathAt(walk(), t);
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(80);
    const dir = { x: walk().points[1]!.x - at.x, z: walk().points[1]!.z - at.z };
    const len = Math.hypot(dir.x, dir.z);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: at.x + (dir.x / len) * 0.5, y: 0, z: at.z + (dir.z / len) * 0.5 } } });
    await tick(30);
    t += 100;
    await tick(150);
    expect(walk().pausedAt).toBeDefined();
    const held = pathAt(walk(), t);
    t += 1000;
    await tick(150);
    expect(pathAt(walk(), t)).toMatchObject({ x: held.x, z: held.z });
    // She steps aside: it goes on, and gets there.
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 4, y: 0, z: 4 } } });
    await tick(30);
    t += 100;
    await tick(150);
    expect(walk().pausedAt).toBeUndefined();
    t += 10_000;
    await tick(150);
    const done = authority.state.getObject('o_npc') as NpcObject;
    expect(done.path).toBeUndefined();
    expect(done.position).toMatchObject({ x: 0, z: 2 });
    expect(authority.state.subspace.variables['дошёл']).toBe(1);
    authority.close();
  });

  it('an NPC whose point is where the player stands chases them as they move', async () => {
    let t = 1_000_000;
    const s = createEmptySubspace('Хоррор');
    const mob = createNpcObject(createDefaultCharacter('Моб'), 0, 0);
    mob.id = 'o_mob';
    const chase = createNpcState('Погоня', { kind: 'goTo', point: { x: '{player.pos.x}', z: '{player.pos.z}' } as never, gait: 'run' });
    mob.npc.brain = { states: [chase], start: chase.id, transitions: [], dialogues: [] };
    s.objects.push(mob);
    const { authority } = room(undefined, {}, { now: () => t, subspace: s });
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(80);
    const goal = () => (authority.state.getObject('o_mob') as NpcObject).path?.points.at(-1);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 4, y: 0, z: 3 } } });
    await tick(30);
    t += 100;
    await tick(150);
    expect(goal()).toMatchObject({ x: 4, z: 3 });
    // The player runs to the other side: after half a second it turns after them.
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -4, y: 0, z: -3 } } });
    await tick(30);
    t += 700;
    await tick(150);
    expect(goal()).toMatchObject({ x: -4, z: -3 });
    t += 20_000;
    await tick(150);
    expect((authority.state.getObject('o_mob') as NpcObject).position).toMatchObject({ x: -4, z: -3 });
    authority.close();
  });

  it("an NPC's own logic: E sends it to a point, «Дошёл» sits it down, and the room keeps what it is doing", async () => {
    let t = 1_000_000;
    const s = createEmptySubspace('Кафе');
    const npc = createNpcObject(createDefaultCharacter('Бариста'), 0, 0);
    npc.id = 'o_npc';
    const [stand] = npc.npc.brain.states;
    const go = createNpcState('К окну', { kind: 'goTo', point: { x: 3, z: 0 }, gait: 'walk' });
    const sit = createNpcState('Сидит', { kind: 'sit', pose: 'sit', objectId: null, gait: 'walk' });
    go.onEnter = [{ type: 'setVar', scope: 'subspace', name: 'позвали', op: 'add', value: 1 }];
    npc.npc.brain = {
      states: [stand!, go, sit],
      start: stand!.id,
      transitions: [
        { id: 'a', from: stand!.id, to: go.id, when: { type: 'interact' } },
        { id: 'b', from: go.id, to: sit.id, when: { type: 'arrived' } },
      ],
      dialogues: [],
    };
    s.objects.push(npc);
    const { authority } = room(undefined, {}, { now: () => t, subspace: s });
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(80);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -1, y: 0, z: 0 } } });
    await tick(30);
    t += 100;
    await tick(150);
    const live = () => (authority.state.getObject('o_npc') as NpcObject).npc.live;
    expect(live()?.state).toBe(stand!.id);
    guest.send({ type: 'INTERACTION', objectId: 'o_npc', trigger: 'interact' });
    await tick(30);
    t += 100;
    await tick(150);
    expect(live()).toMatchObject({ state: go.id, by: expect.any(String), phase: 'walk' });
    expect(authority.state.subspace.variables['позвали']).toBe(1);
    t += 5000;
    await tick(150);
    t += 100;
    await tick(150);
    t += 100;
    await tick(150);
    const o = authority.state.getObject('o_npc') as NpcObject;
    expect(o.npc.live).toMatchObject({ state: sit.id, pose: 'sit' });
    expect(o.position).toMatchObject({ x: 3, z: 0 });
    authority.close();
  });

  it('«Сменить состояние NPC» sends it into a state, and «NPC в состоянии» sees where it is', async () => {
    let t = 1_000_000;
    const s = createEmptySubspace('Кафе');
    const npc = createNpcObject(createDefaultCharacter('Бариста'), 0, 0);
    npc.id = 'o_npc';
    const [stand] = npc.npc.brain.states;
    const sit = createNpcState('Сидит', { kind: 'sit', pose: 'sit', objectId: null, gait: 'walk' });
    npc.npc.brain.states.push(sit);
    // E: sits it down when it stands, stands it up when it sits.
    npc.rules.push(
      { id: 'down', enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'npcState', state: stand!.id }], actions: [{ type: 'setNpcState', state: sit.id }], cooldown: 0 },
      { id: 'up', enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'npcState', state: sit.id }], actions: [{ type: 'setNpcState', state: stand!.id }], cooldown: 0 },
    );
    s.objects.push(npc);
    const { authority } = room(undefined, {}, { now: () => t, subspace: s });
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(80);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -1, y: 0, z: 0 } } });
    await tick(30);
    t += 100;
    await tick(150);
    const live = () => (authority.state.getObject('o_npc') as NpcObject).npc.live;
    expect(live()?.state).toBe(stand!.id);
    guest.send({ type: 'INTERACTION', objectId: 'o_npc', trigger: 'interact' });
    await tick(30);
    t += 100;
    await tick(150);
    expect(live()).toMatchObject({ state: sit.id, pose: 'sit' });
    t += 1000;
    guest.send({ type: 'INTERACTION', objectId: 'o_npc', trigger: 'interact' });
    await tick(30);
    t += 100;
    await tick(150);
    expect(live()?.state).toBe(stand!.id);
    authority.close();
  });

  it('an NPC talks: lines typed for the player, answers by their conditions, steps, a state, and the end heard', async () => {
    let t = 1_000_000;
    const s = createEmptySubspace('Кафе');
    s.variables = { монеты: 2 };
    const npc = createNpcObject(createDefaultCharacter('Бариста'), 0, 0);
    npc.id = 'o_npc';
    const [stand] = npc.npc.brain.states;
    const happy = createNpcState('Рад', { kind: 'stand' });
    const after = createNpcState('Поговорили', { kind: 'stand' });
    stand!.onEnter = [];
    npc.npc.brain = {
      states: [stand!, happy, after],
      start: stand!.id,
      transitions: [{ id: 'end', from: 'any', to: after.id, when: { type: 'dialogueEnd', dialogue: 'd1' } }],
      dialogues: [
        {
          id: 'd1',
          name: 'Привет',
          start: 'l1',
          lines: [
            {
              id: 'l1',
              text: 'Привет! Монет: {room.монеты}',
              emote: 'wave',
              button: '',
              next: null,
              answers: [
                { id: 'a1', text: 'Кофе', conditions: [{ type: 'variable', scope: 'subspace', name: 'монеты', op: 'gte', value: 5 }], actions: [], next: null, toState: null },
                { id: 'a2', text: 'Как дела?', conditions: [], actions: [{ type: 'setVar', scope: 'subspace', name: 'спросили', op: 'add', value: 1 }], next: 'l2', toState: happy.id },
              ],
            },
            { id: 'l2', text: 'Отлично!', emote: null, answers: [], button: '', next: null },
          ],
        },
      ],
    };
    npc.rules = [{ id: 'talk', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'startDialogue', dialogue: 'd1' }], cooldown: 0 }];
    s.objects.push(npc);
    const { authority } = room(undefined, {}, { now: () => t, subspace: s });
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(80);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -1, y: 0, z: 0 } } });
    await tick(30);
    t += 100;
    await tick(150);
    guest.send({ type: 'INTERACTION', objectId: 'o_npc', trigger: 'interact' });
    await tick(60);
    const prompts = () => guest.received.filter((m): m is Extract<ServerMessage, { type: 'PROMPT' }> => m.type === 'PROMPT');
    const first = prompts().at(-1)!.prompt!;
    // Too few coins for «Кофе»: only «Как дела?»; the room sees the line in a bubble.
    expect(first).toMatchObject({ kind: 'menu', title: 'Бариста', text: 'Привет! Монет: 2', talk: true, buttons: [{ label: 'Как дела?' }] });
    expect(guest.received.some((m) => m.type === 'FX' && m.fx.kind === 'text' && m.fx.text === 'Привет! Монет: 2')).toBe(true);
    const live = () => (authority.state.getObject('o_npc') as NpcObject).npc.live;
    expect(live()?.talk).toBeDefined();
    guest.send({ type: 'PROMPT_ANSWER', id: first.id, choice: 0 });
    await tick(60);
    const second = prompts().at(-1)!.prompt!;
    expect(second).toMatchObject({ text: 'Отлично!', more: 'end', buttons: [{ label: '' }] });
    expect(authority.state.subspace.variables['спросили']).toBe(1);
    t += 100;
    await tick(150);
    expect(live()?.state).toBe(happy.id);
    // «Пока»: the talk is over, the card closes, the NPC hears it.
    guest.send({ type: 'PROMPT_ANSWER', id: second.id, choice: 0 });
    await tick(60);
    expect(prompts().at(-1)!.prompt).toBeNull();
    t += 100;
    await tick(150);
    expect(live()?.talk).toBeUndefined();
    expect(live()?.state).toBe(after.id);
    // Walking off ends a talk too (a while later: a rule never fires twice within a second).
    t += 2000;
    await tick(150);
    guest.send({ type: 'INTERACTION', objectId: 'o_npc', trigger: 'interact' });
    await tick(60);
    expect(live()?.talk).toBeDefined();
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -5.5, y: 0, z: 0 } } });
    await tick(30);
    t += 100;
    await tick(150);
    expect(live()?.talk).toBeUndefined();
    expect(prompts().at(-1)!.prompt).toBeNull();
    authority.close();
  });

  it('a light ball rolls away from a Матия walking into it and keeps rolling; a heavy chair stops', async () => {
    let t = 1_000_000;
    const s = createEmptySubspace('Двор');
    const ball = createSpatialObject('Мяч', 0.3, 0);
    ball.id = 'o_ball';
    ball.size = { w: 0.4, h: 0.4 };
    ball.push = { weight: 'light' };
    const chair = createSpatialObject('Стул', -3, 0);
    chair.id = 'o_chair';
    chair.size = { w: 0.6, h: 1 };
    chair.push = { weight: 'heavy' };
    s.objects.push(ball, chair);
    const { authority } = room(undefined, {}, { now: () => t, subspace: s });
    const guest = rawPeer(authority, known[1]!);
    guest.hello();
    await tick(80);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0, y: 0, z: 0 }, velocity: { x: 2, y: 0, z: 0 }, motion: 'walk' } });
    await tick(30);
    for (let i = 0; i < 3; i++) {
      t += 100;
      await tick(110);
    }
    const x1 = (authority.state.getObject('o_ball') as SpatialObject).position.x;
    expect(x1).toBeGreaterThan(0.6);
    // The Матия walks off; the ball rolls on a bit.
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -5, y: 0, z: 5 } } });
    await tick(30);
    t += 100;
    await tick(110);
    expect((authority.state.getObject('o_ball') as SpatialObject).position.x).toBeGreaterThan(x1);
    // The chair: pushed only while touched.
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: -2.6, y: 0, z: 0 }, velocity: { x: -2, y: 0, z: 0 }, motion: 'walk' } });
    await tick(30);
    t += 100;
    await tick(110);
    const c1 = (authority.state.getObject('o_chair') as SpatialObject).position.x;
    expect(c1).toBeLessThan(-3);
    guest.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 5, y: 0, z: 5 } } });
    await tick(30);
    t += 300;
    await tick(150);
    expect((authority.state.getObject('o_chair') as SpatialObject).position.x).toBe(c1);
    authority.close();
  });
});
