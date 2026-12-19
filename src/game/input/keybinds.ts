import { Store } from '../../utils/emitter';

/**
 * Game keys, by `KeyboardEvent.code` so they work on any keyboard layout (ЙЦУКЕН included).
 * Every action has a main and a spare key; the player can rebind both (Menu → Controls).
 */
export const KEY_ACTIONS = [
  'up',
  'down',
  'left',
  'right',
  'run',
  'jump',
  'interact',
  'dropItem',
  'emote1',
  'emote2',
  'emote3',
  'emote4',
  'emote5',
  'emote6',
  'emote7',
  'emote8',
  'emote9',
  'emote0',
  'emoteWheel',
  'rotateLeft',
  'rotateRight',
  'zoomIn',
  'zoomOut',
  'toMatia',
  'chat',
  'playerList',
  'hideUi',
  'switchMatia',
  'screenshot',
  'music',
  'fullscreen',
  'settings',
  'graphics',
  'editor',
  'editorGrid',
  'flyDown',
] as const;

export type KeyAction = (typeof KEY_ACTIONS)[number];

/** The emote keys 1..0, in the order of a character's emote list (see app/earnedEmotes slotEmote). */
export const EMOTE_KEYS = ['emote1', 'emote2', 'emote3', 'emote4', 'emote5', 'emote6', 'emote7', 'emote8', 'emote9', 'emote0'] as const satisfies readonly KeyAction[];

/** Two slots per action: main and spare; `null` is an empty slot. */
export type KeySlots = [string | null, string | null];
export type KeyBinds = Record<KeyAction, KeySlots>;

export const DEFAULT_BINDS: KeyBinds = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  run: ['ShiftLeft', 'ShiftRight'],
  jump: ['Space', null],
  interact: ['KeyE', 'Enter'],
  dropItem: ['KeyG', null],
  emote1: ['Digit1', 'Numpad1'],
  emote2: ['Digit2', 'Numpad2'],
  emote3: ['Digit3', 'Numpad3'],
  emote4: ['Digit4', 'Numpad4'],
  emote5: ['Digit5', 'Numpad5'],
  emote6: ['Digit6', 'Numpad6'],
  emote7: ['Digit7', 'Numpad7'],
  emote8: ['Digit8', 'Numpad8'],
  emote9: ['Digit9', 'Numpad9'],
  emote0: ['Digit0', 'Numpad0'],
  // The emote wheel, opened and closed (held and let go over a sector: that emote).
  emoteWheel: ['KeyV', null],
  rotateLeft: ['KeyZ', null],
  rotateRight: ['KeyC', null],
  zoomIn: ['Equal', 'NumpadAdd'],
  zoomOut: ['Minus', 'NumpadSubtract'],
  // A room's free camera: back to the Матия.
  toMatia: ['KeyF', null],
  chat: ['Slash', 'NumpadDivide'],
  playerList: ['Tab', null],
  hideUi: ['F1', null],
  switchMatia: ['KeyM', null],
  // F-keys, each opens (or closes) its window. F3 (find), F5 (reload), F10-F12 are the browser's, kept off.
  screenshot: ['F2', null],
  music: ['F4', null],
  fullscreen: ['F8', null],
  settings: ['F9', null],
  graphics: ['F7', null],
  editor: ['F6', null],
  // The editor's coordinate grid, shown or hidden (only while the editor is open).
  editorGrid: ['KeyH', null],
  flyDown: ['KeyQ', null],
};

/** Esc always cancels (a pick, a dialog, the chat), so it can't be taken by an action. */
export const RESERVED_CODES: readonly string[] = ['Escape'];

const BINDS_KEY = 'anti-void.keys';

function loadBinds(): KeyBinds {
  const binds = structuredClone(DEFAULT_BINDS);
  try {
    const saved = JSON.parse(localStorage.getItem(BINDS_KEY) ?? '{}') as Record<string, unknown>;
    const fresh: KeyAction[] = [];
    for (const action of KEY_ACTIONS) {
      const slots = saved[action];
      if (!Array.isArray(slots) || slots.length !== 2) {
        fresh.push(action);
        continue;
      }
      binds[action] = slots.map((c) => (typeof c === 'string' && c && !RESERVED_CODES.includes(c) ? c : null)) as KeySlots;
    }
    // An action added after the keys were saved takes its default only if the player hasn't put that key elsewhere.
    const taken = new Set(KEY_ACTIONS.filter((a) => !fresh.includes(a)).flatMap((a) => binds[a]));
    for (const action of fresh) binds[action] = binds[action].map((c) => (c && taken.has(c) ? null : c)) as KeySlots;
  } catch {
    /* broken or unavailable: the defaults */
  }
  return binds;
}

