import { Store } from '../utils/emitter';

/**
 * How readable the chat is for this player: 0 is the quiet see-through log, 1 a dark, solid panel
 * that never fades. A personal choice, remembered on this device only.
 */
const KEY = 'anti-void.chatContrast';

function load(): number {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
  } catch {
    return 0;
  }
}

export const chatContrast = new Store<number>(load());

export function setChatContrast(value: number): void {
  chatContrast.set(value);
  try {
    localStorage.setItem(KEY, String(value));
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}
