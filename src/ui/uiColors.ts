import { accentVars, EDITOR_SWATCHES, hexToRgb, INK } from '../game/editor/editorColors';
import { Store } from '../utils/emitter';

/**
 * The interface's own colours, picked by the player in «Настройки»: the accent (main buttons,
 * switches, sliders) and the ink (text, icons). A personal choice, remembered on this device only.
 * The editor keeps its own colours (editorColors.ts); its accent «ink» means these.
 */
export interface UiColors {
  /** Ink: the accent is the ink, whatever ink is chosen. */
  accent: string;
  ink: string;
}

export const DEFAULT_UI_COLORS: UiColors = { accent: INK, ink: INK };

export const UI_ACCENT_SWATCHES = EDITOR_SWATCHES;
/** Dark inks only, so the text keeps reading on the paper. */
export const UI_INK_SWATCHES = [INK, '#1f2b45', '#3b2950', '#24392c', '#4a2b22'] as const;

const KEY = 'anti-void.uiColors';
const HEX = /^#[0-9a-f]{6}$/i;
/** The paper (--bg) the softer ink leans towards. */
const PAPER = '#f4f3f0';

function load(): UiColors {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const out = { ...DEFAULT_UI_COLORS };
    for (const k of Object.keys(out) as (keyof UiColors)[]) {
      const v = saved[k];
      if (typeof v === 'string' && HEX.test(v)) out[k] = v.toLowerCase();
    }
    return out;
  } catch {
    return { ...DEFAULT_UI_COLORS };
  }
}

export const uiColors = new Store<UiColors>(load());

export function setUiColors(next: UiColors): void {
  uiColors.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** `hex` moved `t` of the way to the paper (styles.css: --ink-soft is the ink about 15% lighter). */
function towardPaper(hex: string, t: number): string {
  const a = hexToRgb(hex);
  const b = hexToRgb(PAPER);
  return `rgb(${a.map((c, i) => Math.round(c + (b[i]! - c) * t)).join(', ')})`;
}

const VARS = ['--ink', '--ink-soft', '--accent', '--accent-soft', '--accent-ink'] as const;

/** The colours as the CSS variables of styles.css, on the page's root; the defaults set nothing. */
function apply(colors: UiColors): void {
  const style = document.documentElement.style;
  for (const v of VARS) style.removeProperty(v);
  if (colors.ink !== INK) {
    style.setProperty('--ink', colors.ink);
    style.setProperty('--ink-soft', towardPaper(colors.ink, 0.15));
  }
  if (colors.accent === INK) {
    if (colors.ink !== INK) {
      style.setProperty('--accent', colors.ink);
      style.setProperty('--accent-ink', colors.ink);
    }
    return;
  }
  for (const [k, v] of Object.entries(accentVars(colors.accent))) style.setProperty(k, v);
}

export function installUiColors(): void {
  apply(uiColors.get());
  uiColors.subscribe(() => apply(uiColors.get()));
}
