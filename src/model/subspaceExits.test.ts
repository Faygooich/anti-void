import { describe, expect, it } from 'vitest';
import type { SubspaceData } from '../types/subspace';
import { createBlinkieObject, createEmptySubspace, subspaceExitHandles } from './subspace';

describe('subspaceExitHandles', () => {
  it('finds every way out: Blinkies, any rule, "else", nested steps; not the menu, unset or self', () => {
    const s = createEmptySubspace('a');
    const go = (handle: string, toMenu?: boolean) => ({ type: 'goToSubspace', handle, customArrival: false, x: 0, z: 0, ...(toMenu ? { toMenu } : {}) });
    const blinkie = createBlinkieObject('b', 0, 0);
    blinkie.rules[0]!.actions = [go('@Second_Room')] as never;
    const other = createBlinkieObject('c', 1, 0);
    other.rules[0]!.actions = [go('', true), go('')] as never;
    other.rules[0]!.else = [go('third_room'), go('home_room')] as never;
    // An NPC's answers keep their steps deeper inside the object.
    (other as unknown as { npc: unknown }).npc = { brain: { dialogues: [{ lines: [{ answers: [{ actions: [go('fourth_room')] }] }] }] } };
    s.objects.push(blinkie, other);
    expect(subspaceExitHandles(s as SubspaceData, 'home_room').sort()).toEqual(['fourth_room', 'second_room', 'third_room']);
  });
});
