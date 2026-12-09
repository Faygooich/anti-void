/**
 * How a brush answers the hand, as in ibis (its ⚙ settings): every value 0…1.
 * - `taperStart`: how long the line thins to a point where it starts (0 = not at all, 1 = TAPER_MAX × its size).
 * - `taperEnd`: how thin it gets at its end (0 = not at all, 1 = to a point), over `viscosity`.
 * - `viscosity`: how long the end's thinning is (0 = none, 1 = TAPER_MAX × the size): while the line is
 *   drawn its end thins to where the pen is now, and only that far behind it does it still change;
 *   once the pen lifts the line stays as it showed.
 * - `minSize`: how thin a light touch (or a fast stroke) gets, as a share of the size.
 * - `pressureSize`, `pressureOpacity`: how much the pressure (a pen's, or the fake one) thins it
 *   and makes it fainter (fainter only for a soft brush, which lays dabs).
 * - `speedSize`: how much a fast stroke thins it, with any pointer.
 * - `fakePressure`: a mouse and a finger have no pressure: a light one is made up from the speed.
 * - `spacing`, `hardness`: a soft brush's dabs, how far apart (share of its width) and how hard their edge.
 */
export interface BrushDynamics {
  taperStart: number;
  taperEnd: number;
  viscosity: number;
  minSize: number;
  pressureSize: number;
  pressureOpacity: number;
  speedSize: number;
  fakePressure: boolean;
  spacing: number;
  hardness: number;
}

/** How a brush lays paint: a solid round line, or soft dabs fading at the edge. */
export type BrushKind = 'hard' | 'soft';

/** «Кисть»'s ready presets (in the order the card lists them), and the eraser: their settings are kept by these names. */
export const BUILT_IN_PRESETS = ['pen', 'pencil', 'soft'] as const;
export type BuiltInPreset = (typeof BUILT_IN_PRESETS)[number];
export type DynamicsKey = BuiltInPreset | 'eraser';
export const DYNAMICS_KEYS: readonly DynamicsKey[] = [...BUILT_IN_PRESETS, 'eraser'];

export function isBuiltIn(id: string): id is BuiltInPreset {
  return (BUILT_IN_PRESETS as readonly string[]).includes(id);
}


/** The icons a preset of one's own can have (the ready ones' first, each in the icon set). */
export const PRESET_ICONS = ['crayon', 'marker', 'softBrush', 'brushInk', 'brushNib', 'brushFeather', 'brushRoller', 'brushSparkle', 'palette'] as const;
export type PresetIcon = (typeof PRESET_ICONS)[number];
/** A ready preset's icon. */
export const BUILT_IN_ICON: Record<BuiltInPreset, PresetIcon> = { pen: 'marker', pencil: 'crayon', soft: 'softBrush' };

/** A preset a player saved: its name and icon and its settings (not the size or opacity, which «Кисть» keeps for all). */
export interface OwnPreset {
  id: string;
  name: string;
  icon: PresetIcon;
  dynamics: BrushDynamics;
}
/** How many presets of one's own are kept. */
export const OWN_PRESET_MAX = 20;
export const PRESET_NAME_MAX = 24;

/** The longest taper, in brush sizes. */
export const TAPER_MAX = 16;
/** The thinnest a taper gets at its very tip, as a share of the width. */
export const TAPER_TIP = 0.08;

/**
 * Each ready preset as it comes (and after «Сбросить»): the pen thins at its ends and under a
 * light or a fast hand (the fake pressure); the pencil keeps one width whatever the hand does; the
 * eraser and the soft brush answer only a real pen, as before.
 */
export const DYNAMICS_DEFAULTS: Record<DynamicsKey, BrushDynamics> = {
  pen: { taperStart: 0.5, taperEnd: 1, viscosity: 0.1, minSize: 0.25, pressureSize: 1, pressureOpacity: 0, speedSize: 0, fakePressure: true, spacing: 0.15, hardness: 1 },
  pencil: { taperStart: 0, taperEnd: 0, viscosity: 0.15, minSize: 1, pressureSize: 0, pressureOpacity: 0, speedSize: 0, fakePressure: false, spacing: 0.15, hardness: 1 },
  soft: { taperStart: 0.25, taperEnd: 0, viscosity: 0.15, minSize: 0.4, pressureSize: 1, pressureOpacity: 1, speedSize: 0, fakePressure: false, spacing: 0.15, hardness: 0 },
  eraser: { taperStart: 0, taperEnd: 0, viscosity: 0.15, minSize: 0.25, pressureSize: 1, pressureOpacity: 0, speedSize: 0, fakePressure: false, spacing: 0.15, hardness: 1 },
};

/** What the settings show: the same for every brush and the eraser. */
export const DYNAMICS_FIELDS: readonly (keyof BrushDynamics)[] = ['taperStart', 'taperEnd', 'viscosity', 'minSize', 'pressureSize', 'pressureOpacity', 'speedSize', 'fakePressure', 'spacing', 'hardness'];

/**
 * How a brush lays paint, from its settings: a solid round line when its edge is all hard and the
 * pressure leaves its paint whole (a pen, a pencil), else soft dabs (a soft brush).
 */
