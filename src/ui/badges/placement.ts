/**
 * Where badges hang on a plate: never on top of each other. Positions are the pin's centre in % of
 * the plate; distances are worked out in pixels of the plate's current size.
 */
export interface Spot {
  x: number;
  y: number;
  /** The pin's radius, px (badges differ in size); the plate's usual pin when left out. */
  r?: number;
}

export interface PlateSize {
  w: number;
  h: number;
  /** The usual pin's diameter, px (a spot without its own `r`). */
  pin: number;
}

/** The clear space kept between two pins, px. */
export const PIN_GAP = 6;

/** A number from a string, the same for every viewer (so a plate looks the same to all). */
export function hash(s: string): number {
  let h = 2166136261;
  for (const ch of s) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

function rng(seed: string): () => number {
  let a = Math.floor(hash(seed) * 4294967296);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A tilt for an unplaced badge, by its id: up to ±14°. */
export const autoRot = (id: string): number => Math.round((hash(id + 'r') - 0.5) * 28);

const radius = (s: Spot, size: PlateSize) => s.r ?? size.pin / 2;
const margins = (size: PlateSize, r: number) => ({ mx: ((r + 4) / size.w) * 100, my: ((r + 4) / size.h) * 100 });
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Two pins keep clear by their own sizes: a small one may come up close to a small one even when a big one hangs elsewhere. */
export function overlaps(at: Spot, others: readonly Spot[], size: PlateSize): boolean {
  const ra = radius(at, size);
  return others.some((q) => Math.hypot(((at.x - q.x) / 100) * size.w, ((at.y - q.y) / 100) * size.h) < ra + radius(q, size) + PIN_GAP);
}

/** A free spot for a badge, picked by its id, else the first free cell of a scan; null when the plate is full. */
export function findSpot(seed: string, others: readonly Spot[], size: PlateSize, r = size.pin / 2): Spot | null {
  const { mx, my } = margins(size, r);
  if (mx >= 50 || my >= 50) return null;
  const rand = rng(seed);
  for (let i = 0; i < 300; i++) {
    const at = { x: mx + rand() * (100 - 2 * mx), y: my + rand() * (100 - 2 * my), r };
    if (!overlaps(at, others, size)) return at;
  }
  for (let y = my; y <= 100 - my; y += 3) for (let x = mx; x <= 100 - mx; x += 3) if (!overlaps({ x, y, r }, others, size)) return { x, y, r };
  return null;
}

/**
 * Dragging: the pin goes where it is asked unless it would land on a neighbour; then it is pushed
 * out along the line between their centres. Null when it still overlaps (it stays where it was).
 */
export function pushOut(want: Spot, others: readonly Spot[], size: PlateSize): Spot | null {
  const r = radius(want, size);
  const { mx, my } = margins(size, r);
  let x = clamp(want.x, mx, 100 - mx);
  let y = clamp(want.y, my, 100 - my);
  for (let k = 0; k < 6 && overlaps({ x, y, r }, others, size); k++) {
    for (const q of others) {
      const dx = ((x - q.x) / 100) * size.w;
      const dy = ((y - q.y) / 100) * size.h;
      const d = Math.hypot(dx, dy) || 0.01;
      const need = r + radius(q, size) + PIN_GAP;
      if (d < need) {
        const f = (need + 0.5) / d;
        x = clamp(q.x + ((dx * f) / size.w) * 100, mx, 100 - mx);
        y = clamp(q.y + ((dy * f) / size.h) * 100, my, 100 - my);
      }
    }
  }
  return overlaps({ x, y, r }, others, size) ? null : { x, y, r };
}
