import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { actionSchema } from '../model/schemas';
import { createSpatialObject } from '../model/subspace';
import type { InteractionAction } from '../types/interaction';
import { runLogic, NOBODY, type LogicWorld } from './engine';

const room = { width: 12, depth: 12, height: 4.5 };
const player = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false };

function run(actions: InteractionAction[], who = player) {
  const obj = createSpatialObject('Флажок', 2, -1);
  obj.rules = [{ id: 'r', enabled: true, trigger: { type: 'interact' }, conditions: [], actions, cooldown: 0 }];
  const world: LogicWorld = { objects: [obj], room, vars: {}, ambience: createAmbience(), spawn: { x: 6, y: -6 } };
  return runLogic(world, [{ objectId: obj.id, trigger: 'interact', player: who, depth: 0 }], { now: 10, cooldowns: new Map() });
}

describe('«Изменить точку спавна»', () => {
  it('for everyone: one spawnSet op, kept on the floor and under the ceiling', () => {
    const r = run([{ type: 'setSpawn', mode: 'room', x: 3, z: -2, y: 9 }]);
    expect(r.ops).toEqual([{ op: 'spawnSet', spawn: { x: 3, y: -2, h: 4.5 } }]);
    expect(r.ownSpawns).toEqual([]);
  });

  it('a point outside the room comes back inside it', () => {
    const r = run([{ type: 'setSpawn', mode: 'room', x: 40, z: 5 }]);
    const op = r.ops[0];
    if (op?.op !== 'spawnSet') throw new Error('expected spawnSet');
    // The room stands round its middle: 40 m to the side stops at its wall, z stays as typed.
    expect(op.spawn.x).toBeLessThanOrEqual(room.width / 2);
    expect(op.spawn.y).toBe(5);
  });

  it('for whoever set it off: their own point, measured from the object; the room keeps its own', () => {
    const r = run([{ type: 'setSpawn', mode: 'player', x: 1, z: 1, relative: true }]);
    expect(r.ops).toEqual([]);
    expect(r.ownSpawns).toHaveLength(1);
    expect(r.ownSpawns[0]!.playerId).toBe('p1');
    expect(r.ownSpawns[0]!.spawn).not.toBeNull();
  });

  it('back to the usual drops their own point', () => {
    expect(run([{ type: 'setSpawn', mode: 'reset', x: 0, z: 0 }]).ownSpawns).toEqual([{ playerId: 'p1', spawn: null }]);
  });

  it('nobody (the room clock) has no own point to move', () => {
    expect(run([{ type: 'setSpawn', mode: 'player', x: 1, z: 1 }], NOBODY).ownSpawns).toEqual([]);
  });

  it('the step passes the room schema', () => {
    expect(actionSchema.safeParse({ type: 'setSpawn', mode: 'player', x: 1, z: 2, y: 0.5, relative: true }).success).toBe(true);
    expect(actionSchema.safeParse({ type: 'setSpawn', mode: 'nobody', x: 1, z: 2 }).success).toBe(false);
  });
});