export function kindOf(d: BrushDynamics): BrushKind {
  return d.hardness >= 1 && d.pressureOpacity <= 0 ? 'hard' : 'soft';
}

const unit = (v: unknown, fallback: number) => (typeof v === 'number' && v >= 0 && v <= 1 ? v : fallback);

/** One brush's saved settings made safe, anything missing or wrong from `d`. */
export function readOne(saved: unknown, d: BrushDynamics): BrushDynamics {
  const s = (saved && typeof saved === 'object' ? saved : {}) as Partial<Record<keyof BrushDynamics, unknown>>;
  return {
    taperStart: unit(s.taperStart, d.taperStart),
    taperEnd: unit(s.taperEnd, d.taperEnd),
    viscosity: unit(s.viscosity, d.viscosity),
    minSize: unit(s.minSize, d.minSize),
    pressureSize: unit(s.pressureSize, d.pressureSize),
    pressureOpacity: unit(s.pressureOpacity, d.pressureOpacity),
    speedSize: unit(s.speedSize, d.speedSize),
    fakePressure: typeof s.fakePressure === 'boolean' ? s.fakePressure : d.fakePressure,
    spacing: Math.max(0.05, unit(s.spacing, d.spacing)),
    hardness: unit(s.hardness, d.hardness),
  };
}

/**
 * The ready presets' and the eraser's saved settings made safe. Saved before there was a pen, the
 * pencil's were what is now the pen's (the pencil came anew, even).
 */
export function readDynamics(saved: unknown): Record<DynamicsKey, BrushDynamics> {
  let all = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
  if (!('pen' in all)) all = { ...all, pen: all.pencil, pencil: undefined };
  const out = {} as Record<DynamicsKey, BrushDynamics>;
  for (const b of DYNAMICS_KEYS) out[b] = readOne(all[b], DYNAMICS_DEFAULTS[b]);
  return out;
}

/** Saved presets of one's own made safe: named, at most OWN_PRESET_MAX, no id twice. */
export function readOwnPresets(saved: unknown): OwnPreset[] {
  if (!Array.isArray(saved)) return [];
  const seen = new Set<string>();
  const out: OwnPreset[] = [];
  for (const p of saved as Partial<OwnPreset>[]) {
    if (!p || typeof p.id !== 'string' || !p.id.startsWith('own:') || seen.has(p.id) || typeof p.name !== 'string' || !p.name.trim()) continue;
    seen.add(p.id);
    // Saved when a preset said how it laid paint (`kind`): what it lacks comes from the ready one of that kind.
    const soft = (p as { kind?: unknown }).kind === 'soft';
    const dynamics = readOne(p.dynamics, DYNAMICS_DEFAULTS[soft ? 'soft' : 'pen']);
    const icon = PRESET_ICONS.includes(p.icon as PresetIcon) ? (p.icon as PresetIcon) : kindOf(dynamics) === 'soft' ? 'softBrush' : 'crayon';
    out.push({ id: p.id, name: p.name.trim().slice(0, PRESET_NAME_MAX), icon, dynamics });
    if (out.length >= OWN_PRESET_MAX) break;
  }
  return out;
}

/** 0 when still, 1 at a fast stroke: screen px per ms, smoothed. */
export const SPEED_SLOW = 0.3;
export const SPEED_FAST = 3;
export function speedShare(pxPerMs: number): number {
  return Math.min(1, Math.max(0, (pxPerMs - SPEED_SLOW) / (SPEED_FAST - SPEED_SLOW)));
}

/** The pressure a mouse or a finger is given at a speed share (0…1): full when slow, light when fast. */
export function fakePressure(speed: number): number {
  return 1 - 0.75 * Math.min(1, Math.max(0, speed));
}

/** The share of its size a brush draws at, from the pressure (0…1) and the speed share (0…1); never under `minSize`. */
export function widthShare(d: BrushDynamics, pressure: number, speed: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  const lost = d.pressureSize * (1 - p) + d.speedSize * Math.min(1, Math.max(0, speed));
  return Math.max(d.minSize, 1 - (1 - d.minSize) * Math.min(1, lost));
}

/** How strongly a soft dab lays paint at a pressure (1 = as set). */
export function flowShare(d: BrushDynamics, pressure: number): number {
  const p = Math.min(1, Math.max(0, pressure));
  return 1 - 0.85 * d.pressureOpacity * (1 - p);
}

/**
 * The tapers' share at a point `at` canvas px along a stroke `length` long so far (Infinity: no end),
 * for a start taper `start` canvas px long and an end one `end` long thinning `depth` (0…1, 1 to a
 * point). Eases in and out. Neither depends on how long the stroke grows beyond them: the start stays
 * as it was drawn, and only the last `end` px still change as the pen goes on.
 */
export function taperShare(at: number, length: number, start: number, end: number, depth = 1): number {
  const ease = (t: number, tip: number) => {
    const c = Math.min(1, Math.max(0, t));
    return tip + (1 - tip) * Math.sin((c * Math.PI) / 2);
  };
  let k = 1;
  if (start > 0) k = Math.min(k, ease(at / start, TAPER_TIP));
  if (end > 0 && depth > 0 && Number.isFinite(length)) k = Math.min(k, ease((length - at) / end, 1 - depth * (1 - TAPER_TIP)));
  return k;
}
