import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { easeAt, pathAt, pathDuration } from '../model/path';
import { fxSchema } from '../core/ops';
import { ruleSchema } from '../model/schemas';
import { createSpatialObject } from '../model/subspace';
import type { InteractionRule } from '../types/interaction';
import type { SpatialObject, SubspaceObject } from '../types/subspace';
import { runLogic } from './engine';
import { objectColliders } from '../game/objects/colliders';

const room = { width: 12, depth: 12, height: 4.5 };
const guest = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false };
let n = 0;
const rule = (r: Partial<InteractionRule>): InteractionRule => ({ id: `l${++n}`, enabled: true, trigger: { type: 'interact' }, conditions: [], actions: [], cooldown: 0, ...r });
function thing(rules: InteractionRule[]): SpatialObject {
  const o = createSpatialObject('Бариста', 0, 0);
  o.rules = rules;
  return o;
}
const fire = (o: SubspaceObject, clock = 1000) => runLogic({ objects: [o], room, vars: {}, ambience: createAmbience() }, [{ objectId: o.id, trigger: 'interact', player: guest, depth: 0 }], { now: 10, cooldowns: new Map(), clock });
const after = (r: ReturnType<typeof fire>) => {
  const op = r.ops.find((x) => x.op === 'objectUpdate');
  return op?.op === 'objectUpdate' ? (op.object as SpatialObject) : undefined;
};

describe('walks', () => {
  it('goes along the points at its speed, then stands at the last one', () => {
    const path = { points: [{ x: 0, z: 0 }, { x: 3, z: 0 }, { x: 3, z: 4 }], start: 1000, speed: 1, loop: false };
    expect(pathAt(path, 1000)).toMatchObject({ x: 0, z: 0, done: false });
    expect(pathAt(path, 2500)).toMatchObject({ x: 1.5, z: 0, dx: 3, dz: 0 });
    expect(pathAt(path, 6000)).toMatchObject({ x: 3, z: 2 });
    expect(pathAt(path, 9000)).toMatchObject({ x: 3, z: 4, done: true });
    expect(pathDuration(path)).toBe(7000);
  });

  it('going round: comes back from the last stop to the first, never ends', () => {
    const path = { points: [{ x: 0, z: 0 }, { x: 1, z: 0 }, { x: 2, z: 0 }], start: 0, speed: 1, loop: true };
    // 1 m to the first stop, then a 2 m lap (1 → 2 → back to 1).
    expect(pathAt(path, 2500)).toMatchObject({ x: 1.5, done: false });
    expect(pathAt(path, 2500 + 2000)).toMatchObject({ x: 1.5, done: false });
    expect(pathDuration(path)).toBe(Infinity);
  });

  it('a rule starts a walk from where the object is; "Остановиться" leaves it where the walk got to', () => {
    const o = thing([rule({ actions: [{ type: 'walkRoute', points: [{ x: 4, z: 0 }], loop: false, speed: 2 }] })]);
    const walking = after(fire(o, 5000))!;
    expect(walking.path).toEqual({ points: [{ x: 0, z: 0 }, { x: 4, z: 0 }], start: 5000, speed: 2, loop: false });
    walking.rules = [rule({ actions: [{ type: 'stopWalking' }] })];
    const stopped = after(fire(walking, 6000))!;
    expect(stopped.path).toBeUndefined();
    expect(stopped.position.x).toBe(2);
  });
});

