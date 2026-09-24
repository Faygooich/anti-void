import { z } from 'zod';
import type { AssetId } from '../types/assets';
import type { VarValue } from '../types/interaction';
import type { RoomDimensions, RoomSurfaces, SubspaceMusic, SubspaceObject } from '../types/subspace';
import { LIMITS, musicSchema, objectSchema, roomSurfacesSchema, varValueSchema } from '../model/schemas';
import { HANDLE_RE } from '../model/handle';

/**
 * A change to the Shared Subspace State. Only the room authority applies ops for real; everyone
 * else receives them as versioned deltas. Object updates carry the whole (small) object — deltas
 * are per object, never a snapshot of the room.
 */
export type WorldOp =
  | { op: 'objectCreate'; object: SubspaceObject }
  | { op: 'objectUpdate'; object: SubspaceObject }
  | { op: 'objectDelete'; id: string }
  | { op: 'varSet'; name: string; value: VarValue }
  | { op: 'roomUpdate'; name: string; room: RoomDimensions }
  | { op: 'musicSet'; music: SubspaceMusic }
  | { op: 'surfacesSet'; surfaces: RoomSurfaces };

export const worldOpSchema: z.ZodType<WorldOp> = z.discriminatedUnion('op', [
  z.object({ op: z.literal('objectCreate'), object: objectSchema }),
  z.object({ op: z.literal('objectUpdate'), object: objectSchema }),
  z.object({ op: z.literal('objectDelete'), id: z.string().min(1).max(64) }),
  z.object({ op: z.literal('varSet'), name: z.string().min(1).max(LIMITS.maxVarName), value: varValueSchema }),
  z.object({
    op: z.literal('roomUpdate'),
    name: z.string().max(64),
    room: z.object({ width: z.number().min(2).max(60), depth: z.number().min(2).max(60), height: z.number().min(2).max(20) }),
  }),
  z.object({ op: z.literal('musicSet'), music: musicSchema }),
  z.object({ op: z.literal('surfacesSet'), surfaces: roomSurfacesSchema }),
]);

/**
 * Presentation-only effects of an interaction. They change nothing persistent, so they are not
 * versioned: a late joiner simply never sees an old speech bubble.
 */
export type Fx =
  | { kind: 'text'; objectId: string; text: string; seconds: number }
  | { kind: 'image'; playerId: string; assetId: AssetId | null; seconds: number }
  | { kind: 'sound'; objectId: string; assetId: AssetId | null; volume: number }
  | { kind: 'teleport'; playerId: string; x: number; z: number }
  | { kind: 'animOnce'; objectId: string }
  | { kind: 'guestbook'; playerId: string }
  /** A Blinkie sends this player to another subspace ("" = not set up yet); `arrival` null = its spawn point. */
  | { kind: 'portal'; playerId: string; handle: string; arrival: { x: number; z: number } | null };

const assetIdSchema = z.string().regex(/^[0-9a-f]{64}$/);

export const fxSchema: z.ZodType<Fx> = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), objectId: z.string().max(64), text: z.string().max(LIMITS.maxText), seconds: z.number().min(0).max(120) }),
  z.object({ kind: z.literal('image'), playerId: z.string().max(64), assetId: assetIdSchema.nullable(), seconds: z.number().min(0).max(120) }),
  z.object({ kind: z.literal('sound'), objectId: z.string().max(64), assetId: assetIdSchema.nullable(), volume: z.number().min(0).max(1) }),
  z.object({ kind: z.literal('teleport'), playerId: z.string().max(64), x: z.number().min(-100).max(100), z: z.number().min(-100).max(100) }),
  z.object({ kind: z.literal('animOnce'), objectId: z.string().max(64) }),
  z.object({ kind: z.literal('guestbook'), playerId: z.string().max(64) }),
  z.object({
    kind: z.literal('portal'),
    playerId: z.string().max(64),
    handle: z.union([z.literal(''), z.string().regex(HANDLE_RE)]),
    arrival: z.object({ x: z.number().min(-100).max(100), z: z.number().min(-100).max(100) }).nullable(),
  }),
]);
