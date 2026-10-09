import { describe, expect, it } from 'vitest';
import { runLogic, type LogicWorld } from '../interaction/engine';
import type { InteractionPlayer } from '../interaction/context';
import type { VarValue } from '../types/interaction';
import type { SubspaceObject } from '../types/subspace';
import { createAmbience } from './ambience';
import { createDefaultCharacter } from './character';
import { buildRecipe, mergeVarDefs, placeRecipe, RECIPE_IDS } from './recipes';
import { objectSchema } from './schemas';

const room = { width: 12, depth: 10, height: 4.5 };
const guest: InteractionPlayer = { id: 'p1', position: { x: 0, y: 0, z: 0 }, moving: false, isOwner: false, username: 'masha', name: 'Маша' };

describe('recipes', () => {
  it('every recipe places as valid objects of one group, wired to each other', () => {
    for (const id of RECIPE_IDS) {
      const recipe = buildRecipe(id, { lang: 'ru', npc: createDefaultCharacter('Бариста') });
      const placed = placeRecipe(recipe, { x: 2, z: 1 }, room);
      const ids = new Set(placed.map((o) => o.id));
      expect(new Set(placed.map((o) => o.group?.id)).size).toBe(1);
      for (const o of placed) {
        expect(objectSchema.safeParse(o).success, `${id}: ${o.name}`).toBe(true);
        expect(recipe.objects.some((r) => r.id === o.id)).toBe(false);
        for (const r of o.rules) for (const a of [...r.actions, ...(r.else ?? [])]) if (a.target?.kind === 'object') expect(ids.has(a.target.id)).toBe(true);
        if (o.kind === 'spatial') {
          expect(Math.abs(o.position.x)).toBeLessThanOrEqual(room.width / 2);
          expect(Math.abs(o.position.z)).toBeLessThanOrEqual(room.depth / 2);
        }
      }
    }
  });

  it('placed by a wall, the whole set moves in to fit the room', () => {
    const placed = placeRecipe(buildRecipe('cafe', { lang: 'ru' }), { x: 5.9, z: 4.9 }, room);
    const xs = placed.flatMap((o) => (o.kind === 'spatial' ? [o.position.x] : []));
    expect(Math.max(...xs)).toBeLessThanOrEqual(room.width / 2 - 0.4 + 1e-9);
    // Kept apart as in the recipe: the machine and the sink are still 7.2 m from each other.
    const machine = placed.find((o) => o.name === 'Кофемашина')!;
    const sink = placed.find((o) => o.name === 'Мойка')!;
    expect(sink.kind === 'spatial' && machine.kind === 'spatial' && sink.position.x - machine.position.x).toBeCloseTo(7.2);
  });

  it('adds only the variables the room does not have', () => {
    const defs = mergeVarDefs([{ name: 'монетки', scope: 'player', initial: 99 }], buildRecipe('cafe', { lang: 'ru' }).varDefs);
    expect(defs.filter((d) => d.name === 'монетки')).toEqual([{ name: 'монетки', scope: 'player', initial: 99 }]);
    expect(defs.map((d) => d.name)).toContain('выручка');
  });
});

