import type { Vec2 } from '../types/character';
import type { RoomDimensions, SubspaceObject, WallId, WallObject } from '../types/subspace';

/**
 * A room's floor plan. A room is drawn from square cells of a fixed 12×12 grid laid over the world
 * (`room.cells`), or, in rooms made before the grid, it is one rectangle centred on the world's
 * origin (`width` × `depth`). The grid never moves: cell (c, r) always covers the same metres, so
 * adding or taking away cells never shifts anything that stays.
 *
 * The usual room (12 × 12 m) is exactly the four middle cells; a room without `cells` of that size
 * counts as those cells. Any other room without `cells` is a "legacy" one (made by hand before the
 * grid, like @subtale) and keeps its own rectangle.
 */

/** Side of one cell, metres. */
export const CELL = 6;
/** Cells along each side of the grid. */
export const GRID = 12;
/** Half the grid's side, metres: the grid spans ±HALF on x and z. */
export const HALF = (GRID * CELL) / 2;
/** One row of `cells` with every cell in it. */
export const FULL_ROW = (1 << GRID) - 1;

export interface Rect {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * One straight stretch of wall. `side` is which way it looks like (the room's north wall and every
 * piece facing the same way are 'north'); `index` counts the side's parts from the left as seen from
 * inside the room. `line` is the wall's plane (z for north/south, x for east/west); `from`..`to` its
 * span along the other axis (from < to, in world units).
 */
export interface WallPart {
  side: WallId;
  index: number;
  line: number;
  from: number;
  to: number;
}

export interface RoomShape {
  /** Made before the grid: one centred rectangle, no cells. */
  legacy: boolean;
  /** 12 rows (0 = north, the smallest z), bit c = column c (0 = west). Null for a legacy room. */
  cells: readonly number[] | null;
  /** The bounding rectangle of the floor. */
  box: Rect;
  /** The floor as rectangles (row runs of cells, or the one legacy rectangle). Never empty. */
  rects: readonly Rect[];
  /** Every wall part, grouped by side, each side ordered from the left as seen from inside. */
  parts: Readonly<Record<WallId, readonly WallPart[]>>;
}

/** The four middle cells: the usual 12 × 12 m room. */
export const DEFAULT_CELLS: readonly number[] = Array.from({ length: GRID }, (_, r) => (r === 5 || r === 6 ? (1 << 5) | (1 << 6) : 0));

export function cellX(c: number): number {
  return -HALF + c * CELL;
}
export function cellZ(r: number): number {
  return -HALF + r * CELL;
}

export function hasCell(cells: readonly number[], c: number, r: number): boolean {
  if (c < 0 || r < 0 || c >= GRID || r >= GRID) return false;
  return ((cells[r] ?? 0) >> c) & 1 ? true : false;
}

export function withCell(cells: readonly number[], c: number, r: number, on: boolean): number[] {
  const out = [...cells];
  while (out.length < GRID) out.push(0);
  out[r] = on ? out[r]! | (1 << c) : out[r]! & ~(1 << c);
  return out;
}

export function cellCount(cells: readonly number[]): number {
  let n = 0;
  for (let r = 0; r < GRID; r++) for (let c = 0; c < GRID; c++) if (hasCell(cells, c, r)) n++;
  return n;
}

/** The cells a room is drawn from: its own, the middle four for a usual room, null for a legacy one. */
export function roomCells(room: RoomDimensions): readonly number[] | null {
  if (room.cells) return room.cells;
  return room.width === 12 && room.depth === 12 ? DEFAULT_CELLS : null;
}

/** At least one cell, and every cell reachable from every other through shared sides. */
export function isConnected(cells: readonly number[]): boolean {
  const total = cellCount(cells);
  if (total === 0) return false;
  let start: [number, number] | null = null;
  for (let r = 0; r < GRID && !start; r++) for (let c = 0; c < GRID && !start; c++) if (hasCell(cells, c, r)) start = [c, r];
  const seen = new Set<number>();
  const stack = [start!];
  while (stack.length) {
    const [c, r] = stack.pop()!;
    const k = r * GRID + c;
    if (seen.has(k) || !hasCell(cells, c, r)) continue;
    seen.add(k);
    stack.push([c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]);
  }
  return seen.size === total;
}

/** Columns and rows the cells span (inclusive), or null for none. */
export function cellBounds(cells: readonly number[]): { c0: number; c1: number; r0: number; r1: number } | null {
  let c0 = GRID;
  let c1 = -1;
  let r0 = GRID;
  let r1 = -1;
  for (let r = 0; r < GRID; r++) {
    for (let c = 0; c < GRID; c++) {
      if (!hasCell(cells, c, r)) continue;
      c0 = Math.min(c0, c);
      c1 = Math.max(c1, c);
      r0 = Math.min(r0, r);
      r1 = Math.max(r1, r);
    }
  }
  return c1 < 0 ? null : { c0, c1, r0, r1 };
}

/**
 * The room's dimensions for a set of cells: width and depth of their bounding box (old code and
 * tools that only read those keep a sensible picture), the height as it was.
 */
export function roomFromCells(cells: readonly number[], height: number): RoomDimensions {
  const b = cellBounds(cells);
  const width = b ? (b.c1 - b.c0 + 1) * CELL : CELL;
  const depth = b ? (b.r1 - b.r0 + 1) * CELL : CELL;
  return { width, depth, height, cells: [...cells] };
}

/**
 * A room as the authority takes it from an editor: a floor plan of one piece, its width and depth
 * worked out from the cells (whatever was sent); a plan of several pieces or none is refused (null).
 * A room without cells (a legacy rectangle, put back by an undo) is taken as it is.
 */
export function checkedRoom(room: RoomDimensions): RoomDimensions | null {
  if (!room.cells) return { width: room.width, depth: room.depth, height: room.height };
  if (room.cells.length !== GRID || !isConnected(room.cells)) return null;
  return roomFromCells(room.cells, room.height);
}

/** The cells a legacy room's rectangle touches, rounded outwards so nothing of it is cut off. */
export function cellsFromLegacy(room: RoomDimensions): number[] {
  const c0 = Math.max(0, Math.floor((-room.width / 2 + HALF) / CELL + 1e-6));
  const c1 = Math.min(GRID - 1, Math.ceil((room.width / 2 + HALF) / CELL - 1e-6) - 1);
  const r0 = Math.max(0, Math.floor((-room.depth / 2 + HALF) / CELL + 1e-6));
  const r1 = Math.min(GRID - 1, Math.ceil((room.depth / 2 + HALF) / CELL - 1e-6) - 1);
  let row = 0;
  for (let c = c0; c <= c1; c++) row |= 1 << c;
  return Array.from({ length: GRID }, (_, r) => (r >= r0 && r <= r1 ? row : 0));
}

const SIDE_ORDER: Record<WallId, (p: WallPart) => number> = {
  // Seen from inside, the right hand points to +x on the north wall, -x on the south one,
  // +z on the east one and -z on the west one (see `wallFrame`).
  north: (p) => p.from,
  south: (p) => -p.to,
  east: (p) => p.from,
  west: (p) => -p.to,
};

function sortParts(list: WallPart[], side: WallId): WallPart[] {
  const key = SIDE_ORDER[side];
  list.sort((a, b) => key(a) - key(b) || a.line - b.line);
  list.forEach((p, i) => (p.index = i));
  return list;
}

/** Runs of `true` in 0..GRID-1 as [start, endExclusive] pairs. */
function runs(test: (i: number) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= GRID; i++) {
    const on = i < GRID && test(i);
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      out.push([start, i]);
      start = -1;
    }
  }
  return out;
}

