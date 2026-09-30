import { Store } from '../../utils/emitter';
import { SMOOTHINGS, type Smoothing } from './stroke';

export const DRAW_COLORS = ['#2c2a27', '#e05a7b', '#4d59c4', '#3f9b6b', '#e2a33a', '#ffffff'] as const;
export const SIZE_MIN = 2;
export const SIZE_MAX = 12;

/** The brush as it was left, on this device: the same in the guestbook and in stickers. */
export interface DrawSettings {
  color: string;
  size: number;
  smoothing: Smoothing;
}

const KEY = 'anti-void.drawing';
const DEFAULTS: DrawSettings = { color: DRAW_COLORS[0], size: 4, smoothing: 'light' };

function load(): DrawSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Record<keyof DrawSettings, unknown>>;
    return {
      color: typeof saved.color === 'string' && /^#[0-9a-f]{6}$/i.test(saved.color) ? saved.color : DEFAULTS.color,
      size: typeof saved.size === 'number' && saved.size >= SIZE_MIN && saved.size <= SIZE_MAX ? saved.size : DEFAULTS.size,
      smoothing: SMOOTHINGS.includes(saved.smoothing as Smoothing) ? (saved.smoothing as Smoothing) : DEFAULTS.smoothing,
    };
  } catch {
    return DEFAULTS;
  }
}

export const drawSettings = new Store<DrawSettings>(load());

export function setDrawSettings(patch: Partial<DrawSettings>): void {
  const next = { ...drawSettings.get(), ...patch };
  drawSettings.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode: the brush just isn't remembered.
  }
}
