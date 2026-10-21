import type { NpcActivity, NpcBrain, NpcState } from '../types/npc';
import { newId } from '../utils/random';

/** A state of an NPC's logic, standing still, `at` its place in the editor. */
export function createNpcState(name: string, activity: NpcActivity = { kind: 'stand' }, at = { x: 40, y: 40 }): NpcState {
  return { id: newId('st_'), name, at, activity, onEnter: [], lookAtPlayer: true, lookRadius: 3 };
}

/** The logic a new NPC starts with (and an NPC from before its own logic gets): it just stands. */
export function standingBrain(name = 'Стоит'): NpcBrain {
  const s = createNpcState(name);
  return { states: [s], start: s.id, transitions: [], dialogues: [] };
}
