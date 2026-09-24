import { Store } from '../../utils/emitter';

/**
 * Phones and tablets: the primary pointer is a finger and nothing can hover. A laptop with a
 * touchscreen still has a mouse or trackpad as its primary pointer, so it stays a PC here.
 */
const TOUCH_QUERY = '(hover: none) and (pointer: coarse)';

/** `?touch` forces the phone interface on any device (for checking it from a PC). */
function forced(): boolean {
  try {
    return new URLSearchParams(location.search).has('touch');
  } catch {
    return false;
  }
}

function detect(): boolean {
  if (typeof window === 'undefined') return false;
  return forced() || (typeof matchMedia === 'function' && matchMedia(TOUCH_QUERY).matches);
}

/** True on phones and tablets. Everything touch-only is gated on this (and on `html.touch` in CSS). */
export const touchUI = new Store<boolean>(detect());

/** Keeps `touchUI` and the `touch` class on <html> in sync with the device. Call once at start. */
export function watchTouchUI(): void {
  const apply = () => document.documentElement.classList.toggle('touch', touchUI.get());
  apply();
  touchUI.subscribe(apply);
  if (typeof matchMedia !== 'function') return;
  matchMedia(TOUCH_QUERY).addEventListener?.('change', () => touchUI.set(detect()));
}

/** How the Матия walks on a phone: tap the floor to walk there, or an on-screen joystick. */
export type TouchControls = 'tap' | 'joystick';

const CONTROLS_KEY = 'anti-void.touchControls';

function loadControls(): TouchControls {
  try {
    return localStorage.getItem(CONTROLS_KEY) === 'joystick' ? 'joystick' : 'tap';
  } catch {
    return 'tap';
  }
}

export const touchControls = new Store<TouchControls>(loadControls());

export function setTouchControls(mode: TouchControls): void {
  touchControls.set(mode);
  try {
    localStorage.setItem(CONTROLS_KEY, mode);
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}
