import { objectColliders } from '../game/objects/colliders';
import { STEP_UP } from '../game/room/collision';
import type { FloorPoint } from '../types/interaction';
import type { RoomDimensions, SubspaceObject } from '../types/subspace';
import { insideWithMargin, shapeOf } from './roomShape';

/**
 * Where an NPC can walk: the room's floor in square cells, a cell free when a Матия standing on its
 * middle would touch neither the walls nor anything solid. Pure arithmetic, the same on the server
 * and in tests; the authority builds it once per change of the room.
 */

/** Cell side, metres (in the usual room; a big one gets bigger cells, see `cellSide`). */
export const NAV_CELL = 0.2;
/** The most cells a grid may have: a 72 × 72 m room would otherwise be 130 000 cells to search. */
const MAX_CELLS = 40_000;
/** How far an NPC keeps from walls and things: about a Матия's half width. */
export const NAV_RADIUS = 0.25;
/** Things whose bottom is higher than this are walked under (a shelf, a hanging lamp). */
const HEADROOM = 1.4;

/** A round obstacle that is not part of the room: a Матия standing in the way. */
export interface NavDisc {
  x: number;
  z: number;
  r: number;
}

export interface NavGrid {
  /** Cell side, metres. */
  cell: number;
  cols: number;
  rows: number;
  /** World x, z of cell (0, 0)'s middle. */
  x0: number;
  z0: number;
  /** 1 = blocked. */
  blocked: Uint8Array;
}

/** The cells a walking NPC must keep out of, for the room as it is now (and `discs` besides). */
export function buildNavGrid(room: RoomDimensions, objects: readonly SubspaceObject[], discs: readonly NavDisc[] = []): NavGrid {
  const shape = shapeOf(room);
  const { box } = shape;
  const width = box.maxX - box.minX;
  const depth = box.maxZ - box.minZ;
  const cell = Math.max(NAV_CELL, Math.sqrt((width * depth) / MAX_CELLS));
  const cols = Math.max(1, Math.floor(width / cell));
  const rows = Math.max(1, Math.floor(depth / cell));
  const x0 = box.minX + (width - (cols - 1) * cell) / 2;
  const z0 = box.minZ + (depth - (rows - 1) * cell) / 2;
  const blocked = new Uint8Array(cols * rows);
  // Off the floor, or nearer to a wall (of any stretch, round any corner) than an NPC's half width.
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!insideWithMargin(shape, x0 + c * cell, z0 + r * cell, NAV_RADIUS)) blocked[r * cols + c] = 1;
    }
  }
  const mark = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    const c0 = Math.max(0, Math.ceil((minX - x0) / cell));
    const c1 = Math.min(cols - 1, Math.floor((maxX - x0) / cell));
    const r0 = Math.max(0, Math.ceil((minZ - z0) / cell));
    const r1 = Math.min(rows - 1, Math.floor((maxZ - z0) / cell));
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) blocked[r * cols + c] = 1;
  };
  for (const o of objects) {
    // Only solid standing things block; a pushed thing is walked into, not around.
    if (o.kind !== 'spatial' || o.push) continue;
    for (const b of objectColliders(o)) {
      if ((b.maxY ?? Infinity) <= STEP_UP || (b.minY ?? 0) >= HEADROOM) continue;
      mark(b.minX - NAV_RADIUS, b.maxX + NAV_RADIUS, b.minZ - NAV_RADIUS, b.maxZ + NAV_RADIUS);
    }
  }
  for (const d of discs) {
    const reach = d.r + NAV_RADIUS;
    const c0 = Math.max(0, Math.ceil((d.x - reach - x0) / cell));
    const c1 = Math.min(cols - 1, Math.floor((d.x + reach - x0) / cell));
    const r0 = Math.max(0, Math.ceil((d.z - reach - z0) / cell));
    const r1 = Math.min(rows - 1, Math.floor((d.z + reach - z0) / cell));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) if (Math.hypot(x0 + c * cell - d.x, z0 + r * cell - d.z) <= reach) blocked[r * cols + c] = 1;
    }
  }
  return { cell, cols, rows, x0, z0, blocked };
}

const cellOf = (g: NavGrid, p: FloorPoint) => ({
  c: Math.min(g.cols - 1, Math.max(0, Math.round((p.x - g.x0) / g.cell))),
  r: Math.min(g.rows - 1, Math.max(0, Math.round((p.z - g.z0) / g.cell))),
});
const free = (g: NavGrid, c: number, r: number) => c >= 0 && r >= 0 && c < g.cols && r < g.rows && !g.blocked[r * g.cols + c];
const middle = (g: NavGrid, i: number): FloorPoint => ({ x: g.x0 + (i % g.cols) * g.cell, z: g.z0 + Math.floor(i / g.cols) * g.cell });

/** Whether a point is somewhere an NPC may stand. */
export function standable(g: NavGrid, p: FloorPoint): boolean {
  const { c, r } = cellOf(g, p);
  return free(g, c, r);
}

/** The free cell nearest to `p` (by a widening search), or null in a room with no floor to stand on. */
function nearestFree(g: NavGrid, p: FloorPoint): number | null {
  const { c, r } = cellOf(g, p);
  if (free(g, c, r)) return r * g.cols + c;
  const most = Math.max(g.cols, g.rows);
  for (let ring = 1; ring < most; ring++) {
    let best: number | null = null;
    let bestD = Infinity;
    for (let dr = -ring; dr <= ring; dr++) {
      for (let dc = -ring; dc <= ring; dc++) {
        if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring || !free(g, c + dc, r + dr)) continue;
        const i = (r + dr) * g.cols + c + dc;
        const m = middle(g, i);
        const d = Math.hypot(m.x - p.x, m.z - p.z);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      }
    }
    if (best !== null) return best;
  }
  return null;
}

