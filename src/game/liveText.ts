import type { SubspaceObject } from '../types/subspace';
import { Store } from '../utils/emitter';

/**
 * Words with {…} as this player sees them now (src/interaction/substitutions.ts), at the object
 * when there is one: the game sets it up, everything that shows a room's words goes through it.
 * `changes` ticks whenever what they could say may have changed (a variable, the room).
 */
export const liveText: { fill(text: string, object?: SubspaceObject): string; fillAt(text: string, objectId?: string): string; changes: Store<number> } = {
  fill: (text) => text,
  fillAt: (text) => text,
  changes: new Store(0),
};
