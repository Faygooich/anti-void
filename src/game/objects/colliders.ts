import type { ColliderShape, SpatialObject } from '../../types/subspace';
import type { Aabb } from '../room/collision';

/**
 * Solid boxes of a spatial object — footprint on the floor plus height, so they both block the
 * way and can be stood on. In `sprite` mode it is one box: the manual base (width × depth) as
 * tall as the sprite. With a hitbox every rectangle becomes its own box across the sprite's
 * width at its own height — walk through an arch, under a table, jump onto its top.
 */
export function objectColliders(o: SpatialObject): Aabb[] {
  // Pushed things are walked into, not walled off: the authority moves them instead.
  if (!o.collision.enabled || !o.visible || o.push) return [];
  if (o.collision.shapes) return shapeColliders(o, o.collision.shapes);
  const depth = o.collision.depth * o.scale;
  const w = o.size.w * o.scale;
  const h = o.size.h * o.scale;
  const bottom = o.position.y - o.anchor.y * h;
  if (o.billboard === 'none' && (o.tilt.x % 360 !== 0 || o.tilt.z % 360 !== 0)) return tiltedColliders(o, w, h, depth);
  if (o.hitbox.mode === 'sprite' || !o.hitbox.rects.length) {
    const hw = (o.collision.width * o.scale) / 2;
    const hd = depth / 2;
    if (hw <= 0 || hd <= 0) return [];
    // The box sits under the picture's middle, which is off the position when the anchor is not
    // centred across (only a fixed sprite has a known across; a turning one stays centred).
    const along = o.billboard === 'none' ? (0.5 - o.anchor.x) * w : 0;
    const a = (o.rotation * Math.PI) / 180;
    const cx = o.position.x + along * Math.cos(a);
    const cz = o.position.z - along * Math.sin(a);
    // A fixed sprite's box turns with it; one that turns to the camera stays square to the room.
    return [slab(cx, cz, hw, hd, o.billboard === 'none' ? a : 0, bottom, bottom + h, o.id)];
  }
  // Sprites that turn to the camera are treated as lying along x; fixed ones use their rotation.
  const angle = o.billboard === 'none' ? (o.rotation * Math.PI) / 180 : 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const out: Aabb[] = [];
  for (const r of o.hitbox.rects) {
    // A flipped picture is mirrored inside its quad (the quad itself stays where the anchor puts it).
    const u0 = o.flipX ? 1 - r.x - r.w : r.x;
    const x0 = (u0 - o.anchor.x) * w;
    const x1 = (u0 + r.w - o.anchor.x) * w;
    const mid = (x0 + x1) / 2;
    // Each rectangle is a slab turned with the object, not the box that wraps the turned slab.
    out.push(
      slab(o.position.x + mid * cos, o.position.z - mid * sin, Math.abs(x1 - x0) / 2, depth / 2, angle, bottom + r.y * h, bottom + (r.y + r.h) * h, o.id),
    );
  }
  return out;
}

/**
 * A box of half-sizes (hx along the object's x, hz across) centred at (cx, cz), turned by `angle`
 * about the vertical. A quarter turn is still a plain box; any other angle keeps its exact shape.
 */
function slab(cx: number, cz: number, hx: number, hz: number, angle: number, minY: number, maxY: number, id: string): Aabb {
  const quarter = Math.round(angle / (Math.PI / 2));
  if (Math.abs(angle - (quarter * Math.PI) / 2) < 1e-6) {
    const [ex, ez] = quarter % 2 === 0 ? [hx, hz] : [hz, hx];
    return { minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY, maxY, id };
  }
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const ex = Math.abs(cos) * hx + Math.abs(sin) * hz;
  const ez = Math.abs(sin) * hx + Math.abs(cos) * hz;
  return { minX: cx - ex, maxX: cx + ex, minZ: cz - ez, maxZ: cz + ez, minY, maxY, id, shape: { kind: 'obb', cx, cz, hx, hz, cos, sin } };
}

/**
 * A tipped object (e.g. laid flat as a rug): each part of the sprite, as a slab `depth` thick,
 * is turned the same way as the picture and wrapped in the box that holds it.
 */
function tiltedColliders(o: SpatialObject, w: number, h: number, depth: number): Aabb[] {
  const rad = Math.PI / 180;
  const [sy, cy] = [Math.sin(o.rotation * rad), Math.cos(o.rotation * rad)];
  const [sx, cx] = [Math.sin(o.tilt.x * rad), Math.cos(o.tilt.x * rad)];
  const [sz, cz] = [Math.sin(o.tilt.z * rad), Math.cos(o.tilt.z * rad)];
  // Euler order YXZ, as the view turns the sprite: z first, then x, then y.
  const turn = (x: number, y: number, z: number) => {
    const x1 = x * cz - y * sz;
    const y1 = x * sz + y * cz;
    const y2 = y1 * cx - z * sx;
    const z2 = y1 * sx + z * cx;
    return { x: o.position.x + x1 * cy + z2 * sy, y: o.position.y + y2, z: o.position.z - x1 * sy + z2 * cy };
  };
  const parts =
    o.hitbox.mode === 'sprite' || !o.hitbox.rects.length
      ? [{ x0: (-o.collision.width * o.scale) / 2 + (0.5 - o.anchor.x) * w, x1: (o.collision.width * o.scale) / 2 + (0.5 - o.anchor.x) * w, y0: -o.anchor.y * h, y1: (1 - o.anchor.y) * h, d: depth }]
      : o.hitbox.rects.map((r) => {
          const u0 = o.flipX ? 1 - r.x - r.w : r.x;
          const x0 = (u0 - o.anchor.x) * w;
          const x1 = (u0 + r.w - o.anchor.x) * w;
          return { x0, x1, y0: (r.y - o.anchor.y) * h, y1: (r.y + r.h - o.anchor.y) * h, d: depth };
        });
  const out: Aabb[] = [];
  for (const p of parts) {
    if (p.d <= 0) continue;
    const corners = [p.x0, p.x1].flatMap((x) => [p.y0, p.y1].flatMap((y) => [-p.d / 2, p.d / 2].map((z) => turn(x, y, z))));
    out.push({
      minX: Math.min(...corners.map((c) => c.x)),
      maxX: Math.max(...corners.map((c) => c.x)),
      minZ: Math.min(...corners.map((c) => c.z)),
      maxZ: Math.max(...corners.map((c) => c.z)),
      minY: Math.max(0, Math.min(...corners.map((c) => c.y))),
      maxY: Math.max(...corners.map((c) => c.y)),
      id: o.id,
    });
  }
  return out;
}

