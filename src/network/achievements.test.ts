import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '../config/net';
import { createDefaultCharacter } from '../model/character';
import { createBoardObject, createEmptySubspace, createSpatialObject } from '../model/subspace';
import { runLogic } from '../interaction/engine';
import { createAmbience } from '../model/ambience';
import type { VarValue } from '../types/interaction';
import type { RoomMember } from '../types/room';
import type { Achievement } from '../types/subspace';
import { defaultAccess } from './authority/access';
import { RoomAuthority, type BoardEntry } from './authority/RoomAuthority';
import type { AssetRepository } from './assetTransfer';
import { createLoopbackPair } from './link';
import type { ClientMessage, ServerMessage } from './protocol';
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

const tick = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const OWNER: RoomMember = { id: 'u_owner', username: 'owner' };
const MASHA: RoomMember = { id: 'u_masha', username: 'masha' };
const idle = { velocity: { x: 0, y: 0, z: 0 }, facing: 1 as const, motion: 'idle' as const, emote: null };
const coffee: Achievement = { id: 'a_coffee', name: 'Выпил 10 капучино', description: 'Десять капучино', image: null };

function setup(stored: BoardEntry[] = []) {
  const vars = new Map<string, Record<string, VarValue>>();
  const granted: { userId: string; id: string }[] = [];
  const have = new Map<string, string[]>([['u_masha', []]]);
  const seen: [string, string][] = [];
  const renamed: [string, string][] = [];
  const subspace = createEmptySubspace('Кафе');
  subspace.varDefs = [{ name: 'капучино', scope: 'player', initial: 0, remember: true }];
  subspace.achievements = [coffee];
  const counter = createSpatialObject('Стойка', 0, 0);
  counter.id = 'o_counter';
  counter.rules = [
    { id: 'drink', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'setVar', scope: 'player', name: 'капучино', op: 'add', value: 1 }], cooldown: 0 },
    {
      id: 'ten',
      enabled: true,
      trigger: { type: 'varChanged', scope: 'player', name: 'капучино' },
      conditions: [{ type: 'variable', scope: 'player', name: 'капучино', op: 'gte', value: 2 }],
      actions: [{ type: 'giveAchievement', achievement: coffee.id }],
      cooldown: 0,
    },
  ];
  const board = createBoardObject('Постоянные гости', 2, 0, 'капучино');
  board.id = 'o_board';
  board.board!.top = 3;
  subspace.objects = [counter, board];
  const authority = new RoomAuthority({
    room: { id: 's_cafe', handle: 'cafe', name: 'Кафе' },
    subspace,
    assets: new MemoryAssets(),
    access: defaultAccess(OWNER.id),
    hooks: {
      verifyPassword: async () => false,
      hashPassword: async (p) => p,
      resolveMembers: async () => [],
      claimHandle: async () => true,
      playerVars: {
        load: async (id) => ({ ...(vars.get(id) ?? {}) }),
        save: (id, name, value) => {
          if (value !== null) vars.set(id, { ...(vars.get(id) ?? {}), [name]: value });
        },
        reset: () => {},
        rename: (from, to) => renamed.push([from, to]),
        top: async (_name, limit) => stored.slice(0, limit),
        seen: (id, name) => seen.push([id, name]),
      },
      achievements: {
        load: async (id) => [...(have.get(id) ?? [])],
        grant: (id, a) => {
          granted.push({ userId: id, id: a.id });
          have.set(id, [...(have.get(id) ?? []), a.id]);
        },
      },
    },
  });
  return { authority, granted, seen, renamed };
}

function peer(authority: RoomAuthority, member: RoomMember) {
  const [a, c] = createLoopbackPair();
  authority.addPeer(a, member);
  const received: ServerMessage[] = [];
  c.onMessage = (d) => {
    if (typeof d === 'string') received.push(JSON.parse(d) as ServerMessage);
  };
  const send = (msg: ClientMessage) => c.send(JSON.stringify(msg));
  send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: member.id, token: null, room: 'cafe', password: null, character: createDefaultCharacter(member.username === 'masha' ? 'Маша' : 'Хозяин') });
  const all = <T extends ServerMessage['type']>(type: T) => received.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  return { link: c, received, send, all };
}

