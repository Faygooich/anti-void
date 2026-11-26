import type { Vec3 } from '../types/character';
import type { RemovableSurface, RoomDimensions, SpawnPoint, SubspaceData } from '../types/subspace';
import { objectFrame, surfacePoint } from './walls';
import { nearestInside } from './roomShape';
import { thingsAsShown } from './tree';

/**
 * Another subspace drawn light, for the editor's look at where a Blinkie lands: the room's box,
 * which walls it has, and where its objects stand, by size alone. No pictures and no rules, so
 * it costs nothing to fetch and shows nothing the room's own visitors could not see.
 */
export interface RoomScheme {
  room: RoomDimensions;
  spawn: SpawnPoint;
  removed: RemovableSurface[];
  objects: SchemeObject[];
}

/** What the editor gets for a @handle: the scheme, 'closed' (it is there, but not open to this player), or null (no such room). */
export type RoomSchemeAnswer = RoomScheme | 'closed' | null;

/**
 * A standing object as a card `w` × `h` over its foot point (`yaw` set: it stands as placed,
 * turned by that many degrees; null: it turns to the eye). Or a flat one: its four corners in the room.
 */
export type SchemeObject = { kind: 'stand'; x: number; y: number; z: number; w: number; h: number; yaw: number | null } | { kind: 'flat'; corners: Vec3[] };

const DEG = Math.PI / 180;
const r3 = (v: number) => Math.round(v * 1000) / 1000;
const p3 = (p: Vec3): Vec3 => ({ x: r3(p.x), y: r3(p.y), z: r3(p.z) });

/** The scheme of a room as it stands now; hidden and temporary objects stay out. */
export function roomScheme(data: SubspaceData): RoomScheme {
  const objects: SchemeObject[] = [];
  for (const o of thingsAsShown(data.objects)) {
    if (!o.visible || o.temp) continue;
    const w = o.size.w * o.scale;
    const h = o.size.h * o.scale;
    if (o.kind === 'wall') {
      // The ceiling and the near wall are not drawn, nor what hangs on them.
      if (o.wallId === 'ceiling' || o.wallId === 'south') continue;
      const f = objectFrame(o, data.room);
      const c = Math.cos(o.rotation * DEG);
      const s = Math.sin(o.rotation * DEG);
      const at = (dx: number, dy: number) => surfacePoint(f, o.local.x + dx * c - dy * s, o.local.y + dx * s + dy * c, o.depthOffset);
      objects.push({ kind: 'flat', corners: [at(-w / 2, -h / 2), at(w / 2, -h / 2), at(w / 2, h / 2), at(-w / 2, h / 2)].map(p3) });
    } else {
      // The card's foot point: under the anchor, wherever on the picture the anchor is.
      const x = o.position.x + (0.5 - o.anchor.x) * w;
      const y = o.position.y - o.anchor.y * h;
      objects.push({ kind: 'stand', x: r3(x), y: r3(y), z: r3(o.position.z), w: r3(w), h: r3(h), yaw: o.billboard === 'none' ? o.rotation : null });
    }
  }
  return { room: { ...data.room }, spawn: { ...data.spawn }, removed: [...data.surfaces.removed], objects };
}

/** Where a custom arrival puts a Матия in that room: the point, kept on its floor (the nearest floor if that cell is gone). */
export function arrivalInRoom(p: { x: number; z: number }, room: RoomDimensions): { x: number; z: number } {
  return nearestInside(room, p.x, p.z);
}
