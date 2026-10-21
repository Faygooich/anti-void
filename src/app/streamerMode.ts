import { Store } from '../utils/emitter';

/**
 * «Режим стримера» for the admin and the moderators: while it is on, nothing important opens
 * (Админка, жалобы, поддержка, журнал, карточки) and the admin's chat commands don't work.
 * Kept on this device only, off unless staff turned it on in «Настройки».
 */
const KEY = 'anti-void.streamer';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

export const streamerMode = new Store<boolean>(load());

export function setStreamerMode(on: boolean): void {
  streamerMode.set(on);
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: it lasts until the tab closes */
  }
}
