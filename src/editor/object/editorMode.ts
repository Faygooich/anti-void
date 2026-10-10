import { Store } from '../../utils/emitter';

/**
 * How much of the editor shows: «Простой» keeps the basics and rules inside the object's card,
 * «Полный» is everything (the logic window, variables, achievements…). Everyone starts simple;
 * the choice is remembered in this browser only.
 */
export type EditorMode = 'simple' | 'full';

const KEY = 'anti-void.editorMode';

export function loadEditorMode(storage: Pick<Storage, 'getItem'> | null = globalThis.localStorage ?? null): EditorMode {
  try {
    return storage?.getItem(KEY) === 'full' ? 'full' : 'simple';
  } catch {
    return 'simple';
  }
}

export const editorMode = new Store<EditorMode>(loadEditorMode());

export function setEditorMode(mode: EditorMode): void {
  editorMode.set(mode);
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}