describe('glides', () => {
  it('a move, a turn, a size and a fade carry how long they take; without seconds it is at once', () => {
    const o = thing([
      rule({
        actions: [
          { type: 'turnObject', relative: true, degrees: 90, seconds: 1, ease: 'smooth' },
          { type: 'resizeObject', multiply: true, scale: 2, seconds: 1, ease: 'bounce' },
          { type: 'fadeObject', opacity: 0.25, seconds: 2, ease: 'out' },
        ],
      }),
    ]);
    const r = after(fire(o, 7000))!;
    expect(r).toMatchObject({ rotation: 90, scale: 2, opacity: 0.25, glide: { seconds: 2, ease: 'out', at: 7000 } });
    r.rules = [rule({ actions: [{ type: 'moveObject', relative: true, x: 1, y: 0, z: 0 }] })];
    expect(after(fire(r))!.glide).toBeUndefined();
  });

  it('a turn rule leaves the collider turned (or standing, unticked)', () => {
    const o = thing([rule({ actions: [{ type: 'turnObject', relative: true, degrees: 90, seconds: 0, ease: 'smooth' }] })]);
    o.collision = { enabled: true, width: 2, depth: 0.5 };
    const r = after(fire(o, 1))!;
    const [box] = objectColliders(r as SpatialObject);
    expect(box!.maxZ - box!.minZ).toBeCloseTo(2);
  });

  it('eases: even, soft, with a bounce that overshoots and settles', () => {
    expect(easeAt('linear', 0.25)).toBe(0.25);
    expect(easeAt('smooth', 0.5)).toBe(0.5);
    expect(easeAt('in', 0.5)).toBe(0.25);
    expect(easeAt('out', 0.5)).toBe(0.75);
    expect(easeAt('bounce', 0.7)).toBeGreaterThan(1);
    expect(easeAt('bounce', 1)).toBe(1);
  });
});

describe('the Матия and NPCs', () => {
  it('sits on the object, drinks, freezes, looks; an NPC plays an emote', () => {
    const chair = thing([
      rule({
        actions: [
          { type: 'sitOn', pose: 'sit', facing: -1 },
          { type: 'matiaEmote', emote: 'drink', activity: '', seconds: 0 },
          { type: 'freezePlayer', seconds: 2 },
          { type: 'lookAt' },
          { type: 'npcEmote', emote: 'wave' },
        ],
      }),
    ]);
    chair.position = { x: 2, y: 0, z: -1 };
    const kinds = fire(chair).fx.map((f) => f.kind);
    // Not an NPC: no NPC emote.
    expect(kinds).toEqual(['pose', 'emote', 'freeze', 'lookAt']);
    // Older steps have no layer: the Матия draws over its chair. The seat is halfway up the chair's picture.
    expect(fire(chair).fx[0]).toEqual({ kind: 'pose', playerId: 'p1', emote: 'sitDown', x: 2, y: (chair.size.h * chair.scale) / 2, z: -1, facing: -1, over: chair.id });
  });

  it('sits at its own point (from the object, Y the seat height), drawn over the stool or by distance; the format keeps it', () => {
    const sit = { type: 'sitOn' as const, pose: 'sit' as const, facing: 1, atPoint: true, relative: true, x: 0.1, y: 0.6, z: -0.2 };
    const stool = thing([rule({ actions: [sit] })]);
    stool.position = { x: 2, y: 0, z: -1 };
    expect(fire(stool).fx[0]).toEqual({ kind: 'pose', playerId: 'p1', emote: 'sitDown', x: 2.1, y: 0.6, z: -1.2, facing: 1, over: stool.id });
    stool.rules = [rule({ actions: [{ ...sit, relative: false, layer: 'auto' }] })];
    expect(fire(stool).fx[0]).toEqual({ kind: 'pose', playerId: 'p1', emote: 'sitDown', x: 0.1, y: 0.6, z: -0.2, facing: 1 });
    const r = rule({ actions: [{ ...sit, layer: 'over' }] });
    expect(ruleSchema.parse(r)).toEqual(r);
    // and the seat's height and its object reach the player's screen
    stool.rules = [rule({ actions: [sit] })];
    const fx = fire(stool).fx[0]!;
    expect(fxSchema.parse(fx)).toEqual(fx);
  });

  it('keeps the new steps and object fields', () => {
    const r = rule({
      trigger: { type: 'arrived' },
      actions: [
        { type: 'walkTo', relative: true, x: 1, z: 2, speed: 1.4 },
        { type: 'showMenu', title: '', text: 'Привет!', buttons: [{ label: 'Кофе', price: '', image: null, signal: 'кофе' }], speaker: true },
      ],
    });
    expect(ruleSchema.parse(r)).toEqual(r);
  });
});
