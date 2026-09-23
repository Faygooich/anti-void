import type { SpatialObject } from '../../types/subspace';
import type { Aabb } from '../room/collision';

/**
 * Solid boxes of a spatial object — footprint on the floor plus height, so they both block the
 * way and can be stood on. In `sprite` mode it is one box: the manual base (width × depth) as
 * tall as the sprite. With a hitbox every rectangle becomes its own box across the sprite's
 * width at its own height — walk through an arch, under a table, jump onto its top.
 */
export function objectColliders(o: SpatialObject): Aabb[] {
  if (!o.collision.enabled || !o.visible) return [];
  const depth = o.collision.depth * o.scale;
  const w = o.size.w * o.scale;
  const h = o.size.h * o.scale;
  const bottom = o.position.y - o.anchor.y * h;
  if (o.hitbox.mode === 'sprite' || !o.hitbox.rects.length) {
    const hw = (o.collision.width * o.scale) / 2;
    const hd = depth / 2;
    if (hw <= 0 || hd <= 0) return [];
    return [{ minX: o.position.x - hw, maxX: o.position.x + hw, minZ: o.position.z - hd, maxZ: o.position.z + hd, minY: bottom, maxY: bottom + h, id: o.id }];
  }
  // Sprites that turn to the camera are treated as lying along x; fixed ones use their rotation.
  const angle = o.billboard === 'none' ? (o.rotation * Math.PI) / 180 : 0;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const out: Aabb[] = [];
  for (const r of o.hitbox.rects) {
    let x0 = (r.x - o.anchor.x) * w;
    let x1 = (r.x + r.w - o.anchor.x) * w;
    if (o.flipX) [x0, x1] = [-x1, -x0];
    const corners = [
      [x0, -depth / 2],
      [x1, -depth / 2],
      [x0, depth / 2],
      [x1, depth / 2],
    ].map(([lx, lz]) => ({ x: o.position.x + lx! * cos + lz! * sin, z: o.position.z - lx! * sin + lz! * cos }));
    out.push({
      minX: Math.min(...corners.map((c) => c.x)),
      maxX: Math.max(...corners.map((c) => c.x)),
      minZ: Math.min(...corners.map((c) => c.z)),
      maxZ: Math.max(...corners.map((c) => c.z)),
      minY: bottom + r.y * h,
      maxY: bottom + (r.y + r.h) * h,
      id: o.id,
    });
  }
  return out;
}
