import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from '../model/character';
import { createAmbience } from '../model/ambience';
import { createNpcState } from '../model/npc';
import { pathDuration } from '../model/path';
import { actionSchema, npcObjectSchema } from '../model/schemas';
import { createNpcObject, createSpatialObject } from '../model/subspace';
import { collectVars, renameVar } from '../model/varUsage';
import type { InteractionAction, InteractionRule, VarValue } from '../types/interaction';
import type { NpcActivity } from '../types/npc';
import type { NpcObject, SubspaceData } from '../types/subspace';
import { resolveNumbers } from './actions';
import { fillText } from './context';
import { runLogic, type LogicWorld } from './engine';
import { evalAst, exprNames, formatNumber, parseExpr, type ExprEnv } from './expr';
import { stepNpc, testWorld, type BrainWorld } from './npcBrain';
import { parseSum, parseToken, renameInSum, sumVars } from './substitutions';
import type { ThingObject } from '../types/subspace';

/** A step as the editor stores it, a number field holding a sum in braces (the types say plain numbers). */
const step = (a: Record<string, unknown>) => a as unknown as InteractionAction;
const env = (names: Record<string, number> = {}, random: () => number = () => 0): ExprEnv => ({ ident: (n) => names[n], random });
const calc = (src: string, names?: Record<string, number>, random?: () => number) => {
  const ast = parseExpr(src);
  return ast ? evalAst(ast, env(names, random)) : null;
};

describe('sums in braces', () => {
  it('count with the four signs, brackets, a power and a remainder', () => {
    expect(calc('1 + 2 * 3')).toBe(7);
    expect(calc('(1 + 2) * 3')).toBe(9);
    expect(calc('2 ^ 3 ^ 2')).toBe(512);
    expect(calc('-2 ^ 2')).toBe(-4);
    expect(calc('7 % 4')).toBe(3);
    expect(calc('1.5 + .5')).toBe(2);
    expect(calc('10 ÷ 4 × 2 − 1')).toBe(4);
  });

  it('read names, and have no answer for one nobody knows', () => {
    expect(calc('room.coins * 2', { 'room.coins': 4 })).toBe(8);
    expect(calc('room.coins * 2')).toBeNull();
    expect(exprNames(parseExpr('room.coins + Min(player.pos.x, 3) * room.coins')!)).toEqual(['room.coins', 'player.pos.x']);
  });

  it('are no sums when they are broken: a stray sign, an unknown function, a wrong count, a division by zero', () => {
    expect(parseExpr('1 +')).toBeNull();
    expect(parseExpr('Foo(1)')).toBeNull();
    expect(parseExpr('Round(1, 2)')).toBeNull();
    expect(parseExpr('(1')).toBeNull();
    expect(calc('1 / 0')).toBeNull();
  });

  it('Random(a, b): whole numbers with both ends in, any number between when the ends are not whole', () => {
    expect(calc('Random(0, 10)', {}, () => 0)).toBe(0);
    expect(calc('Random(0, 10)', {}, () => 0.9999)).toBe(10);
    expect(calc('Random(10, 0)', {}, () => 0.9999)).toBe(10);
    expect(calc('Random(5)', {}, () => 0.9999)).toBe(5);
    expect(calc('random(0.5, 2)', {}, () => 0.5)).toBeCloseTo(1.25);
    for (let i = 0; i < 100; i++) {
      const v = calc('Random(1, 3)', {}, Math.random)!;
      expect(Number.isInteger(v) && v >= 1 && v <= 3).toBe(true);
    }
  });

  it('Round, Floor, Ceil, Abs, Sqrt, Min, Max', () => {
    expect(calc('Round(2.5) + Floor(2.9) + Ceil(2.1) + Abs(-4) + Sqrt(9)')).toBe(3 + 2 + 3 + 4 + 3);
    expect(calc('Min(4, 2, 8) * 10 + Max(1, 3)')).toBe(23);
  });

  it('write numbers without noise', () => {
    expect(formatNumber(0.1 + 0.2)).toBe('0.3');
    expect(formatNumber(12)).toBe('12');
    expect(formatNumber(-0.00001)).toBe('0');
  });

  it('a lone name or number is no sum, and a token of its own is no sum either', () => {
    expect(parseSum('room.coins')).toBeNull();
    expect(parseSum('5')).toBeNull();
    expect(parseSum('player.pos.x')).toBeNull();
    expect(parseToken('player.pos.z')).toEqual({ kind: 'pos', who: 'player', axis: 'z' });
    expect(parseToken('object.pos.y')).toEqual({ kind: 'pos', who: 'object', axis: 'y' });
    expect(parseSum('room.coins * 2')).not.toBeNull();
  });

  it('their variables count as used, and a rename reaches into them', () => {
    expect(sumVars('Всего {room.coins * 2} и {player.gems + Random(1, 3)}, {room.coins}')).toEqual([
      { scope: 'subspace', name: 'coins' },
      { scope: 'player', name: 'gems' },
    ]);
    expect(renameInSum('room.coins * 2 + Random(1, 3)', 'room.coins', 'room.gold')).toBe('room.gold * 2 + Random(1, 3)');
    const sign = createSpatialObject('Табличка', 0, 0);
    sign.sign = { text: 'Итого {room.coins * 2}', color: '#000000', font: 'default', size: 1 } as unknown as ThingObject['sign'];
    const s = { objects: [sign], variables: {}, achievements: [], varDefs: [] } as unknown as SubspaceData;
    expect([...collectVars(s).keys()]).toContain('subspace:coins');
    const renamed = renameVar(s, 'subspace', 'coins', 'gold');
    expect(JSON.stringify(renamed.objects)).toContain('{room.gold * 2}');
  });
});