function shapeFromCells(cells: readonly number[]): RoomShape {
  const rects: Rect[] = [];
  for (let r = 0; r < GRID; r++) {
    for (const [a, b] of runs((c) => hasCell(cells, c, r))) rects.push({ minX: cellX(a), maxX: cellX(b), minZ: cellZ(r), maxZ: cellZ(r + 1) });
  }
  const parts: Record<WallId, WallPart[]> = { north: [], south: [], east: [], west: [] };
  for (let r = 0; r < GRID; r++) {
    for (const [a, b] of runs((c) => hasCell(cells, c, r) && !hasCell(cells, c, r - 1))) parts.north.push({ side: 'north', index: 0, line: cellZ(r), from: cellX(a), to: cellX(b) });
    for (const [a, b] of runs((c) => hasCell(cells, c, r) && !hasCell(cells, c, r + 1))) parts.south.push({ side: 'south', index: 0, line: cellZ(r + 1), from: cellX(a), to: cellX(b) });
  }
  for (let c = 0; c < GRID; c++) {
    for (const [a, b] of runs((r) => hasCell(cells, c, r) && !hasCell(cells, c - 1, r))) parts.west.push({ side: 'west', index: 0, line: cellX(c), from: cellZ(a), to: cellZ(b) });
    for (const [a, b] of runs((r) => hasCell(cells, c, r) && !hasCell(cells, c + 1, r))) parts.east.push({ side: 'east', index: 0, line: cellX(c + 1), from: cellZ(a), to: cellZ(b) });
  }
  for (const side of Object.keys(parts) as WallId[]) sortParts(parts[side], side);
  const b = cellBounds(cells);
  const box = b
    ? { minX: cellX(b.c0), maxX: cellX(b.c1 + 1), minZ: cellZ(b.r0), maxZ: cellZ(b.r1 + 1) }
    : { minX: -CELL / 2, maxX: CELL / 2, minZ: -CELL / 2, maxZ: CELL / 2 };
  if (!rects.length) rects.push(box);
  return { legacy: false, cells, box, rects, parts };
}

