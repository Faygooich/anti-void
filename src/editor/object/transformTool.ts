import type { TransformMode } from '../../model/transform';
import { Store } from '../../utils/emitter';

/**
 * The «Трансформация» tool: on, the picked object (or group) wears handles to drag and the keys
 * G, R and T start a move, a turn or a resize; off, the editor is as it was. `mode` is which
 * handles show: «Двигать», «Крутить» or «Размер». It lasts while the tab is open.
 */
export const transformTool = new Store<{ on: boolean; mode: TransformMode }>({ on: false, mode: 'move' });

export function setTransformOn(on: boolean): void {
  transformTool.update((t) => ({ ...t, on }));
}

export function setTransformMode(mode: TransformMode): void {
  transformTool.update((t) => ({ ...t, mode }));
}

/** A drag (by a handle, or after G/R/T) is under way: the editor's own keys and clicks keep out of it. */
export const transformBusy = new Store(false);
