import { KEYED_EMOTE_IDS, KEYED_STYLE_IDS } from '../content/anim/ids.gen';
import type { SpriteSheet } from './assets';

export const BODY_PART_IDS = ['torso', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'tail', 'hat', 'kolpak'] as const;
export type BodyPartId = (typeof BODY_PART_IDS)[number];

/** Bone names of the simple skeleton. `root` sits between the feet. */
export type BoneId = 'root' | BodyPartId;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** Motion states a part can have dedicated sprite-sheet frames for. */
export const FRAME_STATES = ['idle', 'walk', 'run', 'jump'] as const;
export type FrameState = (typeof FRAME_STATES)[number];

export interface BodyPartData {
  id: BodyPartId;
  /** Off = the part is invisible; its bone stays, so the parts hung on it keep their place. */
  enabled: boolean;
  /** One source frame is `sprite.frameWidth × sprite.frameHeight` px; uploads must match. */
  sprite: SpriteSheet;
  /**
   * Pivot inside the part, normalised: (0,0) bottom-left, (1,1) top-right. The joint rotates
   * around this point (an arm pivots at the shoulder, so its anchor is near the top).
   */
  anchor: Vec2;
  /**
   * The point the part really turns around in the animations, normalised like `anchor`. Moving it
   * leaves the picture where it is (the joint moves with it). Absent = the anchor, as before.
   */
  pivot?: Vec2;
  /** Turn of the part at rest, degrees clockwise; the animations play on top of it. */
  tilt?: number;
  /** Extra joint offset from the parent's attach point, in source px. `z` (towards the viewer) counts only on an unlocked Матия. */
  offset: Vec2 & { z?: number };
  scale: number;
  /** Flip this part's own image horizontally (UV flip, no second file). */
  flipX: boolean;
  /**
   * Mirror mode: draw the opposite part's image flipped instead of an own upload
   * (right arm = mirrored left arm). Only for symmetric parts.
   */
  mirrorOf: BodyPartId | null;
  /** Draw order inside the character; higher is in front. */
  layer: number;
  /** «Анимация части» off: the part keeps still at its rest place while the rest of her moves. */
  still?: boolean;
  /** Frame indices of the sheet used per motion state; empty = frame 0. */
  frames: Record<FrameState, number[]>;
}

/** How many parts of her own a Матия may add (with the 8 of the body, 12 in all). */
export const MAX_EXTRA_PARTS = 4;
/** Longest name of an own part. */
export const EXTRA_NAME_MAX = 24;

/**
 * A part the player added to the Матия («Своя часть»: a scarf, wings, a bag): its own picture,
 * moving with one of the body's parts, or with none.
 */
export interface ExtraPartData {
  /** `x_...`, never one of the body's part ids. */
  id: string;
  name: string;
  enabled: boolean;
  sprite: SpriteSheet;
  /** «Двигается как»: the body part it moves with; null = it stays where it is on her. */
  follows: BodyPartId | null;
  /** «Размах»: how much of that part's motion it takes (1 the same, 0 none, 2 twice as much). */
  swing: number;
  /** Where it hangs and turns, normalised like a part's anchor; absent = the picture's middle. */
  pivot?: Vec2;
  /** From the middle of the part it moves with (or of the body), source px. */
  offset: Vec2 & { z?: number };
  scale: number;
  /** Turn at rest, degrees clockwise. */
  tilt?: number;
  flipX: boolean;
  layer: number;
  /** «Анимация части» off: it keeps its rest place (still carried along by the body). */
  still?: boolean;
}

export interface CharacterProportions {
  height: number;
  bodySize: number;
  headSize: number;
  armSize: number;
  legSize: number;
  armLength: number;
  legLength: number;
  tailSize: number;
}

/** Emotes written as code (game/character/emotes.ts). */
export const CODE_EMOTE_IDS = [
  // The first five temperaments.
  'wave', 'hop', 'nod', 'shiver', 'wiggle', 'stretch', 'shrug', 'spin',
  // Соня
  'perfectYawn', 'goodNight', 'bigStretch', 'shush', 'nodOff',
  // Выжатый
  'fiveMoreMinutes', 'faceDesk', 'fridayDance', 'rubFace', 'neckRoll',
  // Лунатик
  'greetWardrobe', 'sweep', 'openFridge', 'waterPlants', 'straightenPicture',
  // Трагик
  'faint', 'soliloquy', 'whyMe', 'heartbreak', 'wipeTear',
  // Дворецкий
  'disapprove', 'dustSpeck', 'announceGuest', 'pourTea', 'fixCuff',
  // Дива
  'airKiss', 'paparazzi', 'autograph', 'hairFlip', 'checkWatched',
  // Мим
  'mimeBox', 'stairsDown', 'invisibleWall', 'balloon', 'tipHat',
  // Неспешный
  'taiChi', 'lateWave', 'slowJump', 'slowGasp', 'slowScratch',
  // Изучающий людей
  'tooFriendly', 'laughX3', 'loading', 'glitch',
  // Счётчик
  'countHeads', 'mentalMath', 'countdown', 'mindPalace', 'tapFoot',
  // Дух Пустоты
  'dissolve', 'dive', 'ripple', 'welcome', 'somersault',
  // Суетливый
  'startStop', 'forgotWhy', 'lookThere', 'twirl', 'shuffleFeet',
  // Дед у подъезда
  'inMyDay', 'backAche', 'pardon', 'radioExercise', 'cough',
  // Цундере
  'hmph', 'baka', 'flustered', 'fixBangs', 'huff',
  // Церетэл (admin only)
  'behold', 'poof', 'selfApplause', 'beckon', 'coinFlip', 'crown',
  // Earned at events (any temperament, only those who got it)
  'popper',
  // Логика: what rules ask of any Матия
  'sitDown', 'lieDown', 'drink',
] as const;
export type CodeEmoteId = (typeof CODE_EMOTE_IDS)[number];
export type EmoteId = CodeEmoteId | (typeof KEYED_EMOTE_IDS)[number];