describe('sums in texts', () => {
  const o = createSpatialObject('Табличка', 4, 2);
  const ctx = (over: Partial<Parameters<typeof fillText>[1]> = {}) => ({
    object: o,
    vars: { score: 9 } as Record<string, VarValue>,
    playerVars: { coins: 12 } as Record<string, VarValue>,
    defs: new Map(),
    player: { id: 'p1', position: { x: 3.456, y: 0.5, z: -1 }, moving: false, isOwner: false, username: 'masha', name: 'Маша' },
    distance: 0,
    clock: Date.UTC(2026, 9, 7, 20, 5),
    ...over,
  });

  it('count in the middle of words', () => {
    expect(fillText('Итого {room.score * 2} из {Round(room.score / 4)} ({player.coins + 1})', ctx())).toBe('Итого 18 из 2 (13)');
    expect(fillText('Час {time.hours + 1}', ctx())).toBe('Час 24');
  });

  it('roll the dice', () => {
    expect(fillText('Выпало {Random(1, 6)}', ctx({ random: () => 0.9999 }))).toBe('Выпало 6');
    expect(fillText('{Random(2, 2)}', ctx())).toBe('2');
  });

  it('say where the player and the object stand', () => {
    expect(fillText('{player.pos.x} {player.pos.y} {player.pos.z}', ctx())).toBe('3.46 0.5 -1');
    expect(fillText('{object.pos.x}', ctx())).toBe('4');
    expect(fillText('{player.pos.x + 1}', ctx())).toBe('4.456');
  });

  it('say nothing for a room clock with no player, and leave what has no answer as written', () => {
    expect(fillText('{player.pos.x}', ctx({ player: { id: '', position: { x: 1e6, y: 0, z: 1e6 }, moving: false, isOwner: false } }))).toBe('{player.pos.x}');
    expect(fillText('{room.нет * 2} {1 +} {Foo(1)} {5}', ctx())).toBe('{room.нет * 2} {1 +} {Foo(1)} {5}');
    expect(fillText('{player.nick * 2}', ctx())).toBe('{player.nick * 2}');
  });
});

