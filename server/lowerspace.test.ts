import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DREAD, LOWERSPACE } from '../src/config/lowerspace';
import { PROTOCOL_VERSION } from '../src/config/net';
import { createDefaultCharacter } from '../src/model/character';
import { cubeletsInCell, lowerDread, lowerTimeline, spawnPoint } from '../src/model/lowerspace';
import { createEmptySubspace } from '../src/model/subspace';
import { createLoopbackPair, type Link } from '../src/network/link';
import { parseServerMessage, type ServerMessage } from '../src/network/protocol';
import { AppDatabase } from './db';
import { FsAssetRepository } from './fsAssets';
import { LowerspaceAuthority } from './lowerspace';
import { RoomRegistry } from './rooms';

const tick = () => new Promise((r) => setTimeout(r, 5));

/** A bare client: says HELLO, collects what comes back, sends what it is told. */
function peer(lower: LowerspaceAuthority, id: string) {
  const [server, client] = createLoopbackPair();
  const got: ServerMessage[] = [];
  client.onMessage = (d) => {
    const m = typeof d === 'string' ? parseServerMessage(d) : null;
    if (m) got.push(m);
  };
  lower.addPeer(server, { id, username: id });
  const send = (m: object) => client.send(JSON.stringify(m));
  send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: id, token: null, room: LOWERSPACE.room, password: null, character: createDefaultCharacter(id) });
  const move = (x: number, z: number) => send({ type: 'PLAYER_MOVE', s: { position: { x, y: 0, z }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'idle', emote: null } });
  const of = <T extends ServerMessage['type']>(type: T) => got.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
  return { client, got, send, move, of };
}

afterEach(() => vi.useRealTimers());

describe('spawnPoint', () => {
  it('is the same spot for a subspace every time, inside the circle where people can meet', () => {
    expect(spawnPoint('s_abc123')).toEqual(spawnPoint('s_abc123'));
    expect(spawnPoint('s_abc123')).not.toEqual(spawnPoint('s_abc124'));
    for (let i = 0; i < 200; i++) {
      const p = spawnPoint(`s_room${i}`);
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(LOWERSPACE.spawnRadius);
    }
  });
});

describe('lowerTimeline', () => {
  it('runs 4:13 of walk, the 90.185 s box, 5 s of silence, the crack in the last half second', () => {
    const t = lowerTimeline(1000, LOWERSPACE.walkMs);
    expect(t.box).toBe(1000 + 253_000);
    expect(t.silence).toBe(t.box + 90_185);
    expect(t.end - 1000).toBe(348_185);
    expect(t.end - t.crack).toBe(500);
  });
});

describe('lowerDread', () => {
  const walk = LOWERSPACE.walkMs;
  it('starts mild, climbs slowly to the box, then rises steeply over its fade to the peak', () => {
    expect(lowerDread(0, walk, 0)).toEqual(DREAD.start);
    const before = lowerDread(0, walk, walk - 1);
    expect(before.vanish).toBeCloseTo(DREAD.box.vanish, 1);
    expect(before.lagEvery[1]).toBeCloseTo(DREAD.box.lagEvery[1], 1);
    // The walk's whole climb is small next to what the first seconds of the box bring.
    const early = lowerDread(0, walk, walk + 4000);
    expect(DREAD.start.vanish - before.vanish).toBeLessThan(before.vanish - early.vanish);
    const peak = lowerDread(0, walk, walk + LOWERSPACE.boxFadeMs);
    const same = (d: typeof peak) => expect(JSON.parse(JSON.stringify(d, (_, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v)))).toEqual(DREAD.peak);
    same(peak);
    same(lowerDread(0, walk, walk + LOWERSPACE.boxMs));
  });
  it('never gets milder as time goes on', () => {
    let last = lowerDread(0, walk, 0);
    for (let t = 1000; t <= walk + LOWERSPACE.boxFadeMs; t += 1000) {
      const d = lowerDread(0, walk, t);
      expect(d.vanish).toBeLessThanOrEqual(last.vanish);
      expect(d.distance[0]).toBeLessThanOrEqual(last.distance[0]);
      expect(d.shadeEvery[1]).toBeLessThanOrEqual(last.shadeEvery[1]);
      expect(d.lagEvery[1]).toBeLessThanOrEqual(last.lagEvery[1]);
      last = d;
    }
  });
});

