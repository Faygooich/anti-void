import { z } from 'zod';

/*
 * Keyframed animation, authored in the animation studio (tools/anim-studio) and stored as JSON in
 * content/anim/{emotes,styles}. A clip is a set of tracks over the Pose channels of
 * CharacterAnimator: each track either sets its channel (blended in by the emote's envelope or the
 * gait's weight) or adds to whatever the procedural animation produced.
 *
 * Rotations are stored "facing +x": at run time they are multiplied by F, so a clip authored on
 * art that looks right plays mirrored on art that looks left — exactly like `F * π/2` in the
 * code emotes. Arm and leg keys can instead name a target on the body (the face, a hip…), solved
 * with the arc IK of poseKit for each Матия's own proportions.
 */

/** Scalar channels a clip may key (see Pose). */
export const SCALAR_CHANNELS = [
  'bodyY', 'bodyRot', 'squash', 'headRot', 'headY', 'tail',
  'figureRot', 'figureY', 'figurePivot', 'plantLegs', 'spin',
  'legLTurn', 'legRTurn', 'legLX', 'legRX', 'armLLayer', 'armRLayer',
] as const;
export type ScalarChannel = (typeof SCALAR_CHANNELS)[number];

/** Rotations mirrored by the art's facing. Limb angles and bends are too. */
export const FACING_CHANNELS: readonly ScalarChannel[] = ['bodyRot', 'headRot', 'tail', 'figureRot'];
/** Draw-order switches: they jump, never blend. */
export const STEPPED_CHANNELS: readonly ScalarChannel[] = ['armLLayer', 'armRLayer'];

export const LIMB_CHANNELS = ['armL', 'armR', 'legL', 'legR'] as const;
export type LimbChannel = (typeof LIMB_CHANNELS)[number];

/** Points on the body a hand or foot can be keyed to (see anchorPoint in evaluate.ts). */
export const ANCHORS = ['face', 'templeL', 'templeR', 'headTop', 'backOfHead', 'chest', 'hipL', 'hipR', 'smallOfBack', 'floorL', 'floorR'] as const;
export type Anchor = (typeof ANCHORS)[number];

/** How a key eases into the next one. */
export const CURVES = ['smooth', 'linear', 'step', 'easeIn', 'easeOut'] as const;
export type Curve = (typeof CURVES)[number];

export interface ScalarKey {
  t: number;
  v: number;
  /** Into the next key; default smooth. */
  c?: Curve;
}

export interface LimbTarget {
  anchor: Anchor;
  /** Offset from the anchor, forward (dx) and up (dy), in head heights / torso heights / leg lengths. */
  dx: number;
  dy: number;
  /** Bulge the other way (the elbow or knee on the other side). */
  flip?: boolean;
}

export interface LimbKey {
  t: number;
  c?: Curve;
  /** Joint angle and total curl, facing +x; used when there is no target (and as its fallback). */
  angle: number;
  bend: number;
  /** Length factor (foreshortening), 1 = full length. */
  scale?: number;
  target?: LimbTarget;
}

export interface Track<K> {
  mode: 'set' | 'add';
  keys: K[];
}

export interface ClipTracks {
  scalars: Partial<Record<ScalarChannel, Track<ScalarKey>>>;
  limbs: Partial<Record<LimbChannel, Track<LimbKey>>>;
}

export type FxEvent = { kind: 'glyph'; text: string } | { kind: 'ring' };

export interface ClipEvent {
  t: number;
  fx: FxEvent;
}

export interface EmoteClip {
  id: string;
  name: { ru: string; en: string };
  seconds: number;
  loop?: boolean;
  still?: boolean;
  /** The classic sine envelope over the whole length instead of ease in/out. */
  sine?: boolean;
  ease?: number;
  tracks: ClipTracks;
  events: ClipEvent[];
}

/** One part of a gait: idle loops over `seconds`; walk and run over two steps (0..1). */
export interface GaitPart {
  seconds?: number;
  tracks: ClipTracks;
}

export interface StyleClip {
  id: string;
  name: { ru: string; en: string };
  /** A code motion style that runs first; the keys layer over it. */
  base: string | null;
  walkStep?: number;
  runStep?: number;
  idle: GaitPart & { seconds: number };
  walk: GaitPart;
  run: GaitPart;
}

export const emptyTracks = (): ClipTracks => ({ scalars: {}, limbs: {} });

// ─── Schemas (tests and the studio check every file with these) ──────────────────────────────

const num = z.number().finite();
const curve = z.enum(CURVES).optional();
const trackSchema = <K extends z.ZodTypeAny>(key: K) => z.object({ mode: z.enum(['set', 'add']), keys: z.array(key).max(2000) });
const scalarKey = z.object({ t: num.min(0), v: num, c: curve });
const limbKey = z.object({
  t: num.min(0),
  c: curve,
  angle: num,
  bend: num,
  scale: num.min(0.05).max(2).optional(),
  target: z.object({ anchor: z.enum(ANCHORS), dx: num, dy: num, flip: z.boolean().optional() }).optional(),
});
const tracksSchema = z.object({
  scalars: z.partialRecord(z.enum(SCALAR_CHANNELS), trackSchema(scalarKey)),
  limbs: z.partialRecord(z.enum(LIMB_CHANNELS), trackSchema(limbKey)),
});
const clipId = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,39}$/);
const localized = z.object({ ru: z.string().min(1).max(60), en: z.string().min(1).max(60) });

export const emoteClipSchema: z.ZodType<EmoteClip> = z.object({
  id: clipId,
  name: localized,
  seconds: num.min(0.1).max(60),
  loop: z.boolean().optional(),
  still: z.boolean().optional(),
  sine: z.boolean().optional(),
  ease: num.min(0.01).max(10).optional(),
  tracks: tracksSchema,
  events: z.array(z.object({ t: num.min(0), fx: z.union([z.object({ kind: z.literal('glyph'), text: z.string().min(1).max(8) }), z.object({ kind: z.literal('ring') })]) })).max(200),
});

export const styleClipSchema: z.ZodType<StyleClip> = z.object({
  id: clipId,
  name: localized,
  base: z.string().nullable(),
  walkStep: num.min(0.1).max(5).optional(),
  runStep: num.min(0.1).max(5).optional(),
  idle: z.object({ seconds: num.min(0.1).max(60), tracks: tracksSchema }),
  walk: z.object({ seconds: num.optional(), tracks: tracksSchema }),
  run: z.object({ seconds: num.optional(), tracks: tracksSchema }),
});