describe('achievements', () => {
  it('a rule gives one once: kept with the account, a card for the player, a chat line for everyone', async () => {
    const { authority, granted } = setup();
    const owner = peer(authority, OWNER);
    const masha = peer(authority, MASHA);
    await tick(80);
    masha.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    for (let i = 0; i < 3; i++) {
      masha.send({ type: 'INTERACTION', objectId: 'o_counter', trigger: 'interact' });
      // Past the rule's shortest cooldown.
      await tick(300);
    }
    expect(granted).toEqual([{ userId: 'u_masha', id: 'a_coffee' }]);
    expect(masha.all('ACHIEVEMENT_EARNED')).toHaveLength(1);
    expect(owner.all('ACHIEVEMENT_EARNED')[0]).toMatchObject({ playerId: 'u_masha', username: 'masha', name: 'Маша', achievement: { name: 'Выпил 10 капучино' } });
  });

  it('an achievement earned on an earlier visit is not given again', async () => {
    const { authority, granted } = setup();
    // Earned before (the store has it).
    const m1 = peer(authority, MASHA);
    await tick(80);
    m1.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    m1.send({ type: 'INTERACTION', objectId: 'o_counter', trigger: 'interact' });
    await tick(300);
    m1.send({ type: 'INTERACTION', objectId: 'o_counter', trigger: 'interact' });
    await tick(300);
    m1.link.close();
    await tick(60);
    const m2 = peer(authority, MASHA);
    await tick(80);
    m2.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    m2.send({ type: 'INTERACTION', objectId: 'o_counter', trigger: 'interact' });
    await tick(300);
    expect(granted).toHaveLength(1);
    expect(m2.all('ACHIEVEMENT_EARNED')).toHaveLength(0);
  });

  it('"есть достижение" passes for whoever has it, also for one given earlier in the same run', () => {
    const o = createSpatialObject('x', 0, 0);
    o.rules = [
      { id: 'a', enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [{ type: 'giveAchievement', achievement: 'a1' }, { type: 'giveAchievement', achievement: 'a1' }], cooldown: 0 },
      { id: 'b', enabled: true, trigger: { type: 'interact' }, conditions: [{ type: 'hasAchievement', achievement: 'a1' }], actions: [{ type: 'showText', text: 'уже есть', seconds: 1 }], cooldown: 0 },
    ];
    const world = { objects: [o], room: { width: 10, depth: 10, height: 4 }, vars: {}, ambience: createAmbience() };
    const player = { id: 'p', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false };
    const r = runLogic(world, [{ objectId: o.id, trigger: 'interact', player, depth: 0 }], { now: 1, cooldowns: new Map() });
    expect(r.achievements).toEqual([{ playerId: 'p', id: 'a1', objectId: o.id }]);
    expect(r.fx.some((f) => f.kind === 'text')).toBe(true);
    const had = runLogic(world, [{ objectId: o.id, trigger: 'interact', player: { ...player, achievements: ['a1'] }, depth: 0 }], { now: 2, cooldowns: new Map() });
    expect(had.achievements).toEqual([]);
  });
});

describe('leaderboards', () => {
  it('the stored top, with those inside as they are now; the Матия a player came as is kept', async () => {
    const { authority, seen } = setup([
      { playerId: 'u_old', username: 'old', name: 'Старожил', value: 9 },
      { playerId: 'u_masha', username: 'masha', name: 'Маша', value: 1 },
      { playerId: 'u_low', username: 'low', name: 'Новичок', value: 0 },
    ]);
    const masha = peer(authority, MASHA);
    await tick(400);
    expect(seen).toContainEqual(['u_masha', 'Маша']);
    masha.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    for (let i = 0; i < 3; i++) {
      masha.send({ type: 'INTERACTION', objectId: 'o_counter', trigger: 'interact' });
      // Past the rule's shortest cooldown.
      await tick(300);
    }
    await tick(400);
    const boards = masha.all('BOARDS').at(-1)?.boards;
    expect(boards?.o_board).toEqual([
      { username: 'old', name: 'Старожил', value: 9 },
      { username: 'masha', name: 'Маша', value: 3 },
      { username: 'low', name: 'Новичок', value: 0 },
    ]);
  });
});

describe('renaming a variable', () => {
  it('an old Russian name becomes a Latin one everywhere: rules, the board, the list, everyone’s values', async () => {
    const { authority, renamed } = setup();
    const owner = peer(authority, OWNER);
    const masha = peer(authority, MASHA);
    await tick(80);
    masha.send({ type: 'PLAYER_MOVE', s: { ...idle, position: { x: 0.5, y: 0, z: 0 } } });
    await tick();
    masha.send({ type: 'INTERACTION', objectId: 'o_counter', trigger: 'interact' });
    await tick(300);
    owner.send({ type: 'VAR_RENAME', scope: 'player', from: 'капучино', to: 'cappuccinos' });
    await tick(80);
    const s = authority.state.subspace;
    expect(JSON.stringify(s.objects)).not.toContain('капучино');
    expect((s.objects.find((o) => o.id === 'o_board') as ThingObject).board!.name).toBe('cappuccinos');
    expect(s.varDefs).toEqual([{ name: 'cappuccinos', scope: 'player', initial: 0, remember: true }]);
    expect(renamed).toEqual([['капучино', 'cappuccinos']]);
    expect(owner.all('PLAYER_VARS').at(-1)!.players['u_masha']).toEqual({ cappuccinos: 1 });
    // The rules go on counting under the new name.
    masha.send({ type: 'INTERACTION', objectId: 'o_counter', trigger: 'interact' });
    await tick(300);
    expect(owner.all('PLAYER_VARS').at(-1)!.players['u_masha']).toEqual({ cappuccinos: 2 });
  });

  it('refuses a name that is not Latin, is reserved, or comes from someone who can’t edit', async () => {
    const { authority } = setup();
    const owner = peer(authority, OWNER);
    const masha = peer(authority, MASHA);
    await tick(80);
    const before = JSON.stringify(authority.state.subspace);
    owner.send({ type: 'VAR_RENAME', scope: 'player', from: 'капучино', to: 'кофе' });
    owner.send({ type: 'VAR_RENAME', scope: 'player', from: 'капучино', to: 'nick' });
    masha.send({ type: 'VAR_RENAME', scope: 'player', from: 'капучино', to: 'coffee' });
    await tick(80);
    expect(JSON.stringify(authority.state.subspace)).toBe(before);
  });
});