const RAD = Math.PI / 180;

/** The turn a standing sprite's solids follow: a fixed one turns with its picture, one facing the camera stays square. */
const yawOf = (o: SpatialObject) => (o.billboard === 'none' ? o.rotation * RAD : 0);

/**
 * The frame shapes are set in: where its origin stands in the room, how it is turned about the
 * vertical (radians, as an object's `rotation`) and how much it is scaled. A collider's is its
 * object's; a zone's is the room's own, standing on the object's floor spot.
 */
export interface ShapeFrame {
  x: number;
  y: number;
  z: number;
  angle: number;
  scale: number;
}

export const colliderFrame = (o: SpatialObject): ShapeFrame => ({ x: o.position.x, y: o.position.y, z: o.position.z, angle: yawOf(o), scale: o.scale });

/** Where a shape stands in the room: its centre, and the turn of its own axes (radians). */
export function shapeWorld(f: ShapeFrame, sh: ColliderShape): { x: number; y: number; z: number; yaw: number } {
  const lx = sh.x * f.scale;
  const lz = sh.z * f.scale;
  return {
    x: f.x + lx * Math.cos(f.angle) + lz * Math.sin(f.angle),
    y: f.y + sh.y * f.scale,
    z: f.z - lx * Math.sin(f.angle) + lz * Math.cos(f.angle),
    yaw: sh.kind === 'box' ? f.angle + sh.yaw * RAD : f.angle,
  };
}

/** Shapes put into the room as solids (one per shape, in order). */
export function placeShapes(f: ShapeFrame, shapes: readonly ColliderShape[], id: string): Aabb[] {
  const k = f.scale;
  return shapes.map((sh) => {
    const w = shapeWorld(f, sh);
    const minY = w.y - (sh.h * k) / 2;
    const maxY = w.y + (sh.h * k) / 2;
    if (sh.kind === 'box') return slab(w.x, w.z, (sh.w * k) / 2, (sh.d * k) / 2, w.yaw, minY, maxY, id);
    const r = sh.r * k;
    return { minX: w.x - r, maxX: w.x + r, minZ: w.z - r, maxZ: w.z + r, minY, maxY, id, shape: { kind: 'cyl' as const, cx: w.x, cz: w.z, r } };
  });
}

/** A hand-made collider: its shapes, set in the object's own frame, put into the room. */
export function shapeColliders(o: SpatialObject, shapes: readonly ColliderShape[]): Aabb[] {
  return placeShapes(colliderFrame(o), shapes, o.id);
}

/**
 * The automatic collider written out as hand-made shapes, so a player can start from what the
 * object does now and then change it. Every solid becomes a box in the object's own frame.
 */
export function autoShapes(o: SpatialObject): ColliderShape[] {
  const a = yawOf(o);
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const k = o.scale || 1;
  const round = (v: number) => Math.round(v * 1000) / 1000;
  return objectColliders({ ...o, collision: { ...o.collision, shapes: undefined }, visible: true, push: undefined }).map((b) => {
    const s = b.shape;
    const obb = s?.kind === 'obb' ? s : null;
    const cx = obb ? obb.cx : (b.minX + b.maxX) / 2;
    const cz = obb ? obb.cz : (b.minZ + b.maxZ) / 2;
    const hx = obb ? obb.hx : (b.maxX - b.minX) / 2;
    const hz = obb ? obb.hz : (b.maxZ - b.minZ) / 2;
    const world = obb ? Math.atan2(obb.sin, obb.cos) : 0;
    const dx = cx - o.position.x;
    const dz = cz - o.position.z;
    const lo = b.minY ?? 0;
    const hi = b.maxY ?? lo + o.size.h * k;
    let yaw = (((world - a) / RAD) % 360 + 540) % 360 - 180;
    if (Math.abs(yaw) < 1e-6) yaw = 0;
    return {
      kind: 'box' as const,
      x: round((dx * cos - dz * sin) / k),
      y: round((((lo + hi) / 2) - o.position.y) / k),
      z: round((dx * sin + dz * cos) / k),
      w: Math.max(0.02, round((2 * hx) / k)),
      h: Math.max(0.02, round((hi - lo) / k)),
      d: Math.max(0.02, round((2 * hz) / k)),
      yaw: round(yaw),
    };
  });
}
