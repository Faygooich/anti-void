import { SIZE_MAX, SIZE_MIN, type ToolId } from './brushes';
import type { StrokePoint } from './stroke';

/** A tool per physical key (so the Russian layout picks the same tools), as in graphics editors. */
export const TOOL_KEYS: Readonly<Record<string, ToolId>> = {
  KeyB: 'pencil',
  KeyN: 'pixel',
  KeyM: 'marker',
  KeyS: 'soft',
  KeyE: 'eraser',
  KeyL: 'line',
  KeyU: 'shape',
  KeyG: 'fill',
  KeyI: 'picker',
  KeyW: 'select',
};

/** The letter shown for a tool's key. */
export function toolKeyLabel(tool: ToolId): string {
  const code = Object.keys(TOOL_KEYS).find((c) => TOOL_KEYS[c] === tool);
  return code ? code.slice(3) : '';
}

/** `[` / `]`: a size step down or up — by 1 while small, by 2 from 10, by 4 from 20. */
export function stepSize(size: number, up: boolean): number {
  const step = (s: number) => (s < 10 ? 1 : s < 20 ? 2 : 4);
  const next = up ? size + step(size) : size - step(size - 1);
  return Math.min(SIZE_MAX, Math.max(SIZE_MIN, next));
}

/** 1…9 set the opacity to 10…90 %, 0 to 100 %; null for any other key. */
export function digitOpacity(code: string): number | null {
  const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (!m) return null;
  const d = Number(m[1]);
  return d === 0 ? 1 : d / 10;
}

/** A key typed into a text field is the field's (a slider or a checkbox has no text of its own). */
export function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color'].includes(target.type);
}

/** Shift on the line tool: the line turns to the nearest multiple of 45°. */
export function snapLine(from: StrokePoint, to: StrokePoint): StrokePoint {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return { x: from.x + Math.cos(a) * len, y: from.y + Math.sin(a) * len, p: to.p };
}

/** Shift on a shape: a square or a circle, as big as the longer side of the drag. */
export function squareUp(from: StrokePoint, to: StrokePoint): StrokePoint {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const side = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: from.x + Math.sign(dx || 1) * side, y: from.y + Math.sign(dy || 1) * side, p: to.p };
}

/** Editors on screen, newest last: only the newest takes the keys. */
const open: number[] = [];
let nextId = 0;
export function claimKeys(): { id: number; release(): void } {
  const id = ++nextId;
  open.push(id);
  return { id, release: () => open.splice(open.indexOf(id), 1) };
}
export function hasKeys(id: number): boolean {
  return open[open.length - 1] === id;
}
