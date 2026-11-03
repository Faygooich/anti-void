import { Store } from '../../utils/emitter';

/**
 * «Анимации интерфейса» («Настройки графики»): off, windows, buttons and menus stop moving (no pen
 * drawing a window, no boiling outline, no floating in). On by default; remembered on this device.
 * The rooms themselves are not touched by it.
 */
const KEY = 'anti-void.uiMotion';

function load(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export const uiMotion = new Store<boolean>(load());

/** `html.calm` lets every CSS animation and transition of the interface be stopped at once (layout.css). */
function apply(): void {
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('calm', !uiMotion.get());
}
apply();
uiMotion.subscribe(apply);

export function setUiMotion(on: boolean): void {
  uiMotion.set(on);
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

// e2e/graphics-pictures.mjs reaches this very module.
try {
  if (new URLSearchParams(location.search).has('e2e')) (window as unknown as { __uiMotion?: unknown }).__uiMotion = { uiMotion, setUiMotion };
} catch {
  /* not in a browser */
}
