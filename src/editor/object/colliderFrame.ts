import type { Aabb } from '../../game/room/collision';
import { penLine } from './TransformGizmo';

export interface ScreenPoint {
  x: number;
  y: number;
  behind: boolean;
}

/** The corners of a solid's footprint on the floor, turned boxes included; a cylinder is a ring of points. */
export function footprint(b: Aabb): { x: number; z: number }[] {
  const s = b.shape;
  if (s?.kind === 'cyl') {
    return Array.from({ length: 28 }, (_, i) => {
      const a = (i / 28) * Math.PI * 2;
      return { x: s.cx + Math.cos(a) * s.r, z: s.cz + Math.sin(a) * s.r };
    });
  }
  if (s?.kind === 'obb') {
    // Local x runs along (cos, -sin), local z along (sin, cos): as the objects are turned.
    return [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ].map(([ax, az]) => ({ x: s.cx + ax! * s.hx * s.cos + az! * s.hz * s.sin, z: s.cz - ax! * s.hx * s.sin + az! * s.hz * s.cos }));
  }
  return [
    { x: b.minX, z: b.minZ },
    { x: b.maxX, z: b.minZ },
    { x: b.maxX, z: b.maxZ },
    { x: b.minX, z: b.maxZ },
  ];
}

/**
 * A solid as pen lines on the screen: its bottom, its top and four posts (a cylinder's two rings
 * and four posts). Null when any of it is behind the camera.
 */
export function frameEdges(b: Aabb, roomHeight: number, toScreen: (x: number, y: number, z: number) => ScreenPoint, bow: number): string | null {
  const ring = footprint(b);
  const lo = b.minY ?? 0;
  const hi = b.maxY ?? roomHeight;
  const bottom = ring.map((p) => toScreen(p.x, lo, p.z));
  const top = ring.map((p) => toScreen(p.x, hi, p.z));
  if (bottom.some((p) => p.behind) || top.some((p) => p.behind)) return null;
  let d = '';
  const edge = (a: ScreenPoint, c: ScreenPoint) => {
    d += penLine(a.x, a.y, c.x, c.y, bow * 0.9);
  };
  for (const side of [bottom, top]) for (let i = 0; i < side.length; i++) edge(side[i]!, side[(i + 1) % side.length]!);
  const step = b.shape?.kind === 'cyl' ? Math.max(1, Math.round(ring.length / 4)) : 1;
  for (let i = 0; i < ring.length; i += step) edge(bottom[i]!, top[i]!);
  return d;
}
