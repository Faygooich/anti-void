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

/** Not a computer, whatever the media query says. */
function mobileSystem(): boolean {
  const nav = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  const ua = nav.userAgent;
  if (nav.userAgentData?.mobile) return true;
  // An Android tablet with a pen (a Galaxy Tab with its S Pen) answers «hovers, fine pointer».
  if (/Android|iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS asks for the Mac site: a «Mac» with a touchscreen.
  if (/Macintosh/.test(ua) && nav.maxTouchPoints > 1) return true;
  // «Версия для ПК» in an Android browser (Samsung Internet's default on a tablet): a Linux desktop
  // with a touchscreen, which a real Linux PC almost never is.
  return /Linux/.test(ua) && !/CrOS/.test(ua) && nav.maxTouchPoints > 0;
}

/** Which interface the player asked for in «Настройки»: guessed from the device, or fixed. */
export type InputMode = 'auto' | 'touch' | 'mouse';

const MODE_KEY = 'anti-void.inputMode';

function loadMode(): InputMode {
  try {
    const v = localStorage.getItem(MODE_KEY);
    return v === 'touch' || v === 'mouse' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export const inputMode = new Store<InputMode>(loadMode());

/** A finger touched the screen on a system that is not Windows or a Mac: it is a tablet after all. */
let fingerSeen = false;

function detect(): boolean {
  if (typeof window === 'undefined') return false;
  if (forced()) return true;
  const mode = inputMode.get();
  if (mode !== 'auto') return mode === 'touch';
  return fingerSeen || (typeof matchMedia === 'function' && matchMedia(TOUCH_QUERY).matches) || mobileSystem();
}

/** True on phones and tablets. Everything touch-only is gated on this (and on `html.touch` in CSS). */
export const touchUI = new Store<boolean>(detect());

export function setInputMode(mode: InputMode): void {
  inputMode.set(mode);
  try {
    if (mode === 'auto') localStorage.removeItem(MODE_KEY);
    else localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
  touchUI.set(detect());
}

const PORTRAIT_QUERY = '(orientation: portrait)';
const portrait = () => typeof matchMedia === 'function' && matchMedia(PORTRAIT_QUERY).matches;

/**
 * A finger on a screen standing up: the game's corners fold up (players behind a chip, the chat at
 * the top). On its side a phone or a tablet gets the PC's layout, plus its stick and buttons.
 */
export const compactHud = new Store<boolean>(typeof window !== 'undefined' && touchUI.get() && portrait());

/** A phone on its side: the redesign for it lives in ui/phone.css under the same query. */
export const PHONE_LAND_QUERY = '(orientation: landscape) and (max-height: 540px)';
const low = () => typeof matchMedia === 'function' && matchMedia(PHONE_LAND_QUERY).matches;

/** True on a phone held on its side: where the page's structure differs there, not only its CSS. */
export const phoneLand = new Store<boolean>(typeof window !== 'undefined' && touchUI.get() && low());

/** A phone in either hand: on its side, or upright and narrow. */
const PHONE_QUERY = `${PHONE_LAND_QUERY}, (orientation: portrait) and (max-width: 520px)`;
const small = () => typeof matchMedia === 'function' && matchMedia(PHONE_QUERY).matches;
export const phoneUI = new Store<boolean>(typeof window !== 'undefined' && touchUI.get() && small());

/** Keeps `touchUI` and the `touch` class on <html> in sync with the device. Call once at start. */
export function watchTouchUI(): void {
  const apply = () => document.documentElement.classList.toggle('touch', touchUI.get());
  apply();
  touchUI.subscribe(apply);
  const compact = () => compactHud.set(touchUI.get() && portrait());
  touchUI.subscribe(compact);
  if (typeof matchMedia === 'function') matchMedia(PORTRAIT_QUERY).addEventListener?.('change', compact);
  const land = () => phoneLand.set(touchUI.get() && low());
  touchUI.subscribe(land);
  const any = () => phoneUI.set(touchUI.get() && small());
  touchUI.subscribe(any);
  if (typeof matchMedia === 'function') matchMedia(PHONE_QUERY).addEventListener?.('change', any);
  if (typeof matchMedia === 'function') matchMedia(PHONE_LAND_QUERY).addEventListener?.('change', land);
  if (typeof matchMedia === 'function') matchMedia(TOUCH_QUERY).addEventListener?.('change', () => touchUI.set(detect()));
  // A touchscreen laptop stays a PC when tapped; anything else that a finger touches is a tablet.
  if (/Windows|Macintosh/.test(navigator.userAgent) && !mobileSystem()) return;
  const finger = (e: PointerEvent) => {
    if (e.pointerType !== 'touch') return;
    removeEventListener('pointerdown', finger, true);
    fingerSeen = true;
    touchUI.set(detect());
  };
  addEventListener('pointerdown', finger, true);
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
