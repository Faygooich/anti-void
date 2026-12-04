import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../model/character';
import { createNpcState } from '../model/npc';
import { pathAt, pathDuration } from '../model/path';
import { createNpcObject, createSpatialObject } from '../model/subspace';
import type { NpcActivity, NpcTransition, NpcWhen } from '../types/npc';
import type { NpcObject } from '../types/subspace';
import { gaitSpeed, stepNpc, testWorld, type BrainEvent } from './npcBrain';

const room = { width: 12, depth: 12, height: 3 };

/** An NPC with the given states (the first is where it starts) and arrows between them by index. */
function npc(activities: NpcActivity[], arrows: [number | 'any', number, NpcWhen][] = []): NpcObject {
  const o = createNpcObject(createDefaultCharacter('Бариста'), 0, 0);
  const states = activities.map((a, i) => createNpcState(`s${i}`, a));
  const transitions: NpcTransition[] = arrows.map(([from, to, when], i) => ({ id: `t${i}`, from: from === 'any' ? 'any' : states[from]!.id, to: states[to]!.id, when }));
  o.npc.brain = { states, start: states[0]!.id, transitions, dialogues: [] };
  return o;
}

/** One step; the NPC it becomes (and, like the authority, a finished walk landed at its end). */
function step(o: NpcObject, now: number, opts: { players?: { id: string; x: number; z: number }[]; events?: BrainEvent[]; objects?: Parameters<typeof testWorld>[1]; random?: () => number } = {}) {
  let cur = o;
  if (cur.path && !cur.path.loop && now >= cur.path.start + pathDuration(cur.path)) {
    const end = cur.path.points.at(-1)!;
    cur = { ...cur, position: { ...cur.position, x: end.x, z: end.z } };
    delete cur.path;
  }
  const r = stepNpc(cur, testWorld(room, opts.objects ?? [cur], opts.players ?? [], now, opts.random), opts.events ?? []);
  return { ...r, o: r.object ?? cur };
}