function saveBinds(binds: KeyBinds): void {
  try {
    localStorage.setItem(BINDS_KEY, JSON.stringify(binds));
  } catch {
    /* private mode: the keys last until the tab closes */
  }
}

export const keybinds = new Store<KeyBinds>(loadBinds());

/** The action a key belongs to, if any. */
export function actionOf(code: string, binds: KeyBinds = keybinds.get()): KeyAction | null {
  for (const action of KEY_ACTIONS) if (binds[action].includes(code)) return action;
  return null;
}

/** Whether a key event is one of the action's keys (Ctrl/Alt/⌘ combinations are the browser's). */
export function isActionKey(e: KeyboardEvent, action: KeyAction): boolean {
  return !e.ctrlKey && !e.altKey && !e.metaKey && keybinds.get()[action].includes(e.code);
}

/**
 * Puts a key into a slot (`null` empties it). A key belongs to one action only, so it is taken
 * from wherever it was; returns that action, so the player can be told.
 */
export function setKeyBind(action: KeyAction, slot: 0 | 1, code: string | null): KeyAction | null {
  const binds = structuredClone(keybinds.get());
  let takenFrom: KeyAction | null = null;
  if (code) {
    for (const other of KEY_ACTIONS) {
      const i = binds[other].indexOf(code);
      if (i < 0 || (other === action && i === slot)) continue;
      binds[other][i] = null;
      if (other !== action) takenFrom = other;
    }
  }
  binds[action][slot] = code;
  keybinds.set(binds);
  saveBinds(binds);
  return takenFrom;
}

export function resetKeyBinds(): void {
  const binds = structuredClone(DEFAULT_BINDS);
  keybinds.set(binds);
  saveBinds(binds);
}

export function bindsAreDefault(binds: KeyBinds): boolean {
  return KEY_ACTIONS.every((a) => binds[a][0] === DEFAULT_BINDS[a][0] && binds[a][1] === DEFAULT_BINDS[a][1]);
}

const NAMED: Record<string, { ru: string; en: string } | string> = {
  Space: { ru: 'Пробел', en: 'Space' },
  Enter: 'Enter',
  NumpadEnter: 'Num Enter',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Del',
  Insert: 'Ins',
  Home: 'Home',
  End: 'End',
  PageUp: 'PgUp',
  PageDown: 'PgDn',
  CapsLock: 'Caps',
  ShiftLeft: { ru: 'Shift', en: 'Shift' },
  ShiftRight: { ru: 'Правый Shift', en: 'Right Shift' },
  ControlLeft: 'Ctrl',
  ControlRight: { ru: 'Правый Ctrl', en: 'Right Ctrl' },
  AltLeft: 'Alt',
  AltRight: { ru: 'Правый Alt', en: 'Right Alt' },
  MetaLeft: 'Win',
  MetaRight: { ru: 'Правый Win', en: 'Right Win' },
  ContextMenu: 'Menu',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Minus: '−',
  Equal: '=',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  IntlBackslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Comma: ',',
  Period: '.',
  Slash: '/',
  NumpadAdd: 'Num +',
  NumpadSubtract: 'Num −',
  NumpadMultiply: 'Num *',
  NumpadDivide: 'Num /',
  NumpadDecimal: 'Num .',
};

/** "W", "Пробел", "Num 4", "↑" — how a key is written on the screen. */
export function keyLabel(code: string, lang: 'ru' | 'en'): string {
  const named = NAMED[code];
  if (named) return typeof named === 'string' ? named : named[lang];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  return code;
}

/** The action's main key written for a hint ("E"), or its spare one when the main slot is empty. */
export function primaryLabel(action: KeyAction, lang: 'ru' | 'en', binds: KeyBinds = keybinds.get()): string | null {
  const code = binds[action][0] ?? binds[action][1];
  return code ? keyLabel(code, lang) : null;
}

/** How to walk, for the hint: "WASD" (or "ESDF") for four letters, else the four keys in a row. */
export function walkLabel(lang: 'ru' | 'en', binds: KeyBinds = keybinds.get()): string {
  const keys = (['up', 'left', 'down', 'right'] as const).map((a) => primaryLabel(a, lang, binds) ?? '?');
  return keys.every((k) => /^[A-Z0-9]$/.test(k)) ? keys.join('') : keys.join(' ');
}
