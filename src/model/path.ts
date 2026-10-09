import type { Ease, FloorPoint } from '../types/interaction';

/** A walk along points: from the first, through the rest; `loop` goes back round to the second (the route's first stop). */
export interface WalkPath {
  points: FloorPoint[];
  start: number;
  speed: number;
  loop: boolean;
}

/** Where a walk is at `now` (ms): the point, the way it faces (+1 / -1 along x, 0 when standing), and whether it has ended. */
export function pathAt(path: WalkPath, now: number): { x: number; z: number; dx: number; dz: number; done: boolean } {
  const pts = path.points;
  const last = pts[pts.length - 1]!;
  if (pts.length < 2) return { x: last.x, z: last.z, dx: 0, dz: 0, done: true };
  let dist = Math.max(0, ((now - path.start) / 1000) * path.speed);
  const seg = (a: FloorPoint, b: FloorPoint) => Math.hypot(b.x - a.x, b.z - a.z);
  // The way in, from where it stood to the first stop.
  const lead = seg(pts[0]!, pts[1]!);
  if (dist < lead) return lerp(pts[0]!, pts[1]!, dist / Math.max(1e-6, lead));
  dist -= lead;
  const route = pts.slice(1);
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

/** How long a walk takes to its end, ms (Infinity going round). */
export function pathDuration(path: WalkPath): number {
  if (path.loop) return Infinity;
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