const STEPS = [
  [1, 0, 1],
  [-1, 0, 1],
  [0, 1, 1],
  [0, -1, 1],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
] as const;

/**
 * Cells from `start` to `goal` (both free) by A*, never cutting a blocked corner. When the goal can't
 * be reached, to the reachable cell nearest to it. Returns the cell indices, start first.
 */
function search(g: NavGrid, start: number, goal: number): { cells: number[]; reached: boolean } {
  const n = g.cols * g.rows;
  const cost = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const goalM = middle(g, goal);
  const h = (i: number) => {
    const dc = Math.abs((i % g.cols) - (goal % g.cols));
    const dr = Math.abs(Math.floor(i / g.cols) - Math.floor(goal / g.cols));
    return Math.max(dc, dr) + (Math.SQRT2 - 1) * Math.min(dc, dr);
  };
  // A binary heap of [f, cell].
  const heap: [number, number][] = [];
  const push = (f: number, i: number) => {
    heap.push([f, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p]![0] <= heap[k]![0]) break;
      [heap[p], heap[k]] = [heap[k]!, heap[p]!];
      k = p;
    }
  };
  const pop = (): number => {
    const top = heap[0]![1];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1;
        const r = l + 1;
        let m = k;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k]!, heap[m]!];
        k = m;
      }
    }
    return top;
  };
  cost[start] = 0;
  push(h(start), start);
  let nearest = start;
  let nearestD = Infinity;
  while (heap.length) {
    const i = pop();
    if (closed[i]) continue;
    closed[i] = 1;
    const m = middle(g, i);
    const d = Math.hypot(m.x - goalM.x, m.z - goalM.z);
    if (d < nearestD) {
      nearestD = d;
      nearest = i;
    }
    if (i === goal) break;
    const c = i % g.cols;
    const r = Math.floor(i / g.cols);
    for (const [dc, dr, w] of STEPS) {
      const nc = c + dc;
      const nr = r + dr;
      if (!free(g, nc, nr)) continue;
      if (dc && dr && (!free(g, c + dc, r) || !free(g, c, r + dr))) continue;
      const j = nr * g.cols + nc;
      const next = cost[i]! + w;
      if (next >= cost[j]!) continue;
      cost[j] = next;
      from[j] = i;
      push(next + h(j), j);
    }
  }
  const end = closed[goal] ? goal : nearest;
  const cells: number[] = [];
  for (let k = end; k !== -1; k = from[k]!) cells.push(k);
  return { cells: cells.reverse(), reached: end === goal };
}

/** Whether a straight walk from a to b stays on free cells (checked every half cell). */
export function clearLine(g: NavGrid, a: FloorPoint, b: FloorPoint): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(len / (g.cell / 2)));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const { c, r } = cellOf(g, { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t });
    if (!free(g, c, r)) return false;
  }
  return true;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * The way from `from` to `to` around what's in the way: corners only (straight stretches pulled
 * tight), `from` first. `reached` is false when it ends at the nearest place it could get to.
 */
export function findPath(g: NavGrid, from: FloorPoint, to: FloorPoint): { points: FloorPoint[]; reached: boolean } {
  const start = nearestFree(g, from);
  const goal = nearestFree(g, to);
  if (start === null || goal === null) return { points: [from], reached: false };
  const goalExact = standable(g, to);
  const { cells, reached } = search(g, start, goal);
  const endPoint = reached && goalExact ? to : middle(g, cells[cells.length - 1]!);
  const raw = [from, ...cells.slice(1, -1).map((i) => middle(g, i)), endPoint];
  // Pulled tight: from each corner, straight to the farthest point it can see.
  const out: FloorPoint[] = [from];
  let k = 0;
  while (k < raw.length - 1) {
    let far = k + 1;
    for (let j = raw.length - 1; j > k + 1; j--) {
      if (clearLine(g, raw[k]!, raw[j]!)) {
        far = j;
        break;
      }
    }
    out.push(raw[far]!);
    k = far;
  }
  return { points: out.map((p, i) => (i === 0 ? p : { x: round2(p.x), z: round2(p.z) })), reached: reached && goalExact };
}

/**
 * A walk through `stops` in order (and back round to the first when `loop`), each leg around what's
 * in the way. `lead` is how many legs of points come before the route proper (the way in from where
 * it stands), as `WalkPath.lead` wants. `missed`: stops it could only get near.
 */
export function planWalk(g: NavGrid, from: FloorPoint, stops: readonly FloorPoint[], loop: boolean, maxPoints: number): { points: FloorPoint[]; lead: number; missed: number } {
  let here = from;
  let missed = 0;
  const points: FloorPoint[] = [from];
  let lead = 0;
  const legTo = (to: FloorPoint) => {
    const leg = findPath(g, here, to);
    if (!leg.reached) missed++;
    points.push(...leg.points.slice(1));
    here = points[points.length - 1]!;
  };
  stops.forEach((s, i) => {
    legTo(s);
    if (i === 0) lead = points.length - 1;
  });
  if (loop && stops.length > 1) {
    // Back round to the route's first stop, so the lap closes on itself.
    legTo(points[lead]!);
  }
  // A walk too long to keep: cut where the points run out (a plain line from there).
  if (points.length > maxPoints) points.length = maxPoints;
  return { points, lead: Math.min(lead, points.length - 1), missed };
}
