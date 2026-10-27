import type { Zone } from '../types/interaction';
import type { ColliderShape } from '../types/subspace';

const round3 = (v: number) => Math.round(v * 1000) / 1000;
const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** How tall a zone is: its own height, or — for an endless one — as far as the room goes up from where it starts. */
export function zoneHeight(z: Zone, roomHeight: number): number {
  return z.height ?? Math.max(1, roomHeight - (z.offset?.y ?? 0));
}

/**
 * A zone as the shape the 3D handles work on: a circle is a cylinder, a rectangle a box, standing
 * where the zone's offset puts its middle (the handles' frame is the object's floor spot, unturned).
 */
export function zoneShape(z: Zone, roomHeight: number): ColliderShape {
  const h = zoneHeight(z, roomHeight);
  const o = z.offset ?? { x: 0, y: 0, z: 0 };
  const at = { x: o.x, y: o.y + h / 2, z: o.z };
  return z.shape === 'circle' ? { kind: 'cylinder', ...at, r: z.radius, h } : { kind: 'box', ...at, w: z.w, h, d: z.d, yaw: z.yaw ?? 0 };
}

/**
 * The zone after the handles changed its shape. Sizes keep the fields' own limits. An endless zone
 * whose height was not touched stays endless, so looking at a zone never gives it a roof.
 */
export function withZoneShape(z: Zone, sh: ColliderShape, roomHeight: number): Zone {
  const was = zoneHeight(z, roomHeight);
  const h = round3(within(sh.h, 0.1, 100));
  const next: Zone = { ...z };
  if (sh.kind === 'cylinder') next.radius = round3(within(sh.r, 0.3, 50));
  else {
    next.w = round3(within(sh.w, 0.3, 100));
    next.d = round3(within(sh.d, 0.3, 100));
    if (sh.yaw) next.yaw = round3(sh.yaw);
    else delete next.yaw;
  }
  if (z.height === undefined && Math.abs(h - was) < 1e-6) delete next.height;
  else next.height = h;
  const offset = { x: round3(within(sh.x, -100, 100)), y: round3(within(sh.y - sh.h / 2, -50, 100)), z: round3(within(sh.z, -100, 100)) };
  if (offset.x || offset.y || offset.z) next.offset = offset;
  else delete next.offset;
  return next;
}
