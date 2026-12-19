import type { EmoteId } from '../../types/character';

/*
 * The physical side of each temperament on the home screen: how its limbs stretch when pulled
 * (Mario 64 style), how it hangs when picked up and lands when thrown, and its favourite spot on
 * the page. The social side (pokes, strokes, idling) is in homeTemper.ts.
 */

/** A spring for a stretched limb snapping back; 'stepped' comes back in three jerks, 'critical' without a single overshoot. */
export type SnapBack = { stiffness: number; damping: number } | 'stepped' | 'critical';

export interface StretchTemper {
  /** How much of the whole body goes along with a pulled limb (0 stands firm, 1 slides after it). */
  follow: number;
  /** Walks after the pull instead of sliding (the sleepwalker). */
  walks?: boolean;
  /** How far a limb stretches before it slips out of the hand. */
  max: number;
  back: SnapBack;
  /** The limb follows the cursor this many seconds late. */
  lag?: number;
  /** Played once when the pulling starts. */
  during?: EmoteId;
  release?: EmoteId;
  snap?: EmoteId;
  /** No recoil through the body: the butler's torso never moves. */
  noRecoil?: boolean;
  /** Digits of the stretch over the hand (1.2… 1.5…). */
  count?: boolean;
  /** The far end of the limb fades out (the spirit). */
  fade?: boolean;
  /** A ripple on the way back. */
  ring?: boolean;
}

export type Dangle = 'loose' | 'limp' | 'curl' | 'airplane' | 'crossed' | 'heaven' | 'still' | 'rope' | 'run' | 'kick' | 'pose' | 'walk';

export interface CarryTemper {
  dangle: Dangle;
  /** After being held two seconds: an emote, or kicking the legs. */
  resist?: EmoteId | 'kick' | null;
  /** On landing. */
  land?: EmoteId;
  /** A hard landing leaves it lying until stroked (the tragic one). */
  lieUntilStroked?: boolean;
  /** Never lies down: lands on its feet however hard (or brakes in the air). */
  feet?: boolean;
  /** Doesn't fall at all: floats where it was let go and drifts home. */
  floats?: boolean;
  /** Flies in slow motion. */
  slow?: boolean;
  /** Stops on an invisible step in the air and walks down. */
  stepsDown?: boolean;
  /** Keeps sleeping through everything. */
  sleeps?: boolean;
  /** The `resist` emote makes it slip out of the hand: gone at `escapes` seconds into it, it pops up at home. */
  escapes?: number;
}

/** A favourite spot on the page and what it does there. */
export type Place = 'guestbook' | 'buttons' | 'peek' | 'title' | 'hang' | 'chip' | 'doorman' | 'news' | 'chair' | 'hover' | 'wander';

export interface BodyTemper {
  stretch: StretchTemper;
  carry: CarryTemper;
  place: Place;
  /** What it does at its spot: sits with the legs over the edge, stands, lies, or walks back and forth. */
  placeHow: 'sit' | 'stand' | 'lie' | 'walk';
  /** Played now and then at its spot. */
  placeEmote?: EmoteId;
}

/** Springs by the number of overshoots they make (stiffness 300). */
const S = {
  one: { stiffness: 300, damping: 15.6 },
  two: { stiffness: 300, damping: 8.7 },
  three: { stiffness: 300, damping: 6 },
  four: { stiffness: 300, damping: 4.2 },
  jelly: { stiffness: 300, damping: 3.1 },
  lazy: { stiffness: 60, damping: 15.5 },
  gum: { stiffness: 40, damping: 12.6 },
  old: { stiffness: 80, damping: 18 },
  slowmo: { stiffness: 48, damping: 3.5 },
  airy: { stiffness: 200, damping: 10 },
} as const;

