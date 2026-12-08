import { Store } from '../../utils/emitter';
import { OPACITY_MIN, SIZE_MAX, SIZE_MIN, TOOL_DEFAULTS, TOOLS, type ShapeFill, type ShapeKind, type ToolId } from './brushes';
import { HEX } from './color';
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
}

const KEY = 'anti-void.drawing';

function defaults(): DrawSettings {
  return { tool: 'pencil', color: DRAW_COLORS[0], tools: structuredClone(TOOL_DEFAULTS), smoothing: 'light', shape: 'rect', shapeFill: 'outline', eraserPixels: false, fillPixels: false, recent: [], background: 'clearWhite', selectKind: 'rect', wandTolerance: WAND_TOLERANCE, wandContiguous: true };
}

const num = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && v >= min && v <= max ? v : fallback);

function load(): DrawSettings {
  const d = defaults();
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const tools = (saved.tools ?? {}) as Record<string, { size?: unknown; opacity?: unknown }>;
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
      background: DRAW_BACKGROUNDS.includes(saved.background as DrawBackground) ? (saved.background as DrawBackground) : d.background,
      recent: Array.isArray(saved.recent) ? saved.recent.filter((c): c is string => typeof c === 'string' && HEX.test(c)).slice(0, RECENT_MAX) : [],
    };
  } catch {
    return d;
  }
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

/** A colour picked by hand or with the pipette: it becomes the colour and heads the recent ones (ready-palette colours aren't listed). */
export function pickColor(color: string, remember: boolean): void {
  const s = drawSettings.get();
  const c = color.toLowerCase();
  const recent = remember && !DRAW_COLORS.includes(c as (typeof DRAW_COLORS)[number]) ? [c, ...s.recent.filter((r) => r !== c)].slice(0, RECENT_MAX) : s.recent;
  setDrawSettings({ color: c, recent });
}
