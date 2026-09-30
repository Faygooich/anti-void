import type { Fx } from '../core/ops';
import type { Vec3 } from '../types/character';
import type { CompareOp, VarOp, VarValue } from '../types/interaction';
import type { RoomAmbience, RoomDimensions, SubspaceObject } from '../types/subspace';
import { surfaceFrame, surfacePoint } from '../model/walls';

/** Who triggered the interaction, as the authority knows them. */
export interface InteractionPlayer {
  id: string;
  position: Vec3;
  moving: boolean;
  isOwner: boolean;
}

/** Read-only view for conditions. */
export interface ConditionContext {
  readonly object: SubspaceObject;
  readonly vars: Readonly<Record<string, VarValue>>;
  readonly player: InteractionPlayer;
  /** Horizontal distance from the player to the object, metres. */
  readonly distance: number;
}

/** Actions mutate working copies; the engine turns the differences into versioned ops. */
export interface ActionContext extends ConditionContext {
  object: SubspaceObject;
  vars: Record<string, VarValue>;
  readonly changedVars: Set<string>;
  readonly fx: Fx[];
  /** Working copy of the room's ambience; a change becomes one `ambienceSet` op. */
  ambience: RoomAmbience;
  /** The longest glide asked for by the actions that changed the ambience, seconds. */
  ambienceFade: number;
  readonly room: RoomDimensions;
}

export function applyVarOp(current: VarValue | undefined, op: VarOp, value: VarValue): VarValue {
  switch (op) {
    case 'set':
      return value;
    case 'add': {
      const a = typeof current === 'number' ? current : Number(current ?? 0) || 0;
      const b = typeof value === 'number' ? value : Number(value) || 0;
      return a + b;
    }
    case 'toggle':
      return !(current === true || current === 'true' || (typeof current === 'number' && current !== 0));
  }
}

/** `{name}` → the object's variable of that name, else the subspace's; an unknown name stays as written. */
export function fillVars(text: string, local: Readonly<Record<string, VarValue>>, shared: Readonly<Record<string, VarValue>>): string {
  return text.replace(/\{([^{}]+)\}/g, (whole, raw: string) => {
    const name = raw.trim();
    const v = Object.hasOwn(local, name) ? local[name] : Object.hasOwn(shared, name) ? shared[name] : undefined;
    return v === undefined ? whole : String(v);
  });
}

export function compareValues(a: VarValue | undefined, op: CompareOp, b: VarValue): boolean {
  if (op === 'eq') return String(a) === String(b);
  if (op === 'neq') return String(a) !== String(b);
  const x = Number(a);
  const y = Number(b);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return false;
  switch (op) {
    case 'gt':
      return x > y;
    case 'lt':
      return x < y;
    case 'gte':
      return x >= y;
    case 'lte':
      return x <= y;
  }
}

/** The object's own point in the world: a standing one's position, a surface one's centre. */
export function objectWorldPoint(object: SubspaceObject, room: RoomDimensions): { x: number; y: number; z: number } {
  if (object.kind === 'spatial') return { ...object.position };
  return surfacePoint(surfaceFrame(object.wallId, room), object.local.x, object.local.y);
}

/** Where an object stands on the floor plan — distances and proximity are measured from here. */
export function objectFloorPosition(object: SubspaceObject, room: RoomDimensions): { x: number; z: number } {
  if (object.kind === 'spatial') return { x: object.position.x, z: object.position.z };
  const p = surfacePoint(surfaceFrame(object.wallId, room), object.local.x, object.local.y);
  return { x: p.x, z: p.z };
}
