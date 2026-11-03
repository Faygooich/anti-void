import { Store } from '../utils/emitter';
import { touchUI } from './input/touch';

/**
 * «Настройки графики»: how much of the player's own device the picture may use. Remembered on this
 * device only; nothing here reaches the server or changes a room.
 *
 * A level (Низко / Средне / Высоко) sets every choice at once, each choice can then be changed by
 * hand («Своё»). Levels differ for a phone and a PC: «Средне» on a PC is the look the game always
 * had, on a phone it is already lighter.
 */

/** The frame-rate cap: 120/144 Hz screens need not draw the room on every refresh. */
export type FrameRateCap = '30' | '60' | '120' | '144' | 'unlimited';

export const FRAME_RATE_CAPS: readonly FrameRateCap[] = ['30', '60', '120', '144', 'unlimited'];

export interface GraphicsPrefs {
  fps: FrameRateCap;
  /**
   * «Чёткость»: the room is drawn at this share of the screen's own pixels (1 = as the game always
   * drew it, the device pixel ratio capped at RENDER.maxPixelRatio). Above 1 only on a PC.
   */
  sharpness: number;
  /** «Сглаживание»: smooth edges (4× multisampling), on and off at once. */
  antialias: boolean;
  /** «Авто-качество»: while frames come too slowly, the sharpness goes down by itself, then back. */
  autoQuality: boolean;
}

export type GraphicsLevel = 'low' | 'medium' | 'high';

export const GRAPHICS_LEVELS: readonly GraphicsLevel[] = ['low', 'medium', 'high'];

/** «Чёткость» range and step; a phone stops at 1 (its screen is already as sharp as it shows). */
export const SHARPNESS = { min: 0.5, maxTouch: 1, maxDesktop: 1.5, step: 0.05 } as const;

export function maxSharpness(touch = touchUI.get()): number {
  return touch ? SHARPNESS.maxTouch : SHARPNESS.maxDesktop;
}

/** What each level sets, on a phone and on a PC. A PC's «Средне» is the look the game always had. */
const PRESETS: Record<'touch' | 'desktop', Record<GraphicsLevel, GraphicsPrefs>> = {
  desktop: {
    low: { fps: '30', sharpness: 0.75, antialias: false, autoQuality: false },
    medium: { fps: '60', sharpness: 1, antialias: true, autoQuality: false },
    high: { fps: '60', sharpness: 1, antialias: true, autoQuality: false },
  },
  touch: {
    low: { fps: '30', sharpness: 0.5, antialias: false, autoQuality: true },
    medium: { fps: '60', sharpness: 0.75, antialias: false, autoQuality: true },
    high: { fps: '60', sharpness: 1, antialias: true, autoQuality: true },
  },
};

export const DEFAULT_LEVEL: GraphicsLevel = 'medium';

export function presetOf(level: GraphicsLevel, touch = touchUI.get()): GraphicsPrefs {
  return { ...PRESETS[touch ? 'touch' : 'desktop'][level] };
}

export interface GraphicsState {
  /** The level chosen, or `custom` once a choice was changed by hand. */
  level: GraphicsLevel | 'custom';
  prefs: GraphicsPrefs;
}

const KEY = 'anti-void.graphics';
/** Before this window the frame rate was kept on its own. */
const OLD_FPS_KEY = 'anti-void.frameRate';

function samePrefs(a: GraphicsPrefs, b: GraphicsPrefs): boolean {
  return (Object.keys(a) as (keyof GraphicsPrefs)[]).every((k) => a[k] === b[k]);
}

/** Every field checked: a missing or broken one takes the default level's value. */
function cleanPrefs(raw: unknown, base: GraphicsPrefs): GraphicsPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);
  return {
    fps: FRAME_RATE_CAPS.includes(r.fps as FrameRateCap) ? (r.fps as FrameRateCap) : base.fps,
    sharpness: clampSharpness(typeof r.sharpness === 'number' ? r.sharpness : base.sharpness),
    antialias: bool(r.antialias, base.antialias),
    autoQuality: bool(r.autoQuality, base.autoQuality),
  };
}

