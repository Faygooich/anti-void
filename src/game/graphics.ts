import { Store } from '../utils/emitter';
import type { RoomShadeBan } from '../types/subspace';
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
  /** «Частицы»: how much of a room's snow, ash, fireflies... is drawn. */
  particles: ParticleAmount;
  /** «Вспышки и тряска»: the rooms' flashes, lightning and camera shakes. */
  flashes: boolean;
  /** «Ореолы ламп»: the glowing rings round lamps in the dark (their light stays either way). */
  halos: boolean;
  /** «Анимировать картинки»: pictures cut into frames (a sheet) play; off, the first frame stays. */
  animSheets: boolean;
  /** «Анимировать GIF»: GIF pictures of objects, walls and floor play. */
  animGifs: boolean;
  /** «Анимировать пространство вокруг» (the editor's name for the sky): a moving sky plays. The heaviest. */
  animSky: boolean;
  /** «Качество текстур»: how big a picture may be on the GPU; from the next room. */
  textures: TextureQuality;
  /** «Затенение углов»: a soft shade where walls meet the floor, the ceiling and each other. */
  corners: boolean;
  /**
   * «Тени»: `off` only the soft blot under every Матия, as always; `fast` a Матия near a lamp also
   * lays her silhouette on the floor (and on what lies on it); `real` («Реалистичный свет», PC only)
   * the lamps nearest her cast real, blurred shadows of everyone and everything onto the whole room.
   */
  shadows: ShadowMode;
  /** «Мягкие частицы»: snow, rain, dust... melt where they touch anything instead of being cut. PC only. */
  softParticles: boolean;
  /** «Затенение в щелях»: darker where things stand close to walls, the floor and each other (SSAO). PC only. */
  ssao: boolean;
  /** «Свечение ламп»: a soft glow spills round lit lamps and the brightest spots by them (bloom). PC only. */
  bloom: boolean;
  /** «Лучи от ламп»: in a foggy or dusty room the lamps' light shows in the air, cut by shadows. PC only. */
  rays: boolean;
}

export type TextureQuality = 'low' | 'medium' | 'high';

export const TEXTURE_QUALITIES: readonly TextureQuality[] = ['low', 'medium', 'high'];

/**
 * What «Качество текстур» allows: the longer side of an object's or a Матия's picture, of a GIF's
 * atlas, of a sky panorama and a floor or wall picture (px; `high` is what the game always did),
 * and the anisotropy of smooth pictures seen at a slant.
 */
export const TEXTURE_LIMITS: Record<TextureQuality, { picture: number; atlas: number; panorama: number; surface: number; anisotropy: number }> = {
  low: { picture: 1024, atlas: 2048, panorama: 2048, surface: 512, anisotropy: 1 },
  medium: { picture: 2048, atlas: 4096, panorama: 4096, surface: 1024, anisotropy: 2 },
  high: { picture: Infinity, atlas: 4096, panorama: 4096, surface: 1024, anisotropy: 4 },
};

export function textureLimits(): (typeof TEXTURE_LIMITS)[TextureQuality] {
  return TEXTURE_LIMITS[graphicsPref('textures')];
}

export type ShadowMode = 'off' | 'fast' | 'real';

export const SHADOW_MODES: readonly ShadowMode[] = ['off', 'fast', 'real'];

/** «Реалистичный свет» needs a cube of depth pictures per lamp, every frame: not on a phone. */
export function shadowModes(touch = touchUI.get()): readonly ShadowMode[] {
  return touch ? SHADOW_MODES.filter((m) => m !== 'real') : SHADOW_MODES;
}

export type ParticleAmount = 'all' | 'less' | 'min' | 'off';

export const PARTICLE_AMOUNTS: readonly ParticleAmount[] = ['all', 'less', 'min', 'off'];

