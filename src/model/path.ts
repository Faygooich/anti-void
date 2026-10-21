import type { Ease, FloorPoint } from '../types/interaction';

/**
 * A walk along points: from the first, through the rest; `loop` goes back round to the route's
 * first stop. The first `lead` legs (1 when missing) are the way in from where it stood: a loop
 * never walks them again. While `pausedAt` is set the walk holds still where it was then (an NPC
 * waiting for a Матия to step out of its way); going on, `start` moves on by the wait.
 */
export interface WalkPath {
  points: FloorPoint[];
  start: number;
  speed: number;
  loop: boolean;
  lead?: number;
  pausedAt?: number;
}

/** Where a walk is at `now` (ms): the point, the way it faces (+1 / -1 along x, 0 when standing), and whether it has ended. */
export function pathAt(path: WalkPath, now: number): { x: number; z: number; dx: number; dz: number; done: boolean } {
  const pts = path.points;
  const last = pts[pts.length - 1]!;
  if (pts.length < 2) return { x: last.x, z: last.z, dx: 0, dz: 0, done: true };
  const at = path.pausedAt !== undefined ? Math.min(now, path.pausedAt) : now;
  let dist = Math.max(0, ((at - path.start) / 1000) * path.speed);
  const seg = (a: FloorPoint, b: FloorPoint) => Math.hypot(b.x - a.x, b.z - a.z);
  // The way in, from where it stood to the first stop.
  const leadCount = Math.min(pts.length - 1, Math.max(0, path.lead ?? 1));
  for (let i = 0; i < leadCount; i++) {
    const l = seg(pts[i]!, pts[i + 1]!);
    if (dist < l) return lerp(pts[i]!, pts[i + 1]!, dist / Math.max(1e-6, l));
    dist -= l;
  }
  const route = pts.slice(leadCount);
  const legs: [FloorPoint, FloorPoint][] = [];
  for (let i = 0; i + 1 < route.length; i++) legs.push([route[i]!, route[i + 1]!]);
  if (path.loop && route.length > 1) legs.push([route[route.length - 1]!, route[0]!]);
  const lap = legs.reduce((n, [a, b]) => n + seg(a, b), 0);
  if (!legs.length || lap <= 1e-6) return { x: route[route.length - 1]!.x, z: route[route.length - 1]!.z, dx: 0, dz: 0, done: !path.loop };
  if (!path.loop && dist >= lap) return { x: last.x, z: last.z, dx: 0, dz: 0, done: true };
  if (path.loop) dist %= lap;
  for (const [a, b] of legs) {
    const l = seg(a, b);
    if (dist <= l) return lerp(a, b, dist / Math.max(1e-6, l));
    dist -= l;
  }
  return { x: last.x, z: last.z, dx: 0, dz: 0, done: true };
}

function lerp(a: FloorPoint, b: FloorPoint, t: number) {
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, dx: b.x - a.x, dz: b.z - a.z, done: false };
}

/**
 * The clock walks are reckoned by where no clock is handed over: the authority's, as this screen
 * knows it (the game sets it), or the machine's.
 */
export const walkClock = { now: (): number => Date.now() };

/** How long a walk takes to its end, ms (Infinity going round). */
export function pathDuration(path: WalkPath): number {
  if (path.loop || path.pausedAt !== undefined) return Infinity;
  let len = 0;
  for (let i = 0; i + 1 < path.points.length; i++) len += Math.hypot(path.points[i + 1]!.x - path.points[i]!.x, path.points[i + 1]!.z - path.points[i]!.z);
  return (len / path.speed) * 1000;
}

/** 0..1 → 0..1 along the ease. */
export function easeAt(ease: Ease, t: number): number {
  const u = Math.min(1, Math.max(0, t));
  switch (ease) {
    case 'linear':
      return u;
    case 'smooth':
      return u * u * (3 - 2 * u);
    case 'in':
      return u * u;
    case 'out':
      return 1 - (1 - u) * (1 - u);
    case 'bounce': {
      // Overshoots a little and settles: a small back-out.
      const c = 1.4;
      return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
    }
  }
}
