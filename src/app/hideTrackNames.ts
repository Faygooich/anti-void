import { Store } from '../utils/emitter';

/**
 * «Скрыть названия треков в чате»: whether the «♪ title» lines the room's music writes into the chat
 * are left out. Off unless the player turned it on; a personal choice, remembered on this device only.
 */
const KEY = 'anti-void.hideTrackNames';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export const hideTrackNames = new Store<boolean>(load());

export function setHideTrackNames(on: boolean): void {
  hideTrackNames.set(on);
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}
