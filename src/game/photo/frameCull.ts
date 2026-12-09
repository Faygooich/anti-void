import { worldPointOf } from '../../model/groups';
import { PHOTO_H, PHOTO_W, type PhotoCamera } from '../../model/groupPhoto';
import { isGroup, isThing, type RoomDimensions, type SubspaceData, type SubspaceObject, type ThingObject } from '../../types/subspace';

/** How far past the frame's edge a thing still counts as in it, metres on top of its own size. */
const SLACK = 1.5;
/** A lamp lights the frame from this far off its edge. */
const LAMP_REACH = 6;

/**
 * Whether a point (metres) is inside the camera's view cone, widened by `pad` metres on every side.
 * The frame is 3:2 (PHOTO_W x PHOTO_H), `fov` is the vertical angle.
 */
export function inFrame(camera: PhotoCamera, p: { x: number; y: number; z: number }, pad: number): boolean {
  const f = { x: camera.target.x - camera.pos.x, y: camera.target.y - camera.pos.y, z: camera.target.z - camera.pos.z };
  const len = Math.hypot(f.x, f.y, f.z) || 1;
  f.x /= len;
  f.y /= len;
  f.z /= len;
  // right = forward x up (world y up), up = right x forward
  let r = { x: -f.z, y: 0, z: f.x };
  const rl = Math.hypot(r.x, r.z);
  r = rl < 1e-6 ? { x: 1, y: 0, z: 0 } : { x: r.x / rl, y: 0, z: r.z / rl };
  const u = { x: r.y * f.z - r.z * f.y, y: r.z * f.x - r.x * f.z, z: r.x * f.y - r.y * f.x };
  const d = { x: p.x - camera.pos.x, y: p.y - camera.pos.y, z: p.z - camera.pos.z };
  const depth = d.x * f.x + d.y * f.y + d.z * f.z;
  // behind the lens (a thing's own size may still reach in front of it)
  if (depth < -pad) return false;
  const tanV = Math.tan((camera.fov * Math.PI) / 360);
  const tanH = tanV * (PHOTO_W / PHOTO_H);
  const reach = Math.max(depth, 0);
  const side = Math.abs(d.x * r.x + d.y * r.y + d.z * r.z);
  const up = Math.abs(d.x * u.x + d.y * u.y + d.z * u.z);
  return side <= reach * tanH + pad && up <= reach * tanV + pad;
}

function sizeOf(o: ThingObject): number {
  return Math.max(o.size.w, o.size.h) * Math.max(0.01, o.scale);
}

/**
 * The copy of the room with only what the photo's frame can show: pictures out of the frame are never
 * downloaded or drawn. Kept always: groups, lamps (their light reaches into the frame from further off),
 * windows (they cut the wall), things that move (a walk, a push, a glide may bring them in) and anything
 * whose place cannot be told. The room itself (walls, floor, sky) is untouched.
 */
export function cullToFrame(subspace: SubspaceData, camera: PhotoCamera): SubspaceData {
  const room: RoomDimensions = subspace.room;
  const keep = (o: SubspaceObject): boolean => {
    if (isGroup(o)) return true;
    if (!isThing(o)) return true;
    if (!o.visible) return false;
    if (o.glow || (o.kind === 'wall' && o.cutout) || o.path || o.glide || o.push || o.temp) return true;
    let at;
    try {
      at = worldPointOf(o, room);
    } catch {
      return true;
    }
    return inFrame(camera, at, sizeOf(o) + SLACK);
  };
  const lampSlack = (o: SubspaceObject): boolean => {
    if (!isThing(o) || !o.glow) return false;
    return inFrame(camera, worldPointOf(o, room), LAMP_REACH);
  };
  return { ...subspace, objects: subspace.objects.filter((o) => keep(o) && (!isThing(o) || !o.glow || lampSlack(o))) };
}