export function clampSharpness(v: number): number {
  if (!Number.isFinite(v)) return 1;
  const stepped = Math.round(v / SHARPNESS.step) * SHARPNESS.step;
  return Math.min(maxSharpness(), Math.max(SHARPNESS.min, Number(stepped.toFixed(2))));
}

/**
 * How much «Авто-качество» has taken off the sharpness right now (1 = nothing). Not saved: it is
 * the device's state this minute, not a choice. The window shows it.
 */
export const autoQualityScale = new Store<number>(1);

function load(): GraphicsState {
  const base = presetOf(DEFAULT_LEVEL);
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) {
      const v = JSON.parse(saved) as { level?: unknown; prefs?: unknown };
      // A level is stored by name only, so a later change to what it sets reaches everyone on it.
      if (GRAPHICS_LEVELS.includes(v.level as GraphicsLevel)) return { level: v.level as GraphicsLevel, prefs: presetOf(v.level as GraphicsLevel) };
      return { level: 'custom', prefs: cleanPrefs(v.prefs, base) };
    }
    // Moving in from the old frame-rate choice: 60 was the default, anything else was the player's own.
    const old = localStorage.getItem(OLD_FPS_KEY);
    if (old && old !== '60' && FRAME_RATE_CAPS.includes(old as FrameRateCap)) return { level: 'custom', prefs: { ...base, fps: old as FrameRateCap } };
  } catch {
    /* private mode or a broken entry: the default level */
  }
  return { level: DEFAULT_LEVEL, prefs: base };
}

export const graphics = new Store<GraphicsState>(load());

function save(state: GraphicsState): void {
  graphics.set(state);
  try {
    localStorage.setItem(KEY, JSON.stringify(state.level === 'custom' ? state : { level: state.level }));
    localStorage.removeItem(OLD_FPS_KEY);
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** Picks a level: every choice is set from it. */
export function setGraphicsLevel(level: GraphicsLevel): void {
  save({ level, prefs: presetOf(level) });
}

/**
 * «Своё» pressed: the choices stay as they are, only the label changes (from now on they are the
 * player's own and no longer follow the level).
 */
export function setGraphicsCustom(): void {
  save({ level: 'custom', prefs: { ...graphics.get().prefs } });
}

/**
 * One choice changed by hand. The row shows the level it now matches (the one already chosen
 * first), or «Своё».
 */
export function setGraphicsPref<K extends keyof GraphicsPrefs>(key: K, value: GraphicsPrefs[K]): void {
  const cur = graphics.get();
  const prefs = { ...cur.prefs, [key]: key === 'sharpness' ? clampSharpness(value as number) : value };
  const order = cur.level === 'custom' ? GRAPHICS_LEVELS : [cur.level, ...GRAPHICS_LEVELS.filter((l) => l !== cur.level)];
  const level = order.find((l) => samePrefs(prefs, presetOf(l))) ?? 'custom';
  save({ level, prefs });
}

/** The prefs as a store of their own fields would be read: `graphicsPref('fps')`. */
export function graphicsPref<K extends keyof GraphicsPrefs>(key: K): GraphicsPrefs[K] {
  return graphics.get().prefs[key];
}

/**
 * «Показывать FPS»: frames the room really drew each second, in ink in the top left corner (like
 * Fraps). Its own switch: the levels never touch it.
 */
const FPS_KEY = 'anti-void.showFps';

function loadShowFps(): boolean {
  try {
    return localStorage.getItem(FPS_KEY) === 'on';
  } catch {
    return false;
  }
}

export const showFps = new Store<boolean>(loadShowFps());

export function setShowFps(on: boolean): void {
  showFps.set(on);
  try {
    localStorage.setItem(FPS_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** Frames the room drew over the last half second, per second; null while no room is shown. */
export const roomFps = new Store<number | null>(null);

// e2e/graphics*.mjs reach this very module (a dev import from the page could be a second copy).
try {
  if (new URLSearchParams(location.search).has('e2e')) (window as unknown as { __graphics?: unknown }).__graphics = { graphics, autoQualityScale, setGraphicsLevel, setGraphicsPref, showFps, setShowFps, roomFps };
} catch {
  /* not in a browser */
}
