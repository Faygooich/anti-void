import { describe, expect, it } from 'vitest';
import { createDefaultCharacter } from './character';
import { objectSchema, subspaceSchema } from './schemas';
import { createEmptySubspace, createNpcObject, createSpatialObject, npcCount, objectAssetIds } from './subspace';

describe('NPCs as their own kind', () => {
  it('a new NPC wears a copy of the Матия and shows its name', () => {
    const me = createDefaultCharacter('Лиса');
    const npc = createNpcObject(me, 1, 2);
    expect(npc).toMatchObject({ kind: 'npc', name: me.name, position: { x: 1, y: 0, z: 2 }, npc: { showName: true } });
    expect(npc.npc.character).not.toBe(me);
    expect(npc.npc.character).toEqual(me);
    expect(objectSchema.parse(npc)).toEqual(npc);
  });

  it('an NPC of 26w42b (a spatial object with `npc`) loads as an NPC, its rules and place kept', () => {
    const me = createDefaultCharacter('Лиса');
    const old = createSpatialObject('Бариста', -2, 1);
    const rule = { id: 'r', enabled: true, trigger: { type: 'click' as const }, conditions: [], actions: [{ type: 'npcEmote' as const, emote: 'wave' }], cooldown: 0 };
    const raw = { ...old, rules: [rule], npc: { character: me } };
    const s = createEmptySubspace('Кафе');
    const parsed = subspaceSchema.parse({ ...s, objects: [raw, createSpatialObject('Стол', 0, 0)] });
    const [npc, table] = parsed.objects;
    expect(npc).toMatchObject({ kind: 'npc', name: 'Бариста', position: { x: -2, z: 1 }, npc: { showName: true, character: me } });
    expect(npc!.rules).toEqual([rule]);
    expect(table!.kind).toBe('spatial');
    expect(table).not.toHaveProperty('npc');
    expect(npcCount(parsed.objects)).toBe(1);
  });

  it("an NPC's Матия pictures go with the world", () => {
    const me = createDefaultCharacter('Лиса');
    const head = { ...me.parts.head, sprite: { ...me.parts.head.sprite, assetId: 'a'.repeat(64) } };
    const npc = createNpcObject({ ...me, parts: { ...me.parts, head } }, 0, 0);
    expect(objectAssetIds(npc)).toContain('a'.repeat(64));
  });
});