/** Share of a room's particles drawn at each «Частицы» choice. */
export const PARTICLE_SHARE: Record<ParticleAmount, number> = { all: 1, less: 0.5, min: 0.25, off: 0 };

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
    low: { fps: '30', sharpness: 0.75, antialias: false, autoQuality: false, particles: 'less', flashes: true, halos: true, animSheets: true, animGifs: true, animSky: true, textures: 'medium', corners: false, shadows: 'off', softParticles: false, ssao: false, bloom: false, rays: false },
    medium: { fps: '60', sharpness: 1, antialias: true, autoQuality: false, particles: 'all', flashes: true, halos: true, animSheets: true, animGifs: true, animSky: true, textures: 'high', corners: false, shadows: 'off', softParticles: false, ssao: false, bloom: false, rays: false },
    high: { fps: '60', sharpness: 1, antialias: true, autoQuality: false, particles: 'all', flashes: true, halos: true, animSheets: true, animGifs: true, animSky: true, textures: 'high', corners: true, shadows: 'real', softParticles: true, ssao: true, bloom: true, rays: true },
  },
  touch: {
    low: { fps: '30', sharpness: 0.5, antialias: false, autoQuality: true, particles: 'min', flashes: true, halos: true, animSheets: true, animGifs: true, animSky: false, textures: 'low', corners: false, shadows: 'off', softParticles: false, ssao: false, bloom: false, rays: false },
    medium: { fps: '60', sharpness: 0.75, antialias: false, autoQuality: true, particles: 'less', flashes: true, halos: true, animSheets: true, animGifs: true, animSky: true, textures: 'medium', corners: false, shadows: 'off', softParticles: false, ssao: false, bloom: false, rays: false },
    high: { fps: '60', sharpness: 1, antialias: true, autoQuality: true, particles: 'all', flashes: true, halos: true, animSheets: true, animGifs: true, animSky: true, textures: 'medium', corners: true, shadows: 'fast', softParticles: false, ssao: false, bloom: false, rays: false },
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
    particles: PARTICLE_AMOUNTS.includes(r.particles as ParticleAmount) ? (r.particles as ParticleAmount) : base.particles,
    flashes: bool(r.flashes, base.flashes),
    halos: bool(r.halos, base.halos),
    animSheets: bool(r.animSheets, base.animSheets),
    animGifs: bool(r.animGifs, base.animGifs),
    animSky: bool(r.animSky, base.animSky),
    textures: TEXTURE_QUALITIES.includes(r.textures as TextureQuality) ? (r.textures as TextureQuality) : base.textures,
    corners: bool(r.corners, base.corners),
    shadows: shadowModes().includes(r.shadows as ShadowMode) ? (r.shadows as ShadowMode) : base.shadows,
    softParticles: !touchUI.get() && bool(r.softParticles, base.softParticles),
    ssao: !touchUI.get() && bool(r.ssao, base.ssao),
    bloom: !touchUI.get() && bool(r.bloom, base.bloom),
    rays: !touchUI.get() && bool(r.rays, base.rays),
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

/** A stored state back: a level by name, «Своё» with its choices checked. */
function decode(raw: unknown): GraphicsState {
  const v = (raw && typeof raw === 'object' ? raw : {}) as { level?: unknown; prefs?: unknown };
  // A level is stored by name only, so a later change to what it sets reaches everyone on it.
  if (GRAPHICS_LEVELS.includes(v.level as GraphicsLevel)) return { level: v.level as GraphicsLevel, prefs: presetOf(v.level as GraphicsLevel) };
  return { level: 'custom', prefs: cleanPrefs(v.prefs, presetOf(DEFAULT_LEVEL)) };
}

function encode(state: GraphicsState): unknown {
  return state.level === 'custom' ? state : { level: state.level };
}

function load(): GraphicsState {
  const base = presetOf(DEFAULT_LEVEL);
  try {
    const saved = localStorage.getItem(KEY);
    if (saved) return decode(JSON.parse(saved));
    // Moving in from the old frame-rate choice: 60 was the default, anything else was the player's own.
    const old = localStorage.getItem(OLD_FPS_KEY);
    if (old && old !== '60' && FRAME_RATE_CAPS.includes(old as FrameRateCap)) return { level: 'custom', prefs: { ...base, fps: old as FrameRateCap } };
  } catch {
    /* private mode or a broken entry: the default level */
  }
  return { level: DEFAULT_LEVEL, prefs: base };
}

export const graphics = new Store<GraphicsState>(load());

/** The player's own settings for every room (the ones in effect where no subspace has its own). */
let general = graphics.get();
/** The general ones as they were when the player came into this room: the tuning done here before «Сохранить для» was for the room. */
let generalOnEntry = general;

/**
 * Graphics saved for a subspace («Сохранить для @...»), kept on this device only, by handle. In
 * such a room they replace the general ones; changes made there last until the player leaves,
 * unless saved again.
 */
const ROOMS_KEY = 'anti-void.graphics.rooms';

/** The room the player is in (`handle`, null outside) and whether it has graphics of its own. */
export const roomGraphics = new Store<{ handle: string | null; own: boolean }>({ handle: null, own: false });

function readRooms(): Record<string, unknown> {
  try {
    const v = JSON.parse(localStorage.getItem(ROOMS_KEY) ?? '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function writeRooms(rooms: Record<string, unknown>): void {
  try {
    if (Object.keys(rooms).length) localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms));
    else localStorage.removeItem(ROOMS_KEY);
  } catch {
    /* private mode: kept until the tab closes (only in this room's state) */
  }
}

function save(state: GraphicsState): void {
  graphics.set(state);
  // In a room with its own graphics a change is for now only: the general ones stay as they were.
  if (!roomGraphics.get().own) saveGeneral(state);
}

function saveGeneral(state: GraphicsState): void {
  general = state;
  try {
    localStorage.setItem(KEY, JSON.stringify(encode(state)));
    localStorage.removeItem(OLD_FPS_KEY);
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** The player came into a subspace: its own graphics, if saved here, take over. */
export function enterRoomGraphics(handle: string): void {
  const cur = roomGraphics.get();
  if (cur.handle === handle) return;
  const saved = readRooms()[handle];
  if (saved !== undefined) graphics.set(decode(saved));
  else if (cur.own) graphics.set(general);
  generalOnEntry = general;
  roomGraphics.set({ handle, own: saved !== undefined });
}

/** The player left the room: the general graphics again. */
export function leaveRoomGraphics(): void {
  if (roomGraphics.get().own) graphics.set(general);
  roomGraphics.set({ handle: null, own: false });
  setRoomShadeBan(undefined);
}

/**
 * «Сохранить для @...»: the graphics as they are now become this subspace's own; the general ones
 * are as they were when the player came in.
 */
export function saveRoomGraphics(): void {
  const { handle } = roomGraphics.get();
  if (!handle) return;
  writeRooms({ ...readRooms(), [handle]: encode(graphics.get()) });
  // What was tuned here before saving was for this room: the general ones go back to how they were.
  if (!roomGraphics.get().own && general !== generalOnEntry) saveGeneral(generalOnEntry);
  roomGraphics.set({ handle, own: true });
}

/** «Сбросить»: the subspace forgets its own graphics, the general ones are back. */
export function resetRoomGraphics(): void {
  const { handle } = roomGraphics.get();
  if (!handle) return;
  const rooms = readRooms();
  delete rooms[handle];
  writeRooms(rooms);
  graphics.set(general);
  roomGraphics.set({ handle, own: false });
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

/**
 * What the room the player is in does not let them turn on (its author's choice, in «Комната» of
 * the editor). The player's own choice is kept as it is and comes back in other rooms.
 */
export const roomShadeBan = new Store<RoomShadeBan>({ corners: false, ssao: false });

/** The room's ban changed (a room entered, the author ticked a box). Same value: nothing is told. */
export function setRoomShadeBan(ban: RoomShadeBan | undefined): void {
  const next = { corners: ban?.corners ?? false, ssao: ban?.ssao ?? false };
  const cur = roomShadeBan.get();
  if (cur.corners !== next.corners || cur.ssao !== next.ssao) roomShadeBan.set(next);
}

/** The prefs as a store of their own fields would be read: `graphicsPref('fps')`. */
export function graphicsPref<K extends keyof GraphicsPrefs>(key: K): GraphicsPrefs[K] {
  if ((key === 'corners' || key === 'ssao') && roomShadeBan.get()[key as 'corners' | 'ssao']) return false as GraphicsPrefs[K];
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

/**
 * Saving the battery: while a window covers the picture (a Dialog, «Поверните телефон») every
 * Engine draws at most this often; at full rate again once it is closed.
 */
export const COVERED_FPS = 15;

/** How many windows cover the picture now. */
export const screenCovered = new Store<number>(0);

/** A window opens over the picture; call what it returns when it closes. */
export function coverScreen(): () => void {
  screenCovered.set(screenCovered.get() + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    screenCovered.set(Math.max(0, screenCovered.get() - 1));
  };
}

/**
 * «Живая Матия на главной»: off, the home screen's Матия stands still (no moves, no guests, no
 * Церетэл) and is drawn twice a second only. Its own switch: the levels never touch it.
 */
const HOME_KEY = 'anti-void.homeMatia';

function loadHomeMatia(): boolean {
  try {
    return localStorage.getItem(HOME_KEY) !== 'off';
  } catch {
    return true;
  }
}

export const homeMatiaLive = new Store<boolean>(loadHomeMatia());

export function setHomeMatiaLive(on: boolean): void {
  homeMatiaLive.set(on);
  try {
    localStorage.setItem(HOME_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** How often a still Engine (`Engine.frozen`) draws: enough for pictures still loading to show up. */
export const FROZEN_FPS = 2;

/** Frames the room drew over the last half second, per second; null while no room is shown. */
export const roomFps = new Store<number | null>(null);

// e2e/graphics*.mjs reach this very module (a dev import from the page could be a second copy).
try {
  if (new URLSearchParams(location.search).has('e2e')) (window as unknown as { __graphics?: unknown }).__graphics = { graphics, autoQualityScale, setGraphicsLevel, setGraphicsPref, showFps, setShowFps, roomFps, screenCovered, setHomeMatiaLive, roomGraphics };
} catch {
  /* not in a browser */
}

/**
 * The New Year group photo's final picture: the best graphics there are, for the moment it is drawn
 * (never saved, so the player's own settings come back). Returns the way back.
 */
export function borrowBestGraphics(): () => void {
  const prev = graphics.get();
  graphics.set({ level: 'high', prefs: { ...presetOf('high', false), sharpness: maxSharpness(false), autoQuality: false } });
  return () => graphics.set(prev);
}