describe('sums in the number fields of steps', () => {
  it('are kept by the schema, as long as they are in braces', () => {
    expect(actionSchema.safeParse({ type: 'wait', seconds: '{Random(1, 5)}' }).success).toBe(true);
    expect(actionSchema.safeParse({ type: 'wait', seconds: 'abc' }).success).toBe(false);
    expect(actionSchema.safeParse({ type: 'wait', seconds: 3 }).success).toBe(true);
    expect(actionSchema.safeParse({ type: 'walkTo', relative: false, x: '{player.pos.x}', z: '{player.pos.z}', speed: 2 }).success).toBe(true);
    expect(actionSchema.safeParse({ type: 'wait', seconds: `{${'1+'.repeat(100)}1}` }).success).toBe(false);
  });

  it('turn into numbers within the field’s range, whole where it counts in ones', () => {
    expect(resolveNumbers(step({ type: 'wait', seconds: '4.5' }))).toEqual({ type: 'wait', seconds: 4.5 });
    expect(resolveNumbers(step({ type: 'wait', seconds: '1000' }))).toEqual({ type: 'wait', seconds: 120 });
    expect(resolveNumbers(step({ type: 'wait', seconds: 'oops' }))).toEqual({ type: 'wait', seconds: 0.1 });
    expect(resolveNumbers(step({ type: 'repeat', times: '2.6' }))).toEqual({ type: 'repeat', times: 3 });
    const plain: InteractionAction = { type: 'wait', seconds: 2 };
    expect(resolveNumbers(plain)).toBe(plain);
  });

  const room = { width: 12, depth: 12, height: 4.5 };
  const player = { id: 'p1', position: { x: 3, y: 0, z: 5 }, moving: false, isOwner: false, name: 'Маша' };
  const run = (actions: InteractionAction[], vars: Record<string, VarValue> = {}) => {
    const o = createSpatialObject('Стойка', 0, 0);
    const rule: InteractionRule = { id: 'r1', enabled: true, trigger: { type: 'interact' }, conditions: [], actions, cooldown: 0 };
    o.rules = [rule];
    const w: LogicWorld = { objects: [o], room, vars, ambience: createAmbience(), defs: [], playerVars: () => ({}) };
    return { o, result: runLogic(w, [{ objectId: o.id, trigger: 'interact', player, depth: 0 }], { now: 10, cooldowns: new Map(), clock: Date.UTC(2026, 9, 7, 20, 5) }) };
  };

  it('a pause counts its seconds when the step runs', () => {
    const { result } = run([step({ type: 'wait', seconds: '{room.delay * 2}' }), { type: 'showText', text: 'после', seconds: 1 }], { delay: 1.5 });
    expect(result.paused[0]?.delay).toBe(3);
  });

  it('a move goes where the player stands', () => {
    const { result } = run([step({ type: 'moveObject', relative: false, x: '{player.pos.x} + 1', y: 0, z: '{player.pos.z}' })]);
    const moved = result.ops.map((op) => op).find((op) => op.op === 'objectUpdate') as { object: { position: { x: number; z: number } } } | undefined;
    expect(moved?.object.position).toMatchObject({ x: 4, z: 5 });
  });

  it('a repeat repeats as many times as it comes out', () => {
    const { result } = run([step({ type: 'repeat', times: '{Random(3, 3)}' }), { type: 'showText', text: 'раз', seconds: 1 }]);
    expect(result.fx.filter((f) => f.kind === 'text' || (f as { text?: string }).text === 'раз')).toHaveLength(3);
  });
});