describe("an NPC's own logic", () => {
  it('comes into its first state on the first step, with that state\'s steps to run', () => {
    const o = npc([{ kind: 'stand' }]);
    o.npc.brain.states[0]!.onEnter = [{ type: 'npcEmote', emote: 'wave' }];
    const r = step(o, 1000);
    expect(r.o.npc.live).toMatchObject({ state: o.npc.brain.start, since: 1000, phase: 'rest' });
    expect(r.entered?.actions).toEqual([{ type: 'npcEmote', emote: 'wave' }]);
    // Nothing new on the next step.
    expect(step(r.o, 1100).entered).toBeNull();
  });

  it('goes to a point at its temperament\'s walk, and «Дошёл» takes it on', () => {
    let o = npc([{ kind: 'goTo', point: { x: 3, z: 0 }, gait: 'walk' }, { kind: 'stand' }], [[0, 1, { type: 'arrived' }]]);
    let r = step(o, 0);
    o = r.o;
    expect(o.path?.speed).toBeCloseTo(gaitSpeed(o, 'walk'));
    expect(o.path?.points.at(-1)).toEqual({ x: 3, z: 0 });
    const end = pathDuration(o.path!);
    r = step(o, end + 1);
    expect(r.o.npc.live?.phase).toBe('done');
    r = step(r.o, end + 101);
    expect(r.o.npc.live?.state).toBe(o.npc.brain.states[1]!.id);
    expect(r.o.position).toMatchObject({ x: 3, z: 0 });
  });

  it('runs faster than it walks', () => {
    const o = npc([{ kind: 'stand' }]);
    expect(gaitSpeed(o, 'run')).toBeGreaterThan(gaitSpeed(o, 'walk'));
  });

  it('a player coming near takes it on, and it follows that player', () => {
    let o = npc([{ kind: 'stand' }, { kind: 'follow', distance: 1, gait: 'walk' }], [[0, 1, { type: 'playerNear', radius: 2 }]]);
    o = step(o, 0).o;
    expect(step(o, 100, { players: [{ id: 'p1', x: 5, z: 0 }] }).entered).toBeNull();
    const r = step(o, 200, { players: [{ id: 'p1', x: 1.5, z: 0 }] });
    expect(r.o.npc.live).toMatchObject({ by: 'p1' });
    // She walks off: it goes after her, stopping a metre short.
    const r2 = step(r.o, 900, { players: [{ id: 'p1', x: 5, z: 0 }] });
    expect(r2.o.path?.points.at(-1)?.x).toBeCloseTo(4, 1);
  });

  it('as its first state, follows the nearest player it notices, with nobody having set it going', () => {
    let o = npc([{ kind: 'follow', distance: 1, gait: 'walk', notice: 6 }]);
    o = step(o, 0, { players: [{ id: 'far', x: 5, z: 0 }, { id: 'near', x: 3, z: 0 }] }).o;
    o = step(o, 600, { players: [{ id: 'far', x: 5, z: 0 }, { id: 'near', x: 3, z: 0 }] }).o;
    expect(o.path?.points.at(-1)?.x).toBeCloseTo(2, 1);
  });

  it('does not see a player beyond its notice radius, and stops when they leave it', () => {
    let o = npc([{ kind: 'follow', distance: 1, gait: 'walk', notice: 4 }]);
    // 5 m away: unseen, it stays.
    o = step(o, 0, { players: [{ id: 'p', x: 5, z: 0 }] }).o;
    o = step(o, 600, { players: [{ id: 'p', x: 5, z: 0 }] }).o;
    expect(o.path).toBeUndefined();
    // Within it: it goes.
    o = step(o, 1200, { players: [{ id: 'p', x: 3, z: 0 }] }).o;
    expect(o.path).toBeDefined();
    // They go out of sight: it stops where it is.
    o = step(o, 1800, { players: [{ id: 'p', x: 11, z: 0 }] }).o;
    expect(o.path).toBeUndefined();
  });

  it('without a notice radius it sees anyone in the room (older NPCs)', () => {
    let o = npc([{ kind: 'follow', distance: 1, gait: 'walk' }]);
    o = step(o, 0, { players: [{ id: 'p', x: 5, z: 0 }] }).o;
    o = step(o, 600, { players: [{ id: 'p', x: 5, z: 0 }] }).o;
    expect(o.path?.points.at(-1)?.x).toBeCloseTo(4, 1);
  });

  it('wanders inside its circle and rests between strolls', () => {
    let o = npc([{ kind: 'wander', center: { x: -2, z: 2 }, radius: 2, pauseMin: 2, pauseMax: 2, gait: 'walk' }]);
    let now = 0;
    for (let i = 0; i < 6; i++) {
      const r = step(o, now);
      o = r.o;
      if (o.path) {
        const to = o.path.points.at(-1)!;
        expect(Math.hypot(to.x + 2, to.z - 2)).toBeLessThanOrEqual(2.01);
        now += pathDuration(o.path) + 10;
      } else {
        expect(o.npc.live?.phase).toBe('rest');
        expect(o.npc.live?.until).toBe(now + 2000);
        now += 2010;
      }
    }
  });

  it('patrols its stops there and back, resting and playing each stop\'s emote', () => {
    const stops = [
      { x: -3, z: 0, pauseMin: 1, pauseMax: 1, emote: 'wave' },
      { x: 0, z: 0, pauseMin: 1, pauseMax: 1, emote: null },
      { x: 3, z: 0, pauseMin: 1, pauseMax: 1, emote: 'jump' },
    ];
    let o = npc([{ kind: 'patrol', stops, mode: 'pingpong', gait: 'walk' }]);
    const visited: number[] = [];
    const emotes: string[] = [];
    let now = 0;
    for (let i = 0; i < 12; i++) {
      const r = step(o, now);
      o = r.o;
      for (const f of r.fx) if (f.kind === 'npcEmote') emotes.push(f.emote);
      if (o.path && o.npc.live?.phase === 'walk') {
        const to = o.path.points.at(-1)!;
        visited.push(stops.findIndex((s) => s.x === to.x));
        now += pathDuration(o.path) + 10;
      } else now += 1010;
    }
    expect(visited.slice(0, 5)).toEqual([0, 1, 2, 1, 0]);
    expect(emotes.slice(0, 3)).toEqual(['wave', 'jump', 'wave']);
  });

  it('sits where it is, or walks up to a chair and sits on it', () => {
    const here = step(npc([{ kind: 'sit', pose: 'sit', objectId: null, gait: 'walk' }]), 0).o;
    expect(here.npc.live).toMatchObject({ pose: 'sit', phase: 'done' });
    const chair = createSpatialObject('Стул', 3, 3);
    chair.id = 'o_chair';
    chair.collision = { enabled: true, width: 0.6, depth: 0.6 };
    chair.hitbox = { mode: 'sprite', rects: [] };
    let o = npc([{ kind: 'sit', pose: 'lie', objectId: 'o_chair', gait: 'run' }]);
    o = step(o, 0, { objects: [chair] }).o;
    expect(o.npc.live?.pose).toBeUndefined();
    expect(o.path).toBeDefined();
    const t = pathDuration(o.path!) + 10;
    o = step(o, t, { objects: [chair] }).o;
    expect(o.npc.live).toMatchObject({ pose: 'lie', phase: 'done' });
    expect(o.position).toMatchObject({ x: 3, z: 3 });
  });

  it('arrows on time, clicks, E, signals and variables; one from «any» never into where it is', () => {
    let o = npc(
      [{ kind: 'stand' }, { kind: 'stand' }, { kind: 'stand' }, { kind: 'stand' }],
      [
        [0, 1, { type: 'after', seconds: 2 }],
        [1, 2, { type: 'interact' }],
        [2, 3, { type: 'signal', name: 'домой' }],
        ['any', 0, { type: 'click' }],
      ],
    );
    const ids = o.npc.brain.states.map((s) => s.id);
    o = step(o, 0).o;
    o = step(o, 1500).o;
    expect(o.npc.live?.state).toBe(ids[0]);
    o = step(o, 2000).o;
    expect(o.npc.live?.state).toBe(ids[1]);
    o = step(o, 2100, { events: [{ type: 'interact', playerId: 'p1' }] }).o;
    expect(o.npc.live).toMatchObject({ state: ids[2], by: 'p1' });
    o = step(o, 2200, { events: [{ type: 'signal', name: 'другое', playerId: '' }] }).o;
    expect(o.npc.live?.state).toBe(ids[2]);
    o = step(o, 2300, { events: [{ type: 'signal', name: 'домой', playerId: '' }] }).o;
    expect(o.npc.live?.state).toBe(ids[3]);
    o = step(o, 2400, { events: [{ type: 'click', playerId: 'p2' }] }).o;
    expect(o.npc.live?.state).toBe(ids[0]);
    // Already there: a click does not start it over.
    const r = step(o, 2500, { events: [{ type: 'click', playerId: 'p2' }] });
    expect(r.entered).toBeNull();
  });

  it('a variable arrow fires when the variable compares so', () => {
    let o = npc([{ kind: 'stand' }, { kind: 'stand' }], [[0, 1, { type: 'var', scope: 'local', name: 'кофе', op: 'gte', value: 3 }]]);
    o = step(o, 0).o;
    o = step({ ...o, localVars: { кофе: 2 } }, 100).o;
    expect(o.npc.live?.state).toBe(o.npc.brain.states[0]!.id);
    o = step({ ...o, localVars: { кофе: 3 } }, 200).o;
    expect(o.npc.live?.state).toBe(o.npc.brain.states[1]!.id);
  });

  it('a walk it is on keeps going where the walk says (it is where pathAt puts it)', () => {
    let o = npc([{ kind: 'goTo', point: { x: 4, z: 4 }, gait: 'walk' }]);
    o = step(o, 0).o;
    const mid = pathAt(o.path!, 500);
    expect(Math.hypot(mid.x, mid.z)).toBeGreaterThan(0.5);
  });
});
