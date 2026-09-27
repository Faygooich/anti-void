import { OCCLUSION } from '../../config/render';
import { Store } from '../../utils/emitter';

/**
 * Which room surfaces step aside for the camera — the player's own choice, kept on this device:
 * - `blocking`: only those actually hiding the Матия (the default);
 * - `front1`: the one wall facing the camera;
 * - `front`: the walls facing it (two, or one head-on) with the ceiling, which faces it from above;
 * - `walls`: all four walls;
 * - `all`: all the walls and the ceiling.
 */
export type WallFadeMode = 'blocking' | 'front1' | 'front' | 'walls' | 'all';

export const WALL_FADE_MODES: readonly WallFadeMode[] = ['blocking', 'front1', 'front', 'walls', 'all'];

export interface WallFade {
  mode: WallFadeMode;
  /** How much of a stepped-aside surface still shows, 0..1. */
  opacity: number;
}

const KEY = 'anti-void.wallFade';
const DEFAULT: WallFade = { mode: 'blocking', opacity: OCCLUSION.fadedOpacity };

function load(): WallFade {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<WallFade> | null;
    if (!v) return DEFAULT;
    const mode = WALL_FADE_MODES.includes(v.mode as WallFadeMode) ? (v.mode as WallFadeMode) : DEFAULT.mode;
    const opacity = typeof v.opacity === 'number' && v.opacity >= 0 && v.opacity <= 1 ? v.opacity : DEFAULT.opacity;
    return { mode, opacity };
  } catch {
    return DEFAULT;
  }
}

export const wallFade = new Store<WallFade>(load());

export function setWallFade(next: WallFade): void {
  wallFade.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}
