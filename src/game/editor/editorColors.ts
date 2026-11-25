import { Store } from '../../utils/emitter';

/**
 * The editor's own colours, picked by the player: the markers it puts in the room and the accent
 * of its panel. A personal choice, remembered on this device only — other players never see it.
 */
export interface EditorColors {
  /** The open object's marker; the selected object is tinted with it too. */
  object: string;
  /** The subspace's spawn point. */
  spawn: string;
  /** Where a rule sends a Матия. */
  matia: string;
  /** Where a Blinkie lands its passenger. */
  arrival: string;
  /** The coordinate grid's lines and the dot under the cursor. */
  grid: string;
  /** Buttons, switches, sliders and the list inside the editor panel. */
  accent: string;
}

/** The interface's ink (--ink): as the panel's accent it means «the same as the rest of the game». */
export const INK = '#2c2a27';

export const DEFAULT_EDITOR_COLORS: EditorColors = {
  object: '#7482ee',
  spawn: '#3ecf7a',
  matia: '#ff9d3b',
  arrival: '#e96bd3',
  grid: INK,
  accent: INK,
};

/** Ready-made colours offered next to the free picker. */
export const EDITOR_SWATCHES = [INK, '#7482ee', '#ff7eb6', '#e96bd3', '#ff9d3b', '#3ecf7a', '#2fb8d6'] as const;

const KEY = 'anti-void.editorColors';
const HEX = /^#[0-9a-f]{6}$/i;

function load(): EditorColors {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const out = { ...DEFAULT_EDITOR_COLORS };
    for (const k of Object.keys(out) as (keyof EditorColors)[]) {
      const v = saved[k];
      if (typeof v === 'string' && HEX.test(v)) out[k] = v.toLowerCase();
    }
    return out;
  } catch {
    return { ...DEFAULT_EDITOR_COLORS };
  }
}

export const editorColors = new Store<EditorColors>(load());

export function setEditorColors(next: EditorColors): void {
  editorColors.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * The panel's accent as the CSS variables the interface already uses (see styles.css). Ink sets
 * nothing: the panel then keeps the interface's own tokens, ink with the template's lavender tint
 * (a tint made of ink would be a dull grey).
 */
export function accentVars(hex: string): Partial<Record<'--accent' | '--accent-soft' | '--accent-ink', string>> {
  if (hex.toLowerCase() === INK) return {};
  const [r, g, b] = hexToRgb(hex);
  // The ink is the accent darkened, readable as text on a light background (#7482ee → about #4d59c4).
  const ink = (c: number) => Math.round(c * 0.68);
  return {
    '--accent': hex,
    '--accent-soft': `rgba(${r}, ${g}, ${b}, 0.12)`,
    '--accent-ink': `rgb(${ink(r)}, ${ink(g)}, ${ink(b)})`,
  };
}
