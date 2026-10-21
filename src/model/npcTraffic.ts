import type { FloorPoint } from '../types/interaction';
import { clearLine, findPath, standable, type NavGrid } from './navgrid';
import { pathAt, type WalkPath } from './path';

/**
 * An NPC on a walk among Матии: it stops for whoever stands in its way, goes on when they step
 * aside, and after a while walks around them. Pure: the authority asks, and writes what comes back.
 */

/** How far ahead an NPC looks for someone in its way, metres. */
const LOOK_AHEAD = 0.9;
/** How far to either side of its line someone still stands in its way. */
const LOOK_SIDE = 0.45;
/** How long it waits before walking around them, ms. */
export const NPC_PATIENCE = 3000;
/** How big a Матия in the way is, when walking around it. */
export const BLOCKER_RADIUS = 0.3;

/** Whether one of `others` stands right ahead of where the walk is now. */
export function blockedAhead(path: WalkPath, now: number, others: readonly FloorPoint[]): boolean {
  const p = pathAt(path, now);
  const len = Math.hypot(p.dx, p.dz);
  if (len < 1e-6) return false;
  const fx = p.dx / len;
  const fz = p.dz / len;
  return others.some((o) => {
    const vx = o.x - p.x;
    const vz = o.z - p.z;
    const along = vx * fx + vz * fz;
    const side = Math.abs(vx * fz - vz * fx);
    return along > 0.05 && along < LOOK_AHEAD && side < LOOK_SIDE;
  });
}

/** The walk held still where it is now. */
export function paused(path: WalkPath, now: number): WalkPath {
  return { ...path, pausedAt: now };
}

/** The walk going on from where it stopped: its clock moves on by the wait. */
export function resumed(path: WalkPath, now: number): WalkPath {
  const out: WalkPath = { ...path, start: path.start + (now - (path.pausedAt ?? now)) };
  delete out.pausedAt;
  return out;
}

/** Which point of the walk it is heading for now (an index into `points`). */
function nextPoint(path: WalkPath, now: number): number {
  const pts = path.points;
  const lead = Math.min(pts.length - 1, Math.max(0, path.lead ?? 1));
  const at = path.pausedAt !== undefined ? Math.min(now, path.pausedAt) : now;
  let dist = Math.max(0, ((at - path.start) / 1000) * path.speed);
  const seg = (i: number) => Math.hypot(pts[i + 1]!.x - pts[i]!.x, pts[i + 1]!.z - pts[i]!.z);
  for (let i = 0; i < lead; i++) {
    if (dist < seg(i)) return i + 1;
    dist -= seg(i);
  }
  const lap: number[] = [];
  for (let i = lead; i + 1 < pts.length; i++) lap.push(i);
  if (!lap.length) return pts.length - 1;
  const total = lap.reduce((n, i) => n + seg(i), 0);
  if (!path.loop && dist >= total) return pts.length - 1;
  if (path.loop && total > 1e-6) dist %= total;
  for (const i of lap) {
    if (dist < seg(i)) return i + 1;
    dist -= seg(i);
  }
  return pts.length - 1;
}

/** Whether what is left of the walk (from where it is now) still runs over free floor. */
export function stillClear(g: NavGrid, path: WalkPath, now: number): boolean {
  const p = pathAt(path, now);
  const k = nextPoint(path, now);
  const rest: FloorPoint[] = [{ x: p.x, z: p.z }, ...path.points.slice(k)];
  if (path.loop) rest.push(...path.points.slice(Math.min(path.points.length - 1, Math.max(0, path.lead ?? 1)), k));
  return rest.every((q, i) => i === 0 || clearLine(g, rest[i - 1]!, q));
}

/**
 * The walk from where it is now, around what blocks `g` (a Матия in the way, a table moved onto it):
 * to the point it was heading for (or the next free one, when someone stands on it), then on as before. A round walk keeps its whole lap, starting
 * from that point. Null when that point can't be reached from here.
 */
export function rerouted(g: NavGrid, path: WalkPath, now: number, maxPoints: number): WalkPath | null {
  const p = pathAt(path, now);
  const here = { x: Math.round(p.x * 100) / 100, z: Math.round(p.z * 100) / 100 };
  const pts = path.points;
  const lead = Math.min(pts.length - 1, Math.max(0, path.lead ?? 1));
  // The point it was heading for may be just where someone stands: then the next one after it.
  let k = nextPoint(path, now);
  for (let tries = 0; tries < pts.length && !standable(g, pts[k]!); tries++) {
    if (k < pts.length - 1) k++;
    else if (path.loop && pts.length - 1 > lead) k = lead + 1;
    else break;
  }
  const leg = findPath(g, here, pts[k]!);
  if (!leg.reached) return null;
  let points: FloorPoint[];
  let newLead: number;
  if (k <= lead || !path.loop) {
    // Still on the way in, or a walk with an end: the rest of it as it was.
    points = [...leg.points, ...pts.slice(k + 1)];
    newLead = leg.points.length - 1 + Math.max(0, lead - k);
  } else {
    // A lap: from the point it was heading for, round to it again.
    const lap = pts.slice(lead);
    const closed = lap.length > 1 && lap[0]!.x === lap[lap.length - 1]!.x && lap[0]!.z === lap[lap.length - 1]!.z;
    const ring = closed ? lap.slice(0, -1) : lap;
    const at = k - lead;
    const turned = [...ring.slice(at), ...ring.slice(0, at), ring[at]!];
    points = [...leg.points, ...turned.slice(1)];
    newLead = leg.points.length - 1;
  }
  if (points.length > maxPoints) points.length = maxPoints;
  const out: WalkPath = { ...path, points, start: now, lead: Math.min(newLead, points.length - 1) };
  delete out.pausedAt;
  return out;
}
