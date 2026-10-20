import { Store } from '../utils/emitter';

/**
 * «Включить предзагрузку»: whether the background preloading (preloader.ts) runs while one plays in
 * a subspace. On unless the player turned it off; a personal choice, remembered on this device only.
 */
const KEY = 'anti-void.preload';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export const preloadEnabled = new Store<boolean>(load());

export function setPreloadEnabled(on: boolean): void {
  preloadEnabled.set(on);
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}