function shapeFromRect(room: RoomDimensions): RoomShape {
  const hw = room.width / 2;
  const hd = room.depth / 2;
  const box = { minX: -hw, maxX: hw, minZ: -hd, maxZ: hd };
  return {
    legacy: true,
    cells: null,
    box,
    rects: [box],
    parts: {
      north: [{ side: 'north', index: 0, line: -hd, from: -hw, to: hw }],
      south: [{ side: 'south', index: 0, line: hd, from: -hw, to: hw }],
      east: [{ side: 'east', index: 0, line: hw, from: -hd, to: hd }],
      west: [{ side: 'west', index: 0, line: -hw, from: -hd, to: hd }],
    },
  };
}

const cache = new Map<string, RoomShape>();

/** The room's floor plan (cached: rooms change rarely, and this is asked every frame). */
export function shapeOf(room: RoomDimensions): RoomShape {
  const cells = roomCells(room);
  const key = cells ? `c${cells.join(',')}` : `r${room.width},${room.depth}`;
  let s = cache.get(key);
  if (!s) {
    s = cells ? shapeFromCells(cells) : shapeFromRect(room);
    if (cache.size > 64) cache.clear();
    cache.set(key, s);
  }
  return s;
}

/** A legacy room: made by hand before the grid, its own rectangle (only «Перевести на клетки» changes it). */
export function isLegacyRoom(room: RoomDimensions): boolean {
  return roomCells(room) === null;
}

function inRect(r: Rect, x: number, z: number, margin: number): boolean {
  return x >= r.minX + margin - 1e-9 && x <= r.maxX - margin + 1e-9 && z >= r.minZ + margin - 1e-9 && z <= r.maxZ - margin + 1e-9;
}

/** Is (x, z) on the room's floor (its edges count)? */
export function inShape(room: RoomDimensions, x: number, z: number): boolean {
  return shapeOf(room).rects.some((r) => inRect(r, x, z, 0));
}

function rectDistance(r: Rect, x: number, z: number): number {
  const dx = Math.max(r.minX - x, 0, x - r.maxX);
  const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
  return Math.hypot(dx, dz);
}

/** Metres from (x, z) to the room's floor: 0 on it, to the nearest edge or corner outside. */
export function distanceToShape(room: RoomDimensions, x: number, z: number): number {
  let best = Infinity;
  for (const r of shapeOf(room).rects) best = Math.min(best, rectDistance(r, x, z));
  return best;
}

/**
 * The nearest point of the floor at least `margin` metres in from its walls (a point already there
 * stays). Rows of cells are separate rectangles, so near a seam between two rows the margin is
 * measured as if the seam were a wall too — on the safe side, never in the void. A rectangle
 * narrower than twice the margin gives its middle.
 */
export function nearestInside(room: RoomDimensions, x: number, z: number, margin = 0): { x: number; z: number } {
  const shape = shapeOf(room);
  if (margin <= 0 ? shape.rects.some((r) => inRect(r, x, z, 0)) : insideWithMargin(shape, x, z, margin)) return { x, z };
  let best = { x, z };
  let bestD = Infinity;
  for (const r of shape.rects) {
    const m = Math.min(margin, (r.maxX - r.minX) / 2, (r.maxZ - r.minZ) / 2);
    const px = Math.min(r.maxX - m, Math.max(r.minX + m, x));
    const pz = Math.min(r.maxZ - m, Math.max(r.minZ + m, z));
    const d = Math.hypot(px - x, pz - z);
    if (d < bestD - 1e-9) {
      bestD = d;
      best = { x: px, z: pz };
    }
  }
  return best;
}