describe('the café from its recipe', () => {
  const recipe = buildRecipe('cafe', { lang: 'ru', npc: createDefaultCharacter('Бариста') });
  const objects = placeRecipe(recipe, { x: 0, z: 0 }, room);
  const named = (name: string) => objects.find((o) => o.name === name)!;
  const counter = named('Стойка');
  const machine = named('Кофемашина');
  const world = (objs: SubspaceObject[], vars: Record<string, VarValue>, pvars: Record<string, VarValue>): LogicWorld => ({
    objects: objs,
    room,
    vars,
    ambience: createAmbience(),
    defs: recipe.varDefs,
    playerVars: () => pvars,
  });
  const clock = (hour = 15) => ({ now: 100, cooldowns: new Map(), clock: Date.UTC(2026, 9, 9, hour - 3, 0) });
  const run = (objectId: string, trigger: 'interact' | 'signal' | 'useItem' | 'clock', extra: { signal?: string; player?: InteractionPlayer; ruleId?: string } = {}, vars: Record<string, VarValue> = {}, pvars: Record<string, VarValue> = {}) =>
    runLogic(world(objects, vars, pvars), [{ objectId, trigger, player: extra.player ?? guest, depth: 0, ...(extra.signal ? { signal: extra.signal } : {}), ...(extra.ruleId ? { ruleId: extra.ruleId } : {}) }], clock());

  it('1: the entrance greets the guest by @nick', () => {
    const r = run(named('Вход').id, 'interact' as never, {}, {});
    // The greeting is a zone rule: set off as the guest crosses it.
    const zone = named('Вход').rules[0]!;
    const z = runLogic(world(objects, {}, {}), [{ objectId: named('Вход').id, trigger: 'zone', ruleId: zone.id, player: guest, depth: 0 }], clock());
    expect(r.fx).toEqual([]);
    expect(z.fx.find((f) => f.kind === 'text')).toMatchObject({ text: 'Добро пожаловать, @masha!' });
    expect(z.fx.some((f) => f.kind === 'sound')).toBe(true);
  });

  it('2-4: E at the counter opens the menu; a cappuccino pays 3 and wakes the machine and the barista', () => {
    const menu = run(counter.id, 'interact');
    expect(menu.prompts[0]).toMatchObject({ kind: 'menu', title: 'Кафе' });
    const paid = run(counter.id, 'signal', { signal: 'капучино' }, { машина_занята: false });
    expect(paid.playerVars).toContainEqual({ playerId: 'p1', name: 'монетки', value: 7 });
    expect(paid.log.find((l) => l.objectId === machine.id)).toMatchObject({ outcome: 'fired', signal: 'варить' });
    expect(paid.log.find((l) => l.objectId === named('Бариста').id)).toMatchObject({ outcome: 'fired', signal: 'к_машине' });
    expect(paid.paused.some((p) => p.objectId === machine.id)).toBe(true);
  });

  it('3: too few coins say so; 4: while the machine is busy the next guest is asked to wait', () => {
    const poor = run(counter.id, 'signal', { signal: 'капучино' }, { машина_занята: false }, { монетки: 1 });
    expect(poor.fx.find((f) => f.kind === 'text')).toMatchObject({ text: 'Не хватает монеток...' });
    expect(poor.playerVars).toEqual([]);
    const busy = run(counter.id, 'signal', { signal: 'капучино' }, { машина_занята: true });
    expect(busy.fx.find((f) => f.kind === 'text')).toMatchObject({ text: 'Подождите, кофемашина занята' });
    expect(busy.playerVars).toEqual([]);
  });

  it('7-8: at the table the Матия sits and drinks; the sink takes the cup and counts it', () => {
    const holding = { ...guest, item: { name: 'чашка', image: null, droppable: false } };
    const sit = run(named('Столик').id, 'interact', { player: holding });
    expect(sit.fx.some((f) => f.kind === 'pose')).toBe(true);
    expect(sit.paused.length + sit.fx.filter((f) => f.kind === 'emote').length).toBeGreaterThan(0);
    const wash = run(named('Мойка').id, 'useItem', { player: holding }, { вымыто: 2 });
    expect(wash.items).toEqual([{ playerId: 'p1', item: null }]);
    expect(wash.ops.some((op) => op.op === 'varSet' && op.name === 'вымыто' && op.value === 3)).toBe(true);
  });

  it('10: at 23:00 the café closes and the light goes down', () => {
    const sign = named('Кафе');
    const close = sign.rules.find((r) => r.trigger.type === 'clock' && r.trigger.hour === 23)!;
    const r = runLogic(world(objects, { состояние: 'Открыто' }, {}), [{ objectId: sign.id, trigger: 'clock', ruleId: close.id, player: guest, depth: 0 }], clock(23));
    expect(r.ops.some((op) => op.op === 'varSet' && op.name === 'состояние' && op.value === 'Закрыто')).toBe(true);
    expect(r.ops.some((op) => op.op === 'ambienceSet')).toBe(true);
  });
});
