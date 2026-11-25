import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { actionSchema } from '../model/schemas';
import { fxSchema, worldOpSchema } from '../core/ops';
import { createSpatialObject } from '../model/subspace';
import type { InteractionAction } from '../types/interaction';
import { runLogic, type LogicWorld } from './engine';

const room = { width: 12, depth: 12, height: 4.5 };
const player = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false };

function run(actions: InteractionAction[]) {
  const obj = createSpatialObject('Рычаг', 2, -1);
  obj.rules = [{ id: 'r', enabled: true, trigger: { type: 'interact' }, conditions: [], actions, cooldown: 0 }];
  const world: LogicWorld = { objects: [obj], room, vars: {}, ambience: createAmbience(), spawn: { x: 0, y: 0 } };
  return runLogic(world, [{ objectId: obj.id, trigger: 'interact', player, depth: 0 }], { now: 10, cooldowns: new Map() });
}

describe('«Сменить камеру»', () => {
  it('for everyone: the room\'s own camera, one ambienceSet op; «Сразу» cuts', () => {
    const r = run([{ type: 'setCamera', camera: { mode: 'top', tilt: 70 }, instant: true, audience: 'all' }]);
    expect(r.ops).toHaveLength(1);
    const op = r.ops[0]!;
    if (op.op !== 'ambienceSet') throw new Error('expected ambienceSet');
    expect(op.ambience.camera).toEqual({ mode: 'top', tilt: 70 });
    expect(op.cameraInstant).toBe(true);
    expect(worldOpSchema.safeParse(op).success).toBe(true);
  });

  it('for whoever set it off: their own, the room keeps its camera', () => {
    const r = run([{ type: 'setCamera', camera: { mode: 'iso' }, instant: false, audience: 'self' }]);
    expect(r.ops).toEqual([]);
    expect(r.fx).toEqual([{ kind: 'camera', playerId: 'p1', camera: { mode: 'iso' }, instant: false }]);
    expect(fxSchema.safeParse(r.fx[0]).success).toBe(true);
  });

  it('«камера комнаты» for everyone takes everyone\'s own cameras off', () => {
    const r = run([{ type: 'setCamera', camera: null, instant: false, audience: 'all' }]);
    expect(r.ops).toEqual([]);
    expect(r.fx).toEqual([{ kind: 'camera', playerId: null, camera: null, instant: false }]);
  });

  it('the step passes the room schema', () => {
    for (const camera of [null, { mode: 'fixed' as const, yaw: 30, pitch: 40, distance: 9, follow: true }]) {
      expect(actionSchema.safeParse({ type: 'setCamera', camera, instant: false, audience: 'self' }).success).toBe(true);
    }
    expect(actionSchema.safeParse({ type: 'setCamera', camera: { mode: 'nope' }, instant: false, audience: 'all' }).success).toBe(false);
  });
});
