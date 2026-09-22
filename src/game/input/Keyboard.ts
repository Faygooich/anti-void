/** Game keys, by `KeyboardEvent.code` so they work on any keyboard layout (ЙЦУКЕН included). */
export const KEYS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space'],
  interact: ['KeyE', 'Enter'],
  rotateLeft: ['KeyZ'],
  rotateRight: ['KeyC'],
  zoomIn: ['Equal', 'NumpadAdd'],
  zoomOut: ['Minus', 'NumpadSubtract'],
  emote: ['Digit1', 'Digit2', 'Digit3', 'Digit4'],
} as const;

export type KeyAction = keyof typeof KEYS;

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
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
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
    return KEYS[action].some((c) => this.held.has(c));
  }

  /** Keys pressed since the last call (each reported once). */
  takePresses(): string[] {
    const p = this.pressed;
    this.pressed = [];
    return p;
  }

  matches(code: string, action: KeyAction): boolean {
    return (KEYS[action] as readonly string[]).includes(code);
  }

  dispose(): void {
    this.target.removeEventListener('keydown', this.onDown);
    this.target.removeEventListener('keyup', this.onUp);
    this.target.removeEventListener('blur', this.onBlur);
  }
}