describe('LowerspaceAuthority', () => {
  it('a runner catching her ends the stay at once with no «Тьма», but not after the box has played out', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
    const finished: string[] = [];
    const lower = new LowerspaceAuthority({ walkMs: 1000, hooks: { finished: (id) => finished.push(id) } });
    lower.grantPass('u_a', 's_x');
    lower.grantPass('u_b', 's_x');
    const a = peer(lower, 'u_a');
    const b = peer(lower, 'u_b');
    await vi.advanceTimersByTimeAsync(10);
    a.send({ type: 'LOWER_CAUGHT' });
    await vi.advanceTimersByTimeAsync(10);
    expect(a.of('KICKED')[0]?.reason).toBe('lowerspace');
    expect(lower.hasPlayer('u_a')).toBe(false);
    // Out for good: the stay's own end finds nobody and gives nothing.
    // The other one is late: the silence has begun, and a catch no longer counts.
    const { silence, end } = lowerTimeline(0, 1000);
    for (let t = 10; t < silence + 100; t += 3000) {
      b.send({ type: 'PING', t: 0 });
      await vi.advanceTimersByTimeAsync(Math.min(3000, silence + 100 - t));
    }
    b.send({ type: 'LOWER_CAUGHT' });
    await vi.advanceTimersByTimeAsync(10);
    expect(b.of('KICKED').length).toBe(0);
    for (let t = silence + 110; t < end + 200; t += 3000) {
      b.send({ type: 'PING', t: 0 });
      await vi.advanceTimersByTimeAsync(Math.min(3000, end + 200 - t));
    }
    expect(finished).toEqual(['u_b']);
    lower.close();
  });

  it('lets nobody in without a pass, and a pass only once', async () => {
    const lower = new LowerspaceAuthority();
    const stranger = peer(lower, 'u_a');
    await tick();
    expect(stranger.of('ERROR')[0]?.code).toBe('roomNotFound');
    expect(lower.playerCount).toBe(0);

    lower.grantPass('u_b', 's_origin1');
    const b = peer(lower, 'u_b');
    await tick();
    expect(b.of('LOWERSPACE')[0]?.spawn).toEqual(spawnPoint('s_origin1'));
    expect(b.of('ROOM_STATE')[0]?.room.id).toBe(LOWERSPACE.id);
    b.client.close();
    await tick();
    const again = peer(lower, 'u_b');
    await tick();
    expect(again.of('ERROR')[0]?.code).toBe('roomNotFound');
    lower.close();
  });

  it('hands the newcomer a few Матии of other players for the figures far off', async () => {
    const pool = Array.from({ length: 12 }, (_, i) => createDefaultCharacter(`shade${i}`));
    const asked: string[] = [];
    const lower = new LowerspaceAuthority({ hooks: { shades: (id) => (asked.push(id), pool) } });
    lower.grantPass('u_a', 's_x');
    const a = peer(lower, 'u_a');
    await tick();
    expect(asked).toEqual(['u_a']);
    expect(a.of('LOWERSPACE')[0]?.shades.map((c) => c.name)).toEqual(pool.slice(0, LOWERSPACE.shades).map((c) => c.name));
    lower.close();
  });

  it('a snocubelet kicked by one flies for everyone near, and a newcomer learns where it lies', async () => {
    vi.useFakeTimers();
    let home = null;
    for (let cx = 0; !home; cx++) home = cubeletsInCell(cx, 0).find((c) => c.y === c.w / 2) ?? null;
    const lower = new LowerspaceAuthority();
    lower.grantPass('u_a', 's_x');
    lower.grantPass('u_b', 's_x');
    const a = peer(lower, 'u_a');
    const b = peer(lower, 'u_b');
    await vi.advanceTimersByTimeAsync(5);
    a.move(home.x - 20, home.z);
    b.move(home.x - 30, home.z);
    await vi.advanceTimersByTimeAsync(5);
    a.send({ type: 'PLAYER_MOVE', s: { position: { x: home.x - 0.5, y: 0, z: home.z }, velocity: { x: 3, y: 0, z: 0 }, facing: 1, motion: 'walk', emote: null } });
    await vi.advanceTimersByTimeAsync(500);
    const seen = b.of('CUBELETS').flatMap((m) => m.c).filter((c) => c.id === home.id);
    expect(seen.length).toBeGreaterThan(3);
    expect(seen.at(-1)!.x).toBeGreaterThan(home.x + 0.5);
    await vi.advanceTimersByTimeAsync(30_000);
    const rest = b.of('CUBELETS').flatMap((m) => m.c).filter((c) => c.id === home.id).at(-1)!;
    expect(rest.vx).toBe(0);
    expect(rest.vy).toBe(0);
    lower.grantPass('u_c', 's_x');
    const c = peer(lower, 'u_c');
    await vi.advanceTimersByTimeAsync(5);
    c.move(rest.x - 10, rest.z);
    await vi.advanceTimersByTimeAsync(5);
    expect(c.of('CUBELETS').flatMap((m) => m.c).find((m) => m.id === home.id)).toMatchObject({ x: rest.x, z: rest.z });
    lower.close();
  });

  it('a pass runs out', async () => {
    let now = 1_000_000;
    const lower = new LowerspaceAuthority({ now: () => now });
    lower.grantPass('u_a', 's_x');
    now += LOWERSPACE.passMs + 1;
    expect(lower.hasPass('u_a')).toBe(false);
    lower.close();
  });

  it('players see and hear only each other when near', async () => {
    const lower = new LowerspaceAuthority();
    lower.grantPass('u_a', 's_same');
    lower.grantPass('u_b', 's_same');
    lower.grantPass('u_c', 's_other');
    const a = peer(lower, 'u_a');
    await tick();
    const b = peer(lower, 'u_b');
    await tick();
    // B came down where A stands: B's snapshot has A, A hears of B.
    expect(b.of('ROOM_STATE')[0]?.players.map((p) => p.info.id)).toEqual(['u_a']);
    expect(a.of('PLAYER_JOIN').map((m) => m.player.id)).toEqual(['u_b']);
    const c = peer(lower, 'u_c');
    await tick();
    const at = spawnPoint('s_same');
    const far = Math.hypot(spawnPoint('s_other').x - at.x, spawnPoint('s_other').z - at.z) > LOWERSPACE.sightLost;
    if (far) expect(c.of('ROOM_STATE')[0]?.players).toEqual([]);

    a.send({ type: 'CHAT', text: 'кто здесь' });
    await tick();
    expect(b.of('CHAT').map((m) => m.message.text)).toEqual(['кто здесь']);
    expect(a.of('CHAT').length).toBe(1);
    if (far) expect(c.of('CHAT')).toEqual([]);

    // A walks off into the dark: past the sight they lose each other.
    a.move(at.x + LOWERSPACE.sightLost + 5, at.z);
    await tick();
    expect(b.of('PLAYER_LEAVE').map((m) => m.playerId)).toEqual(['u_a']);
    a.send({ type: 'CHAT', text: 'эй' });
    await tick();
    expect(b.of('CHAT').length).toBe(1);
    // And back: they meet again.
    a.move(at.x + 10, at.z);
    await tick();
    expect(b.of('PLAYER_JOIN').map((m) => m.player.id)).toEqual(['u_a']);
    lower.close();
  });

  it('the stay ends on its own: «Тьма», then out; a stay cut short gives nothing', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval', 'Date'] });
    const finished: string[] = [];
    const lower = new LowerspaceAuthority({ walkMs: 1000, hooks: { finished: (id) => finished.push(id) } });
    lower.grantPass('u_a', 's_x');
    lower.grantPass('u_b', 's_x');
    const a = peer(lower, 'u_a');
    const b = peer(lower, 'u_b');
    await vi.advanceTimersByTimeAsync(10);
    b.client.close();
    // A live client pings every few seconds; a silent one would be dropped long before the end.
    const end = lowerTimeline(0, 1000).end;
    for (let t = 10; t < end - 100; t += 3000) {
      a.send({ type: 'PING', t: 0 });
      await vi.advanceTimersByTimeAsync(Math.min(3000, end - 100 - t));
    }
    expect(finished).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    expect(finished).toEqual(['u_a']);
    expect(a.of('KICKED')[0]?.reason).toBe('lowerspace');
    expect(lower.playerCount).toBe(0);
    lower.close();
  });
});

