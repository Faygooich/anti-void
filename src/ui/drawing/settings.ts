import { Store } from '../../utils/emitter';
import { OPACITY_MIN, SIZE_MAX, SIZE_MIN, TOOL_DEFAULTS, TOOLS, type ShapeFill, type ShapeKind, type ToolId } from './brushes';
import { HEX } from './color';
import { BUILT_IN_PRESETS, DYNAMICS_DEFAULTS, isBuiltIn, kindOf, OWN_PRESET_MAX, PRESET_NAME_MAX, readDynamics, readOwnPresets, type BrushDynamics, type BrushKind, type DynamicsKey, type OwnPreset, type PresetIcon, BUILT_IN_ICON } from './dynamics';
import { SELECT_KINDS, WAND_MAX, WAND_TOLERANCE, type SelectKind } from './selection';
import { SMOOTHINGS, type Smoothing } from './stroke';

/** The ready palette: dark, grey, white and nine colours. */
export const DRAW_COLORS = ['#2c2a27', '#8a857c', '#ffffff', '#e8594a', '#f08c3a', '#f2d45c', '#6fbf5a', '#3f9b6b', '#5aa9e6', '#4d59c4', '#8a5cc7', '#e05a7b'] as const;
/** How many colours picked by hand (or with the pipette) the editor remembers. */
export const RECENT_MAX = 8;

/**
 * What lies under the drawing. `white` and `black` go into the picture; the see-through ones
 * only show while drawing, the file stays clear there.
 */
export const DRAW_BACKGROUNDS = ['white', 'clearWhite', 'black', 'clearBlack', 'checkLight', 'checkDark'] as const;
export type DrawBackground = (typeof DRAW_BACKGROUNDS)[number];
/** The colour a solid background puts into the picture, or null for a see-through one. */
export function backgroundFill(bg: DrawBackground): string | null {
  return bg === 'white' ? '#ffffff' : bg === 'black' ? '#000000' : null;
}

/** The editor as it was left, on this device: the same in the guestbook and in stickers. */
export interface DrawSettings {
  tool: ToolId;
  color: string;
  /** Each tool keeps its own size and opacity. */
  tools: Record<ToolId, { size: number; opacity: number }>;
  smoothing: Smoothing;
  shape: ShapeKind;
  shapeFill: ShapeFill;
  /** The eraser takes whole pixels away (for the pixel pencil's drawings). */
  eraserPixels: boolean;
  /** The bucket fills by the pixel pencil's grid, crisp. */
  fillPixels: boolean;
  /** Newest first. */
  recent: string[];
  background: DrawBackground;
  /** The selection tool's way: a rectangle, a lasso or the magic wand (W again goes round them). */
  selectKind: SelectKind;
  /** The wand: how far a colour may be from the clicked one, and whether only the area round the click. */
  wandTolerance: number;
  wandContiguous: boolean;
  /** «Кисть»'s preset in use: a ready one's name or an own one's id. */
  preset: string;
  /** The ready presets' and the eraser's settings: tapers, pressure, speed (see dynamics.ts). */
  dynamics: Record<DynamicsKey, BrushDynamics>;
  /** Presets of one's own, in the order saved. */
  ownPresets: OwnPreset[];
}

const KEY = 'anti-void.drawing';

function defaults(): DrawSettings {
  return { tool: 'brush', color: DRAW_COLORS[0], tools: structuredClone(TOOL_DEFAULTS), smoothing: 'light', shape: 'rect', shapeFill: 'outline', eraserPixels: false, fillPixels: false, recent: [], background: 'clearWhite', selectKind: 'rect', wandTolerance: WAND_TOLERANCE, wandContiguous: true, preset: 'pen', dynamics: structuredClone(DYNAMICS_DEFAULTS), ownPresets: [] };
}

const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && v >= min && v <= max ? v : fallback);

function load(): DrawSettings {
  try {
    return readSettings(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>);
  } catch {
    return defaults();
  }
}

/** Saved settings made safe, anything missing or wrong from the defaults. */
export function readSettings(saved: Record<string, unknown>): DrawSettings {
  const d = defaults();
  const tools = (saved.tools ?? {}) as Record<string, { size?: unknown; opacity?: unknown }>;
  // Saved before «Кисть» took in the pencil, the marker and the soft brush: the one in use becomes its preset (the marker, gone, the pencil), with its size.
  const was = saved.tool === 'pencil' || saved.tool === 'marker' || saved.tool === 'soft' ? saved.tool : null;
  if (!tools.brush) tools.brush = tools[was ?? 'pencil'] ?? {};
  if (was) saved.tool = 'brush';
  const old = was === 'marker' ? 'pencil' : was;
  const own = readOwnPresets(saved.ownPresets);
  // Saved before there was a pen: the pencil of then is the pen now.
  const penless = !(saved.dynamics && typeof saved.dynamics === 'object' && 'pen' in saved.dynamics);
  const kept = typeof saved.preset === 'string' && (isBuiltIn(saved.preset) || own.some((p) => p.id === saved.preset)) ? saved.preset : (old ?? 'pen');
  const preset = penless && kept === 'pencil' ? 'pen' : kept;
  for (const t of TOOLS) {
    d.tools[t] = { size: num(tools[t]?.size, SIZE_MIN, SIZE_MAX, d.tools[t].size), opacity: num(tools[t]?.opacity, OPACITY_MIN, 1, d.tools[t].opacity) };
  }
  return {
    ...d,
    tool: TOOLS.includes(saved.tool as ToolId) && saved.tool !== 'picker' ? (saved.tool as ToolId) : d.tool,
    color: typeof saved.color === 'string' && HEX.test(saved.color) ? saved.color : d.color,
    smoothing: SMOOTHINGS.includes(saved.smoothing as Smoothing) ? (saved.smoothing as Smoothing) : d.smoothing,
    shape: saved.shape === 'ellipse' ? 'ellipse' : 'rect',
    shapeFill: saved.shapeFill === 'filled' ? 'filled' : 'outline',
    eraserPixels: saved.eraserPixels === true,
    fillPixels: saved.fillPixels === true,
    selectKind: SELECT_KINDS.includes(saved.selectKind as SelectKind) ? (saved.selectKind as SelectKind) : d.selectKind,
    wandTolerance: num(saved.wandTolerance, 0, WAND_MAX, d.wandTolerance),
    wandContiguous: saved.wandContiguous !== false,
    // Settings saved before the ⚙ cards have none: every brush starts as it comes.
    dynamics: readDynamics(saved.dynamics),
    ownPresets: own,
    preset,
    background: DRAW_BACKGROUNDS.includes(saved.background as DrawBackground) ? (saved.background as DrawBackground) : d.background,
    recent: Array.isArray(saved.recent) ? saved.recent.filter((c): c is string => typeof c === 'string' && HEX.test(c)).slice(0, RECENT_MAX) : [],
  };
}