const B: Record<string, BodyTemper> = {
  calm: {
    stretch: { follow: 0.2, max: 2.2, back: S.two, release: 'nod', snap: 'stretch' },
    carry: { dangle: 'loose', resist: null, land: 'nod' },
    place: 'guestbook',
    placeHow: 'sit',
  },
  energetic: {
    stretch: { follow: 0.3, max: 2.4, back: S.four, during: 'hop', release: 'spin', snap: 'hop' },
    carry: { dangle: 'run', resist: 'kick', land: 'hop', feet: true },
    place: 'buttons',
    placeHow: 'walk',
    placeEmote: 'hop',
  },
  nervous: {
    stretch: { follow: 0.1, max: 1.8, back: S.one, during: 'shiver', release: 'shiver', snap: 'shiver' },
    carry: { dangle: 'curl', resist: 'shiver', land: 'shiver' },
    place: 'peek',
    placeHow: 'stand',
  },
  confident: {
    stretch: { follow: 0, max: 2.0, back: S.one, release: 'shrug', snap: 'stretch' },
    carry: { dangle: 'crossed', resist: null, land: 'shrug', feet: true },
    place: 'title',
    placeHow: 'stand',
    placeEmote: 'shrug',
  },
  funny: {
    stretch: { follow: 0.4, max: 2.8, back: S.jelly, release: 'wiggle', snap: 'hop' },
    carry: { dangle: 'airplane', resist: 'kick', land: 'wiggle' },
    place: 'hang',
    placeHow: 'stand',
    placeEmote: 'wiggle',
  },
  sleepy: {
    stretch: { follow: 1, max: 2.2, back: S.lazy, release: 'nodOff', snap: 'goodNight' },
    carry: { dangle: 'limp', resist: null, land: 'goodNight', sleeps: true },
    place: 'guestbook',
    placeHow: 'lie',
  },
  drained: {
    stretch: { follow: 0.7, max: 3, back: S.gum, release: 'rubFace', snap: 'faceDesk' },
    carry: { dangle: 'limp', resist: null, land: 'faceDesk' },
    place: 'chip',
    placeHow: 'sit',
    placeEmote: 'rubFace',
  },
  sleepwalker: {
    stretch: { follow: 1, walks: true, max: 2.2, back: S.two, release: 'greetWardrobe', snap: 'straightenPicture' },
    carry: { dangle: 'walk', resist: null, land: 'greetWardrobe', feet: true },
    place: 'buttons',
    placeHow: 'walk',
  },
  tragic: {
    stretch: { follow: 0.3, max: 2.0, back: S.three, release: 'heartbreak', snap: 'faint' },
    carry: { dangle: 'heaven', resist: 'whyMe', land: 'faint', lieUntilStroked: true },
    place: 'guestbook',
    placeHow: 'sit',
    placeEmote: 'wipeTear',
  },
  butler: {
    stretch: { follow: 0, max: 2.0, back: 'critical', noRecoil: true, release: 'dustSpeck', snap: 'disapprove' },
    carry: { dangle: 'still', resist: 'fixCuff', land: 'dustSpeck', feet: true },
    place: 'doorman',
    placeHow: 'stand',
    placeEmote: 'fixCuff',
  },
  diva: {
    stretch: { follow: 0.2, max: 2.2, back: S.two, release: 'hairFlip', snap: 'checkWatched' },
    carry: { dangle: 'pose', resist: 'checkWatched', land: 'hairFlip', feet: true },
    place: 'news',
    placeHow: 'stand',
    placeEmote: 'paparazzi',
  },
  mime: {
    stretch: { follow: 0.5, max: 2.2, back: S.two, release: 'tipHat', snap: 'hop' },
    carry: { dangle: 'rope', resist: 'invisibleWall', land: 'tipHat', stepsDown: true },
    place: 'chair',
    placeHow: 'sit',
  },
  slowmo: {
    stretch: { follow: 0.2, max: 2.2, back: S.slowmo, lag: 0.5, release: 'slowGasp', snap: 'slowJump' },
    carry: { dangle: 'loose', resist: null, land: 'slowGasp', slow: true },
    place: 'buttons',
    placeHow: 'walk',
  },
  student: {
    stretch: { follow: 0, max: 2.2, back: 'stepped', release: 'glitch', snap: 'loading' },
    carry: { dangle: 'still', resist: null, land: 'glitch', feet: true },
    place: 'chip',
    placeHow: 'stand',
    placeEmote: 'loading',
  },
  counter: {
    stretch: { follow: 0.2, max: 2.2, back: S.three, count: true, release: 'mentalMath', snap: 'countdown' },
    carry: { dangle: 'loose', resist: 'countdown', land: 'countdown' },
    place: 'buttons',
    placeHow: 'walk',
  },
  voidSpirit: {
    stretch: { follow: 0.3, max: 3.5, back: S.airy, fade: true, ring: true, snap: 'dissolve' },
    carry: { dangle: 'loose', resist: null, land: 'ripple', floats: true },
    place: 'hover',
    placeHow: 'stand',
  },
  fidget: {
    stretch: { follow: 0.3, max: 2.2, back: S.three, release: 'lookThere', snap: 'forgotWhy' },
    carry: { dangle: 'kick', resist: 'kick', land: 'lookThere', feet: true },
    place: 'wander',
    placeHow: 'stand',
    placeEmote: 'lookThere',
  },
  cereteel: {
    stretch: { follow: 0.1, max: 2.0, back: S.two, release: 'selfApplause', snap: 'poof' },
    carry: { dangle: 'crossed', resist: 'poof', escapes: 0.6, land: 'selfApplause' },
    place: 'title',
    placeHow: 'sit',
    placeEmote: 'crown',
  },
  grandpa: {
    stretch: { follow: 0.2, max: 1.8, back: S.old, release: 'backAche', snap: 'cough' },
    carry: { dangle: 'loose', resist: 'inMyDay', land: 'backAche' },
    place: 'guestbook',
    placeHow: 'sit',
    placeEmote: 'cough',
  },
  tsundere: {
    stretch: { follow: 0.15, max: 1.7, back: S.one, release: 'hmph', snap: 'baka' },
    carry: { dangle: 'crossed', resist: 'baka', land: 'hmph', feet: true },
    place: 'chip',
    placeHow: 'stand',
    placeEmote: 'huff',
  },
};

export const HOME_BODIES: Readonly<Record<string, BodyTemper>> = B;

export function bodyTemper(profileId: string): BodyTemper {
  return B[profileId] ?? B.calm!;
}