describe('the way down', () => {
  it('a room gives the pass only to someone out as far as the void goes, and the room lets them go', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'anti-void-lower-'));
    const db = new AppDatabase(':memory:');
    const rooms = new RoomRegistry(db, new FsAssetRepository(dir), 60_000, 60_000);
    const owner = (await db.createUser('owner', 'secret-pass'))!;
    const player = (await db.createUser('player', 'secret-pass'))!;
    const room = db.createSubspace(owner.id, 'room_a', createEmptySubspace('A'))!;
    const member = { id: player.id, username: player.username };
    const [server, link] = createLoopbackPair();
    expect(rooms.join('room_a', server, member)).toBe(true);
    const got: ServerMessage[] = [];
    link.onMessage = (d) => {
      const m = typeof d === 'string' ? parseServerMessage(d) : null;
      if (m) got.push(m);
    };
    const send = (m: object) => link.send(JSON.stringify(m));
    const at = (x: number) => send({ type: 'PLAYER_MOVE', s: { position: { x, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'idle', emote: null } });
    send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: 'x', token: null, room: 'room_a', password: null, character: createDefaultCharacter('P') });
    await tick();
    const width = createEmptySubspace('A').room.width;
    // Only 50 m out: no pass.
    at(width / 2 + 50);
    send({ type: 'LOWER_ENTER' });
    await tick();
    expect(got.some((m) => m.type === 'LOWER_PASS')).toBe(false);
    expect(rooms.lower.hasPass(player.id)).toBe(false);
    // As far as the void goes: the pass.
    at(width / 2 + LOWERSPACE.transfer + 1);
    send({ type: 'LOWER_ENTER' });
    await tick();
    expect(got.some((m) => m.type === 'LOWER_PASS')).toBe(true);

    const [lowServer, lowLink] = createLoopbackPair();
    const down: ServerMessage[] = [];
    lowLink.onMessage = (d) => {
      const m = typeof d === 'string' ? parseServerMessage(d) : null;
      if (m) down.push(m);
    };
    expect(rooms.joinLower(lowServer, member)).toBe(true);
    lowLink.send(JSON.stringify({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: 'x', token: null, room: LOWERSPACE.room, password: null, character: createDefaultCharacter('P') }));
    await tick();
    expect(down.find((m) => m.type === 'LOWERSPACE')).toMatchObject({ spawn: spawnPoint(room.id) });
    // One account, one place: the room shows them out.
    expect(got.find((m) => m.type === 'KICKED')).toMatchObject({ reason: 'elsewhere' });
    expect(rooms.whereIsEveryone().get(player.id)?.[0]?.lower).toBe(true);
    expect(rooms.playersOnline).toBe(1);
    // The pass is spent: a second way in is shut.
    const [again] = createLoopbackPair();
    expect(rooms.joinLower(again, member)).toBe(false);
    rooms.lower.close();
  });

  it('no room hands out passes it has no right to: positions past the void are not believed', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'anti-void-lower-'));
    const db = new AppDatabase(':memory:');
    const rooms = new RoomRegistry(db, new FsAssetRepository(dir), 60_000, 60_000);
    const owner = (await db.createUser('owner', 'secret-pass'))!;
    db.createSubspace(owner.id, 'room_b', createEmptySubspace('B'));
    const member = { id: owner.id, username: owner.username };
    const [server, link] = createLoopbackPair();
    rooms.join('room_b', server, member);
    const send = (m: object) => (link as Link).send(JSON.stringify(m));
    send({ type: 'HELLO', proto: PROTOCOL_VERSION, playerId: 'x', token: null, room: 'room_b', password: null, character: createDefaultCharacter('P') });
    await tick();
    send({ type: 'PLAYER_MOVE', s: { position: { x: 4000, y: 0, z: 0 }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'idle', emote: null } });
    send({ type: 'LOWER_ENTER' });
    await tick();
    expect(rooms.lower.hasPass(owner.id)).toBe(false);
    rooms.lower.close();
  });
});