/**
 * Every emote: the code ones plus the keyframed ones from the animation studio. A keyframed emote
 * with a code emote's id (a "baked" one) replaces its motion and adds no new id.
 */
export const EMOTE_IDS = [
  ...CODE_EMOTE_IDS,
  ...(KEYED_EMOTE_IDS as readonly string[]).filter((id) => !(CODE_EMOTE_IDS as readonly string[]).includes(id)),
] as unknown as readonly [EmoteId, ...EmoteId[]];

/** Whether a string (from a rule, a file) is an emote this build knows. */
export function isEmoteId(id: string): id is EmoteId {
  return (EMOTE_IDS as readonly string[]).includes(id);
}

/**
 * What a player is busy with in the interface — the room editor, writing in a guestbook, reading
 * one, typing in the chat. Meanwhile their Матия plays a loop of its temperament's own, and everyone
 * in the room sees it (see game/character/activity).
 */
export const ACTIVITIES = ['build', 'write', 'read', 'type'] as const;
export type Activity = (typeof ACTIVITIES)[number];
/** «Занятия» of a temperament, each from any built-in: the busy loops and holding a thing in the hand. */
export const BUSY_KINDS = [...ACTIVITIES, 'carry'] as const;
export type BusyKind = (typeof BUSY_KINDS)[number];

/**
 * Gaits that numbers alone can't express (a sleepwalker's outstretched arms, a spirit that
 * floats). A profile may name one; the animator layers it over the numeric gait.
 */
export const CODE_MOTION_STYLE_IDS = [
  'sleepy', 'drained', 'sleepwalker', 'tragic', 'butler', 'diva', 'mime',
  'slowmo', 'student', 'counter', 'voidSpirit', 'fidget', 'grandpa', 'tsundere', 'cereteel',
] as const;
export type CodeMotionStyleId = (typeof CODE_MOTION_STYLE_IDS)[number];
export type MotionStyleId = CodeMotionStyleId | (typeof KEYED_STYLE_IDS)[number];

/** Code styles plus the keyframed ones (a keyframed style may also layer over a code one of the same id). */
export const MOTION_STYLE_IDS = [
  ...CODE_MOTION_STYLE_IDS,
  ...(KEYED_STYLE_IDS as readonly string[]).filter((id) => !(CODE_MOTION_STYLE_IDS as readonly string[]).includes(id)),
] as unknown as readonly [MotionStyleId, ...MotionStyleId[]];

/**
 * A character's temperament as numbers, plus an optional named motion style for gaits that
 * numbers can't express.
 */
export interface AnimationProfile {
  id: string;
  name: { ru: string; en: string };
  description: { ru: string; en: string };
  /** Breathing / idle cycle speed multiplier. */
  idleSpeed: number;
  /** Global motion amplitude multiplier. */
  amplitude: number;
  /** Movement speed multiplier. */
  walkSpeed: number;
  /** Step frequency multiplier. */
  stepRate: number;
  /** Arm swing while walking, radians. */
  armSwing: number;
  /** Resting arm spread away from the body, radians. */
  armSpread: number;
  /** Head bob and tilt, radians. */
  headMotion: number;
  /** Torso sway, radians. */
  bodySway: number;
  /** Vertical bounce per step, metres. */
  bounce: number;
  /** Forward lean while moving, radians. */
  lean: number;
  /** High-frequency restlessness (nervous twitching), 0..1. */
  jitter: number;
  /** Chance per second of a random idle emote while standing. */
  idleEmoteChance: number;
  /** How much the body keeps swinging after a stop, 0..1. */
  inertia: number;
  /** Emotes the player can trigger, on keys 1..0 in this order (built-ins have four). */
  emotes: EmoteId[];
  /** How fast each emote plays, 0.5..2 (absent = 1): a home-made character's own tempo for it. */
  emoteSpeed?: Partial<Record<EmoteId, number>>;
  /** Small idle gestures played at random while standing; absent = pick from `emotes`. */
  idleGags?: EmoteId[];
  style?: MotionStyleId;
  /**
   * A home-made temperament put together from parts of the built-in ones: how it stands, walks,
   * runs and jumps, what it does when busy and how it behaves on the home screen, each from any
   * built-in, with its numbers tuned. A missing part is this profile itself. See model/profileParts.ts.
   */
  parts?: ProfileParts;
  /** «Левша»: gestures, busy loops and the held thing use the other hand (the pose is mirrored for them). */
  leftHanded?: boolean;
  /**
   * «Анимации» → «Части»: how each body part moves in each state, over what the temperament does
   * (size of its motion, a lean, a lag behind the body, a tremor, its own pace). See game/character/partTune.ts.
   */
  bodyTune?: BodyTune;
}