/** Is (x, z) on the floor and at least `margin` from every wall of the room (not from row seams)? */
export function insideWithMargin(shape: RoomShape, x: number, z: number, margin: number): boolean {
  if (!shape.rects.some((r) => inRect(r, x, z, 0))) return false;
  for (const side of ['north', 'south', 'east', 'west'] as const) {
    for (const p of shape.parts[side]) if (partDistance(p, x, z) < margin - 1e-9) return false;
  }
  return true;
}

/** Distance on the floor from (x, z) to a wall part's segment. */
export function partDistance(p: WallPart, x: number, z: number): number {
  const along = p.side === 'north' || p.side === 'south' ? x : z;
  const across = p.side === 'north' || p.side === 'south' ? z : x;
  const t = Math.min(p.to, Math.max(p.from, along));
  return Math.hypot(along - t, across - p.line);
}

function findPart(shape: RoomShape, side: WallId, line: number, end: 'from' | 'to', at: number): boolean {
  return shape.parts[side].some((q) => Math.abs(q.line - line) < 1e-6 && Math.abs(q[end] - at) < 1e-6);
}

/**
 * At each end of a part (left and right as seen from inside): the side of the wall that meets it
 * in an inside corner, like the four corners of a usual room — or null where the wall turns away
 * from the room (the outer corner of a jut), where nothing meets it on the room's side.
 */
export function partCorners(shape: RoomShape, p: WallPart): { left: WallId | null; right: WallId | null } {
  const { line, from, to } = p;
  switch (p.side) {
    case 'north':
      return { left: findPart(shape, 'west', from, 'from', line) ? 'west' : null, right: findPart(shape, 'east', to, 'from', line) ? 'east' : null };
    case 'south':
      return { left: findPart(shape, 'east', to, 'to', line) ? 'east' : null, right: findPart(shape, 'west', from, 'to', line) ? 'west' : null };
    case 'east':
      return { left: findPart(shape, 'north', from, 'to', line) ? 'north' : null, right: findPart(shape, 'south', to, 'to', line) ? 'south' : null };
    case 'west':
      return { left: findPart(shape, 'south', to, 'from', line) ? 'south' : null, right: findPart(shape, 'north', from, 'from', line) ? 'north' : null };
  }
}

/** The side's part at `index`, or its first one when there is no such part (any more). */
export function wallPart(room: RoomDimensions, side: WallId, index = 0): WallPart {
  const list = shapeOf(room).parts[side];
  return list[index] ?? list[0] ?? shapeFromRect(room).parts[side][0]!;
}

/** The part of `side` nearest to the world point (x, z). */
export function nearestPart(room: RoomDimensions, side: WallId, x: number, z: number): WallPart {
  const list = shapeOf(room).parts[side];
  let best = list[0] ?? wallPart(room, side);
  let bestD = Infinity;
  for (const p of list) {
    const d = partDistance(p, x, z);
    if (d < bestD - 1e-9) {
      bestD = d;
      best = p;
    }
  }
  return best;
}

/** How many parts a side has (1 in a rectangular room). */
export function partCount(room: RoomDimensions, side: WallId): number {
  return Math.max(1, shapeOf(room).parts[side].length);
}

/** A random point on the floor, at least `margin` from the walls, weighted by area. */
export function randomInside(room: RoomDimensions, margin: number, random: () => number = Math.random): { x: number; z: number } {
  const rects = shapeOf(room).rects;
  const area = rects.map((r) => (r.maxX - r.minX) * (r.maxZ - r.minZ));
  let pick = random() * area.reduce((a, b) => a + b, 0);
  let r = rects[0]!;
  for (let i = 0; i < rects.length; i++) {
    pick -= area[i]!;
    if (pick <= 0) {
      r = rects[i]!;
      break;
    }
  }
  const x = r.minX + random() * (r.maxX - r.minX);
  const z = r.minZ + random() * (r.maxZ - r.minZ);
  return nearestInside(room, x, z, margin);
}

// ---------------------------------------------------------------------------------------------
// Fitting a room's things to a new floor plan.

/** How far objects moved into the room keep from its walls, metres. */
export const ADAPT_MARGIN = 0.4;

export interface Adapted {
  /** Objects whose place changed (whole, as they are now). */
  objects: SubspaceObject[];
  /** The new spawn, or null when it stays. */
  spawn: Vec2 | null;
}

