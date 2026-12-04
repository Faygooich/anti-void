/** A point of a stroke in canvas pixels, with the pen's pressure (1 for a mouse or a finger). */
export interface StrokePoint {
  x: number;
  y: number;
  p: number;
}

export type Smoothing = 'off' | 'light' | 'strong';
export const SMOOTHINGS: readonly Smoothing[] = ['off', 'light', 'strong'];

/** How far behind the pointer a light line trails: each point moves this share of the way. */
const LIGHT_FOLLOW = 0.5;

/**
 * Takes the pointer's points and gives back where the line should go. Off: exactly there.
 * Light: a little behind, which evens out a shaky hand. Strong: on a rope — the line only moves
 * once the pointer is `rope` pixels away, and then only as far as the rope pulls it.
 */
export class Stabilizer {
  private at: StrokePoint | null = null;

  constructor(
    private readonly mode: Smoothing,
    private readonly rope: number,
  ) {}

  start(pt: StrokePoint): StrokePoint {
    this.at = { ...pt };
    return { ...pt };
  }

  /** The line's next point, or null when it doesn't move yet. */
  add(pt: StrokePoint): StrokePoint | null {
    const at = this.at;
    if (!at) return this.start(pt);
    if (this.mode === 'off') {
      this.at = { ...pt };
      return { ...pt };
    }
    if (this.mode === 'light') {
      at.x += (pt.x - at.x) * LIGHT_FOLLOW;
      at.y += (pt.y - at.y) * LIGHT_FOLLOW;
      at.p += (pt.p - at.p) * LIGHT_FOLLOW;
      return { ...at };
    }
    const d = Math.hypot(pt.x - at.x, pt.y - at.y);
    if (d <= this.rope) return null;
    const k = (d - this.rope) / d;
    at.x += (pt.x - at.x) * k;
    at.y += (pt.y - at.y) * k;
    at.p = pt.p;
    return { ...at };
  }

  /** Where the line ends when the pointer lifts: a light line catches up, a roped one stays. */
  finish(pt: StrokePoint): StrokePoint | null {
    if (this.mode !== 'light' || !this.at) return null;
    // Only where it ends: the lift says nothing about how hard the pen pressed.
    this.at = { x: pt.x, y: pt.y, p: this.at.p };
    return { ...this.at };
  }
}

const mid = (a: StrokePoint, b: StrokePoint): StrokePoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, p: (a.p + b.p) / 2 });

/** Samples along a piece this far apart (canvas px), so a pressure change fades in smoothly. */
const STEP = 0.75;

/**
 * Turns the line's points into closely spaced samples to draw between. With `curves`, the line
 * bends through the midpoints of its points (no corners on quick moves); without, it goes
 * straight from point to point. Each call returns only the new samples.
 */
export class StrokePath {
  private pts: StrokePoint[] = [];
  private last: StrokePoint | null = null;

  constructor(private readonly curves: boolean) {}

  add(pt: StrokePoint): StrokePoint[] {
    const pts = this.pts;
    const prev = pts[pts.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.2) {
      prev.p = Math.max(prev.p, pt.p);
      return [];
    }
    pts.push(pt);
    const n = pts.length;
    if (n === 1) return this.emit([pt]);
    if (!this.curves) return this.line(pts[n - 2]!, pt);
    if (n === 2) return this.line(pts[0]!, mid(pts[0]!, pt));
    return this.quad(mid(pts[n - 3]!, pts[n - 2]!), pts[n - 2]!, mid(pts[n - 2]!, pt));
  }

  /** The rest of the line up to its last point. */
  end(): StrokePoint[] {
    const n = this.pts.length;
    if (!this.curves || n < 2) return [];
    return this.line(mid(this.pts[n - 2]!, this.pts[n - 1]!), this.pts[n - 1]!);
  }

  private emit(samples: StrokePoint[]): StrokePoint[] {
    if (samples.length) this.last = samples[samples.length - 1]!;
    return samples;
  }

  private line(a: StrokePoint, b: StrokePoint): StrokePoint[] {
    const steps = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / STEP));
    const out: StrokePoint[] = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, p: a.p + (b.p - a.p) * t });
    }
    return this.emit(out);
  }

  private quad(a: StrokePoint, c: StrokePoint, b: StrokePoint): StrokePoint[] {
    const len = Math.hypot(c.x - a.x, c.y - a.y) + Math.hypot(b.x - c.x, b.y - c.y);
    const steps = Math.max(1, Math.ceil(len / STEP));
    const out: StrokePoint[] = [];
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const u = 1 - t;
      out.push({
        x: u * u * a.x + 2 * u * t * c.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * c.y + t * t * b.y,
        p: a.p + (b.p - a.p) * t,
      });
    }
    return this.emit(out);
  }

  /** The last sample handed out (to draw the next piece from). */
  get tail(): StrokePoint | null {
    return this.last;
  }
}

/** True when no pixel of an RGBA buffer shows anything. */
export function isBlank(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) return false;
  return true;
}
