import { colliderFrame } from '../../game/objects/colliders';
import { objectFloorPosition, zoneBase } from '../../interaction/context';
import { withZoneShape, zoneShape } from '../../model/zone';
import type { RoomDimensions, SubspaceObject } from '../../types/subspace';
import type { GizmoTarget } from './ColliderGizmo';

/**
 * What the face handles work on for the picked object: its hand-made collider, or the zone of the
 * rule `zone` (when one is being edited in the room). Null when there is nothing to hold them.
 */
export function gizmoTarget(obj: SubspaceObject, zone: string | null, room: RoomDimensions): GizmoTarget | null {
  if (zone) {
    const rule = obj.rules.find((r) => r.id === zone);
    if (!rule || rule.trigger.type !== 'zone') return null;
    const trigger = rule.trigger;
    const floor = objectFloorPosition(obj, room);
    return {
      object: obj,
      kind: 'zone',
      frame: { x: floor.x, y: zoneBase(obj), z: floor.z, angle: 0, scale: 1 },
      shapes: [zoneShape(trigger, room.height)],
      withShapes: (shapes) => ({
        ...obj,
        rules: obj.rules.map((r) => (r.id === rule.id ? { ...r, trigger: withZoneShape(trigger, shapes[0]!, room.height) as typeof trigger } : r)),
      }),
    };
  }
  if (obj.kind !== 'spatial' || !obj.collision.shapes) return null;
  const collision = obj.collision;
  return {
    object: obj,
    kind: 'collider',
    frame: colliderFrame(obj),
    shapes: collision.shapes!,
    withShapes: (shapes) => ({ ...obj, collision: { ...collision, shapes } }),
  };
}