/** Parts that can be tuned one by one (the колпак goes with the headwear, own parts with what they follow). */
export const TUNE_PARTS = ['head', 'torso', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'tail', 'hat'] as const;
export type TunePart = (typeof TUNE_PARTS)[number];

/** One part in one state: every number missing is «as the temperament has it». */
export interface PartTune {
  /** «Размах»: its motion ×0..×2 around where it rests. */
  amp?: number;
  /** «Наклон»: a lasting angle, radians (+ = forward for the limbs and the head, up for the tail). */
  tilt?: number;
  /** «Задержка»: 0..1, how late it follows (0.3 s at 1). */
  lag?: number;
  /** «Дрожь»: 0..1. */
  jitter?: number;
  /** «Скорость»: its own pace, ×0.5..×2 (out of step with the others). */
  speed?: number;
}
export type BodyTune = Partial<Record<TunePart, Partial<Record<MotionPart, PartTune>>>>;

/** The numbers of a temperament a part can tune. */
export const PART_NUMBERS = ['idleSpeed', 'amplitude', 'walkSpeed', 'stepRate', 'armSwing', 'armSpread', 'headMotion', 'bodySway', 'bounce', 'lean', 'jitter', 'inertia'] as const;
export type PartNumber = (typeof PART_NUMBERS)[number];

/** One part of a home-made temperament: the built-in it comes from, and its numbers changed. */
export interface ProfilePart {
  /** Id of a built-in AnimationProfile. */
  from: string;
  tune?: Partial<Record<PartNumber, number>>;
}

/** Parts whose motion is mixed by how the Матия moves (standing, walking, running, in the air). */
export const MOTION_PARTS = ['idle', 'walk', 'run', 'jump'] as const;
export type MotionPart = (typeof MOTION_PARTS)[number];

export interface ProfileParts {
  idle?: ProfilePart;
  walk?: ProfilePart;
  run?: ProfilePart;
  jump?: ProfilePart;
  /** The busy loops (typing, writing, building, reading) and the way it holds a thing, all alike. */
  activity?: { from: string };
  /** One of «Занятия» from another built-in than `activity`: a busy loop, or the way it holds a thing (`carry`). */
  build?: { from: string };
  write?: { from: string };
  read?: { from: string };
  type?: { from: string };
  carry?: { from: string };
  /** How it behaves on the home screen. */
  home?: { from: string };
}

/** The owner's look for the pen that draws the Матия in; missing fields take the defaults. */
export interface RedrawStyle {
  /** `#rrggbb`. */
  color?: string;
  /** Thickness against the usual line: 1 = usual (REDRAW.width range). */
  width?: number;
}

export interface CharacterData {
  id: string;
  name: string;
  createdAt: string;
  modifiedAt: string;
  pixelsPerUnit: number;
  parts: Record<BodyPartId, BodyPartData>;
  proportions: CharacterProportions;
  /** Id of a built-in AnimationProfile, or of `customProfile`. */
  profileId: string;
  customProfile: AnimationProfile | null;
  /**
   * Which way the Матия looks in the uploaded artwork. The renderer mirrors the whole body so the
   * Матия always faces where it walks, whichever way the artist drew it.
   */
  artFacing: ArtFacing;
  /**
   * Pictures the owner put in place of the temperament's particles (see model/particles), keyed
   * by the particle ("z", "♥", "ring"…). Absent or missing a key: the drawn default.
   */
  particles?: Partial<Record<string, string>>;
  /** How the pen draws this Матия in when she is put on in a game («Перерисовка»). Absent: ink, mid. */
  redraw?: RedrawStyle;
  /**
   * The editor's lock is open: proportions, part scales and offsets (with Z) go past the usual
   * limits up to what the format holds.
   */
  unlocked?: boolean;
  /** «Своя часть»: parts the player added, at most MAX_EXTRA_PARTS. */
  extras?: ExtraPartData[];
}

export type ArtFacing = 'left' | 'right';