const tidy = (v: number) => Number(v.toFixed(4));

/** World (x, z) of a poster's centre on its wall part, and its height. */
function wallWorld(o: WallObject, room: RoomDimensions): { x: number; y: number; z: number } {
  const side = o.wallId as WallId;
  const p = wallPart(room, side, o.part ?? 0);
  const mid = (p.from + p.to) / 2;
  // `right` per side, as in `wallFrame`: north +x, south -x, east +z, west -z.
  const sign = side === 'north' || side === 'east' ? 1 : -1;
  const along = mid + sign * o.local.x;
  return side === 'north' || side === 'south' ? { x: along, y: o.local.y, z: p.line } : { x: p.line, y: o.local.y, z: along };
}

/** A poster put on the nearest part of its own side in `room`, keeping its world place as best it can. */
export function fitWallObject(o: WallObject, before: RoomDimensions, after: RoomDimensions): WallObject {
  if (o.wallId === 'floor' || o.wallId === 'ceiling') {
    // Floor and ceiling share the world's x and z (see `surfaceFrame`): x = x, y = -z on the floor, +z on the ceiling.
    const z = o.wallId === 'floor' ? -o.local.y : o.local.y;
    if (inShape(after, o.local.x, z) || !inShape(before, o.local.x, z)) return o;
    const p = nearestInside(after, o.local.x, z, ADAPT_MARGIN);
    return { ...o, local: { x: tidy(p.x), y: tidy(o.wallId === 'floor' ? -p.z : p.z) } };
  }
  const side = o.wallId;
  const w = wallWorld(o, before);
  const part = nearestPart(after, side, w.x, w.z);
  const was = wallPart(before, side, o.part ?? 0);
  if (was.line === part.line && was.from === part.from && was.to === part.to && o.local.y <= after.height) {
    // The same stretch of wall: only its number may have changed.
    if ((o.part ?? 0) === part.index) return o;
    const next: WallObject = { ...o };
    if (part.index) next.part = part.index;
    else delete next.part;
    return next;
  }
  const along = side === 'north' || side === 'south' ? w.x : w.z;
  const half = (part.to - part.from) / 2;
  const mid = (part.from + part.to) / 2;
  const sign = side === 'north' || side === 'east' ? 1 : -1;
  const x = Math.min(half, Math.max(-half, sign * (along - mid)));
  const y = Math.min(after.height, Math.max(0, o.local.y));
  const next: WallObject = { ...o, local: { x: tidy(x), y: tidy(y) } };
  if (part.index) next.part = part.index;
  else delete next.part;
  return next;
}

function samePlace(a: SubspaceObject, b: SubspaceObject): boolean {
  if (a.kind === 'wall' && b.kind === 'wall') return a.local.x === b.local.x && a.local.y === b.local.y && (a.part ?? 0) === (b.part ?? 0);
  if (a.kind !== 'wall' && b.kind !== 'wall') return a.position.x === b.position.x && a.position.z === b.position.z;
  return true;
}

/**
 * What changing the room from `before` to `after` does to its things: what stood on cells that are
 * gone moves to the nearest floor that stays, posters follow their side to its nearest part (and
 * slide down under a lower ceiling), the spawn comes in too. Things that were outside the room
 * already (let out by the staff, or never in) stay where they are.
 */
export function adaptToRoom(objects: readonly SubspaceObject[], spawn: Vec2, before: RoomDimensions, after: RoomDimensions): Adapted {
  const out: SubspaceObject[] = [];
  for (const o of objects) {
    let next: SubspaceObject = o;
    if (o.kind === 'wall') {
      if (!o.unbounded) next = fitWallObject(o, before, after);
    } else if (!o.unbounded && inShape(before, o.position.x, o.position.z) && !inShape(after, o.position.x, o.position.z)) {
      const p = nearestInside(after, o.position.x, o.position.z, ADAPT_MARGIN);
      next = { ...o, position: { ...o.position, x: tidy(p.x), z: tidy(p.z) } };
    }
    if (!samePlace(o, next)) out.push(next);
  }
  let nextSpawn: Vec2 | null = null;
  if (!inShape(after, spawn.x, spawn.y)) {
    const p = nearestInside(after, spawn.x, spawn.y, ADAPT_MARGIN);
    nextSpawn = { x: tidy(p.x), y: tidy(p.z) };
  }
  return { objects: out, spawn: nextSpawn };
}