describe('an NPC walking to a point made of sums', () => {
  const room = { width: 12, depth: 12, height: 3 };
  function npc(activity: NpcActivity): NpcObject {
    const o = createNpcObject(createDefaultCharacter('Мобик'), 0, 0);
    const s = createNpcState('chase', activity);
    o.npc.brain = { states: [s], start: s.id, transitions: [], dialogues: [] };
    return o;
  }
  const chase: NpcActivity = { kind: 'goTo', point: { x: '{player.pos.x}', z: '{player.pos.z}' }, gait: 'run' };
  type P = { id: string; x: number; z: number }[];
  const stepAt = (o: NpcObject, now: number, players: P, over: Partial<BrainWorld> = {}) => {
    const w = { ...testWorld(room, [o], players, now), ...over };
    const r = stepNpc(o, w, []);
    return r.object ?? o;
  };

  it('heads for the player, and again when they move', () => {
    let o = stepAt(npc(chase), 0, [{ id: 'p1', x: 4, z: 3 }]);
    expect(o.npc.live?.phase).toBe('walk');
    expect(o.path?.points.at(-1)).toEqual({ x: 4, z: 3 });
    // Before the half second is out, it keeps its way.
    const same = stepAt(o, 200, [{ id: 'p1', x: -3, z: -3 }]);
    expect(same.path).toBe(o.path);
    o = stepAt(o, 600, [{ id: 'p1', x: -3, z: -3 }]);
    expect(o.path?.points.at(-1)).toEqual({ x: -3, z: -3 });
    expect(o.npc.live?.goal).toEqual({ x: -3, z: -3 });
  });

  it('keeps the way while the player has hardly moved, and stops short at its end', () => {
    let o = stepAt(npc(chase), 0, [{ id: 'p1', x: 4, z: 3 }]);
    const path = o.path;
    o = stepAt(o, 600, [{ id: 'p1', x: 4.1, z: 3 }]);
    expect(o.path).toBe(path);
  });

  it('follows whoever set the state going, not the nearest', () => {
    let o = npc(chase);
    o = { ...o, npc: { ...o.npc, live: { state: o.npc.brain.start, since: 0, phase: 'rest', by: 'far' } } };
    o = stepAt(o, 0, [
      { id: 'near', x: 1, z: 1 },
      { id: 'far', x: 5, z: -4 },
    ]);
    expect(o.path?.points.at(-1)).toEqual({ x: 5, z: -4 });
  });

  it('goes to the nearest when nobody set it going', () => {
    const o = stepAt(npc(chase), 0, [
      { id: 'far', x: 5, z: -4 },
      { id: 'near', x: 1, z: 1 },
    ]);
    expect(o.path?.points.at(-1)).toEqual({ x: 1, z: 1 });
  });

  it('stays and looks again when there is nobody to read', () => {
    let o = stepAt(npc(chase), 0, []);
    expect(o.path).toBeUndefined();
    expect(o.npc.live?.phase).toBe('rest');
    o = stepAt(o, 600, [{ id: 'p1', x: 2, z: 2 }]);
    expect(o.path?.points.at(-1)).toEqual({ x: 2, z: 2 });
  });

  it('reads a room variable and its own place in a sum', () => {
    const o = stepAt(npc({ kind: 'goTo', point: { x: '{room.gate} * 2', z: '{object.pos.z} + 1' }, gait: 'walk' }), 0, [], { vars: { gate: 2 } });
    expect(o.path?.points.at(-1)).toEqual({ x: 4, z: 1 });
  });

  it('a patrol stop and a wander centre may be sums too', () => {
    const patrol = stepAt(npc({ kind: 'patrol', stops: [{ x: '{player.pos.x}', z: 2, pauseMin: 0, pauseMax: 0, emote: null }], mode: 'loop', gait: 'walk' }), 0, [{ id: 'p1', x: 3, z: 0 }]);
    expect(patrol.path?.points.at(-1)).toEqual({ x: 3, z: 2 });
    const wander = stepAt(npc({ kind: 'wander', center: { x: '{player.pos.x}', z: '{player.pos.z}' }, radius: 0.5, pauseMin: 0, pauseMax: 0, gait: 'walk' }), 0, [{ id: 'p1', x: 3, z: 3 }]);
    const end = wander.path?.points.at(-1);
    expect(Math.hypot(end!.x - 3, end!.z - 3)).toBeLessThanOrEqual(0.51);
  });

  it('a walk to a plain point is as it was, and the schema keeps both kinds', () => {
    const o = stepAt(npc({ kind: 'goTo', point: { x: 3, z: 0 }, gait: 'walk' }), 0, []);
    expect(o.path?.points.at(-1)).toEqual({ x: 3, z: 0 });
    expect(pathDuration(o.path!)).toBeGreaterThan(0);
    expect(npcObjectSchema.safeParse(npc(chase)).success).toBe(true);
    expect(npcObjectSchema.safeParse(npc({ kind: 'goTo', point: { x: '{player.pos.x', z: 'abc' }, gait: 'walk' })).success).toBe(false);
  });
});
