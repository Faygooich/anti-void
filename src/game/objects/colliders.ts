import type { SpatialObject } from '../../types/subspace';
import type { Aabb } from '../room/collision';

/**
 * Solid boxes of a spatial object — footprint on the floor plus height, so they both block the
 * way and can be stood on. In `sprite` mode it is one box: the manual base (width × depth) as
 * tall as the sprite. With a hitbox every rectangle becomes its own box across the sprite's
 * width at its own height — walk through an arch, under a table, jump onto its top.
 */
export function objectColliders(o: SpatialObject): Aabb[] {
  // Pushed things and NPCs are walked into, not walled off: the authority moves them instead.
  if (!o.collision.enabled || !o.visible || o.push || o.npc) return [];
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
    return [{ minX: cx - hw, maxX: cx + hw, minZ: cz - hd, maxZ: cz + hd, minY: bottom, maxY: bottom + h, id: o.id }];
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
