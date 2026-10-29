/**
 * The outline of a figure from a mask of it: what the «Перерисовка» pen goes round, one line for
 * the whole Матия (her parts merged), not a loop per part.
 */

export type Pt = [number, number];

/** Moore-neighbour directions, clockwise from east (y grows down). */
const DIRS: readonly Pt[] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
];

/**
 * The outer edge of every blob of `mask` (w × h, non-zero = inside) at least `minArea` cells big,
 * biggest first, each a closed loop of cell centres going clockwise. Holes are not traced.
 */
export function traceOutlines(mask: Uint8Array, w: number, h: number, minArea = 12): Pt[][] {
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] !== 0;
  const seen = new Uint8Array(w * h);
  const blobs: { area: number; start: Pt }[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!at(x, y) || seen[y * w + x]) continue;
      // Flood the blob to know its size; its first cell (top row, leftmost) starts the trace.
      let area = 0;
      const stack: number[] = [y * w + x];
      seen[y * w + x] = 1;
      while (stack.length) {
        const i = stack.pop()!;
        area++;
        const cx = i % w;
        const cy = (i - cx) / w;
        for (const [dx, dy] of DIRS) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (at(nx, ny) && !seen[ny * w + nx]) {
            seen[ny * w + nx] = 1;
            stack.push(ny * w + nx);
          }
        }
      }
      if (area >= minArea) blobs.push({ area, start: [x, y] });
    }
  blobs.sort((a, b) => b.area - a.area);
  return blobs.map((b) => traceFrom(at, b.start));
}

/** Walks round a blob's edge from its top-left cell, keeping the outside on the left hand. */
function traceFrom(at: (x: number, y: number) => boolean, start: Pt): Pt[] {
  const loop: Pt[] = [start];
  // Came in from the west (the cell to the left of the top-left cell is outside).
  let back = 4;
  let [x, y] = start;
  for (let step = 0; step < 200_000; step++) {
    let found = -1;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      if (at(x + DIRS[d]![0], y + DIRS[d]![1])) {
        found = d;
        break;
      }
    }
    if (found < 0) break; // a single cell
    x += DIRS[found]![0];
    y += DIRS[found]![1];
    if (x === start[0] && y === start[1]) break;
    loop.push([x, y]);
    // The next search starts a quarter turn back from the way we came, round clockwise.
    back = (found + 5) % 8;
  }
  return loop;
}

/**
 * A traced loop as a pen would draw it: every `step`-th cell, softened by neighbours, started at
 * its top point and running a little past it at the end (the pen overshoots where it began).
 */
export function penLoop(loop: readonly Pt[], step = 3, overshoot = 0.06): Pt[] {
  if (loop.length < 4) return loop.map((p) => [p[0], p[1]] as Pt);
  const n = loop.length;
  const soft: Pt[] = [];
  for (let i = 0; i < n; i += step) {
    let sx = 0;
    let sy = 0;
    for (let k = -2; k <= 2; k++) {
      const p = loop[(i + k + n) % n]!;
      sx += p[0];
      sy += p[1];
    }
    soft.push([sx / 5, sy / 5]);
  }
  let top = 0;
  for (let i = 1; i < soft.length; i++) if (soft[i]![1] < soft[top]![1]) top = i;
  const m = soft.length;
  const extra = Math.max(1, Math.round(m * overshoot));
  return Array.from({ length: m + extra + 1 }, (_, i) => soft[(top + i) % m]!);
}