export const drawSettings = new Store<DrawSettings>(load());

export function setDrawSettings(patch: Partial<DrawSettings>): void {
  const next = { ...drawSettings.get(), ...patch };
  drawSettings.set(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode: the editor just isn't remembered.
  }
}

/** Size or opacity of one tool. */
export function setToolSetting(tool: ToolId, patch: Partial<{ size: number; opacity: number }>): void {
  const s = drawSettings.get();
  setDrawSettings({ tools: { ...s.tools, [tool]: { ...s.tools[tool], ...patch } } });
}

/** «Кисть»'s preset in use: its name (null for a ready one: the editor names it), how it lays paint, its settings, and whether it is one's own. */
export function activePreset(s: DrawSettings): { id: string; name: string | null; icon: PresetIcon; kind: BrushKind; dynamics: BrushDynamics; own: boolean } {
  const own = s.ownPresets.find((p) => p.id === s.preset);
  if (own) return { ...own, kind: kindOf(own.dynamics), own: true };
  const id = isBuiltIn(s.preset) ? s.preset : 'pen';
  return { id, name: null, icon: BUILT_IN_ICON[id], kind: kindOf(s.dynamics[id]), dynamics: s.dynamics[id], own: false };
}

/** Every preset in the card's order: the ready ones, then one's own. */
export function presetIds(s: DrawSettings): string[] {
  return [...BUILT_IN_PRESETS, ...s.ownPresets.map((p) => p.id)];
}

/** «Кисть» with preset `id`. */
export function choosePreset(id: string): void {
  setDrawSettings({ tool: 'brush', preset: id });
}

/** B again: the next preset round. */
export function nextPreset(): void {
  const s = drawSettings.get();
  const ids = presetIds(s);
  choosePreset(ids[(ids.indexOf(s.preset) + 1) % ids.length]!);
}

/** The settings of the preset in use (or of the eraser) changed; `null` puts a ready one back as it comes («Сбросить»). */
export function setBrushDynamics(which: 'brush' | 'eraser', patch: Partial<BrushDynamics> | null): void {
  const s = drawSettings.get();
  const key = which === 'eraser' ? 'eraser' : s.preset;
  const own = s.ownPresets.find((p) => p.id === key);
  if (own) {
    if (patch) setDrawSettings({ ownPresets: s.ownPresets.map((p) => (p === own ? { ...p, dynamics: { ...p.dynamics, ...patch } } : p)) });
    return;
  }
  const k: DynamicsKey = key === 'eraser' ? 'eraser' : isBuiltIn(key) ? key : 'pen';
  setDrawSettings({ dynamics: { ...s.dynamics, [k]: patch ? { ...s.dynamics[k], ...patch } : { ...DYNAMICS_DEFAULTS[k] } } });
}

const cleanName = (name: string) => name.trim().slice(0, PRESET_NAME_MAX);

/** The preset in use kept under a name and icon of one's own, and picked; false when there are OWN_PRESET_MAX already or no name. */
export function savePreset(name: string, icon: PresetIcon): boolean {
  const s = drawSettings.get();
  const n = cleanName(name);
  if (!n || s.ownPresets.length >= OWN_PRESET_MAX) return false;
  const from = activePreset(s);
  const made: OwnPreset = { id: `own:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, name: n, icon, dynamics: { ...from.dynamics } };
  setDrawSettings({ ownPresets: [...s.ownPresets, made], preset: made.id, tool: 'brush' });
  return true;
}

/** An own preset's new name and icon. */
export function renamePreset(id: string, name: string, icon: PresetIcon): void {
  const n = cleanName(name);
  if (!n) return;
  const s = drawSettings.get();
  setDrawSettings({ ownPresets: s.ownPresets.map((p) => (p.id === id ? { ...p, name: n, icon } : p)) });
}

/** An own preset goes; in use, «Кисть» goes back to the pencil. */
export function deletePreset(id: string): void {
  const s = drawSettings.get();
  setDrawSettings({ ownPresets: s.ownPresets.filter((p) => p.id !== id), preset: s.preset === id ? 'pen' : s.preset });
}

/** A colour picked by hand or with the pipette: it becomes the colour and heads the recent ones (ready-palette colours aren't listed). */
export function pickColor(color: string, remember: boolean): void {
  const s = drawSettings.get();
  const c = color.toLowerCase();
  const recent = remember && !DRAW_COLORS.includes(c as (typeof DRAW_COLORS)[number]) ? [c, ...s.recent.filter((r) => r !== c)].slice(0, RECENT_MAX) : s.recent;
  setDrawSettings({ color: c, recent });
}
