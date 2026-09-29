import { actionOf, keybinds, type KeyAction } from './keybinds';

export type { KeyAction };

const MODIFIERS = ['ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight'];

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

/** Tracks held keys and reports presses; ignores keys typed into form fields. */
export class Keyboard {
  private held = new Set<string>();
  private pressed: string[] = [];
  enabled = true;

  constructor(private readonly target: Window = window) {
    target.addEventListener('keydown', this.onDown);
    target.addEventListener('keyup', this.onUp);
    target.addEventListener('blur', this.onBlur);
  }

  private onDown = (e: KeyboardEvent) => {
    if (!this.enabled || isTyping(e.target)) return;
    // Ctrl+Z, Ctrl+D… are shortcuts, not Z or D held down (the camera would turn or slide).
    if ((e.ctrlKey || e.metaKey) && !MODIFIERS.includes(e.code)) return;
    // A bound key is the game's, not the page's (no scrolling on Space or arrows, no Firefox
    // quick find on "/"); Enter still presses a focused button, and Ctrl/Alt/⌘ stay the browser's.
    const bound = !e.ctrlKey && !e.altKey && !e.metaKey && actionOf(e.code) !== null;
    if (bound && e.code !== 'Enter' && e.code !== 'NumpadEnter') e.preventDefault();
    if (!e.repeat) this.pressed.push(e.code);
    this.held.add(e.code);
  };

  private onUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
  };

  private onBlur = () => {
    this.held.clear();
  };

  isDown(action: KeyAction): boolean {
    return keybinds.get()[action].some((c) => c !== null && this.held.has(c));
  }

  /** Keys pressed since the last call (each reported once). */
  takePresses(): string[] {
    const p = this.pressed;
    this.pressed = [];
    return p;
  }

  matches(code: string, action: KeyAction): boolean {
    return keybinds.get()[action].includes(code);
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onDown);
    this.target.removeEventListener('keyup', this.onUp);
    this.target.removeEventListener('blur', this.onBlur);
  }
}
