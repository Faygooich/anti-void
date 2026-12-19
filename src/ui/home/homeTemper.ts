import type { EmoteId } from '../../types/character';

/*
 * How each temperament behaves on the home screen: where it likes to be touched, what annoys it,
 * how it waits, sleeps, leaves and comes back, and what it does when it thinks nobody is looking.
 * Only movement and little effects — no words. Emotes that don't exist yet (a hand pressed to the
 * chest, a peek from behind the edge…) are stood in for by the nearest existing one.
 */

/** Body zones a poke or a stroke can land on. */
export type Zone = 'head' | 'torso' | 'arms' | 'legs' | 'tail';

/** One reaction: emotes played one after another, plus optional effects. */
export interface Act {
  emotes?: EmoteId[];
  /** A digit or sign rising over the head. */
  glyph?: string;
  /** A ripple around the Матия. */
  ring?: boolean;
  /** Seconds of stillness: the nervous twitching stops. */
  calm?: number;
  /** Seconds of jitter (dizzy after spinning). */
  wobble?: number;
  /** Runs out of the frame and back. */
  lap?: boolean;
  /** Hides behind the edge of the frame, peeks and comes back. */
  flee?: boolean;
  /** Stays in its last looping emote until the next touch. */
  hold?: boolean;
}

/**
 * How a sulk ends: by itself after `after` seconds, or by a stroke / a high five / taps in rhythm /
 * slow taps, or by `count` pokes (each but the last answered with `poke`: Цундере stamps, then gives in).
 */
export type MakeUp =
  | { by: 'time'; after: number; then?: EmoteId }
  | { by: 'pokes'; count: number; poke?: EmoteId; then?: EmoteId }
  | { by: 'stroke' | 'highFive' | 'rhythm' | 'slowPokes'; then?: EmoteId }
  | { by: 'never' };

export interface TouchTemper {
  /** Where it likes being touched, and how (a stroke, a poke, or pokes in rhythm). */
  loves: { zones: Zone[]; gesture: 'stroke' | 'poke' | 'rhythm'; act: Act };
  hates: { zones: Zone[]; act: Act };
  /** Sixth poke in a row. */
  annoyed: Act;
  /** Tenth poke in a row, then the sulk. */
  finale: Act;
  makeUp: MakeUp;
  /** Instead of sulking: 15 s of this (the energetic one just gets wilder). */
  noSulk?: 'hyper' | 'sleep' | 'forget';
  /** The butler never turns away; he dusts where he was poked instead. */
  sulkAct?: Act;
  /** Every poke also shows this (the counter counts them, the spirit ripples). */
  onPoke?: 'count' | 'ring';
  /** Reacts to everything a second late. */
  delay?: number;
}

export type LeaveHow = 'walk' | 'run' | 'backward' | 'hop' | 'slow' | 'sink' | 'thin' | 'stay';
export type ComeHow = 'walk' | 'run' | 'backward' | 'peek' | 'slow' | 'rise' | 'condense';

export interface IdleTemper {
  /** Multiplies every threshold of the idle ladder (0.5 = falls asleep twice as soon); null = never sleeps. */
  tempo: number;
  /** At 30 s: played every few seconds. */
  impatient: Act;
  /** At 60 s. `emotes` loop or repeat; `still` freezes into a statue; `opacity` fades; `turnAway` shows the back. */
  sleep: { emotes?: EmoteId[]; zzz: boolean; still?: boolean; opacity?: number; turnAway?: boolean; slow?: number; awake?: boolean };
  /** At 3 min. `stay` keeps it on stage doing `stayAct`. */
  leave: { how: LeaveHow; first?: EmoteId };
  stayAct?: Act;
  back: { how: ComeHow; otherSide?: boolean; emote?: EmoteId };
  wake: { emote?: EmoteId; /** Moves needed to wake up (the sleepyhead needs three). */ needs?: number };
  /** Unwatched for a while: what it is up to, and how it covers up when caught. */
  caught: {
    doing: { emote?: EmoteId; /** Real speed of an otherwise slow-motion Матия. */ timeScale?: number; /** Without its manner (the spirit stands on the floor). */ plain?: boolean; lap?: boolean };
    cover?: EmoteId;
  };
}

export interface HomeTemper {
  greet: EmoteId;
  touch: TouchTemper;
  idle: IdleTemper;
  /** How it looks at the cursor: whole body, head only, a second late, too exactly, or overshooting. */
  gaze: 'normal' | 'headOnly' | 'late' | 'exact' | 'jumpy';
  /** A high five: a formal nod, a palm on the glass, a hand through, nothing at all… */
  highFive?: { skip?: boolean; emote?: EmoteId; ring?: boolean };
}

const T: Record<string, HomeTemper> = {
  calm: {
    greet: 'wave',
    gaze: 'normal',
    touch: {
      loves: { zones: ['head'], gesture: 'stroke', act: { emotes: ['nod'] } },
      hates: { zones: ['tail'], act: { emotes: ['shrug'] } },
      annoyed: { emotes: ['nod'] },
      finale: { emotes: ['nodOff'] },
      makeUp: { by: 'time', after: 8 },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['shrug'] },
      sleep: { emotes: ['nodOff'], zzz: true },
      leave: { how: 'walk' },
      back: { how: 'walk', emote: 'wave' },
      wake: { emote: 'stretch' },
      caught: { doing: { emote: 'taiChi' }, cover: 'nod' },
    },
  },
  energetic: {
    greet: 'hop',
    gaze: 'jumpy',
    touch: {
      loves: { zones: ['torso'], gesture: 'poke', act: { emotes: ['hop', 'hop', 'hop'] } },
      hates: { zones: ['legs'], act: { emotes: ['hop'] } },
      annoyed: { emotes: ['spin'] },
      finale: { emotes: ['spin', 'spin', 'spin'], wobble: 2 },
      makeUp: { by: 'never' },
      noSulk: 'hyper',
    },
    idle: {
      tempo: 1.5,
      impatient: { emotes: ['hop'] },
      sleep: { emotes: ['goodNight'], zzz: true },
      leave: { how: 'run' },
      back: { how: 'run', emote: 'spin' },
      wake: { emote: 'hop' },
      caught: { doing: { lap: true }, cover: 'wiggle' },
    },
  },
  nervous: {
    greet: 'nod',
    gaze: 'jumpy',
    touch: {
      loves: { zones: ['torso'], gesture: 'stroke', act: { calm: 10 } },
      hates: { zones: ['head'], act: { emotes: ['shiver', 'shiver'] } },
      annoyed: { emotes: ['shrug'] },
      finale: { flee: true },
      makeUp: { by: 'stroke', then: 'nod' },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['shiver'] },
      sleep: { emotes: ['nodOff', 'shiver'], zzz: true },
      leave: { how: 'backward' },
      back: { how: 'peek' },
      wake: { emote: 'shiver' },
      caught: { doing: { emote: 'wave' }, cover: 'shrug' },
    },
  },
  confident: {
    greet: 'wave',
    gaze: 'normal',
    touch: {
      loves: { zones: ['arms'], gesture: 'poke', act: { emotes: ['wave'] } },
      hates: { zones: ['head'], act: { emotes: ['hairFlip'] } },
      annoyed: { emotes: ['shrug'] },
      finale: { emotes: ['shrug'] },
      makeUp: { by: 'highFive', then: 'wave' },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['shrug'] },
      sleep: { emotes: ['nodOff'], zzz: true },
      leave: { how: 'walk' },
      back: { how: 'walk', emote: 'wave' },
      wake: { emote: 'shrug' },
      caught: { doing: { emote: 'hairFlip' }, cover: 'shrug' },
    },
  },
  funny: {
    greet: 'wiggle',
    gaze: 'jumpy',
    touch: {
      loves: { zones: ['tail'], gesture: 'poke', act: { emotes: ['wiggle'] } },
      hates: { zones: ['head'], act: { emotes: ['shrug', 'wiggle'] } },
      annoyed: { emotes: ['spin', 'hop'] },
      finale: { emotes: ['faint', 'wiggle'] },
      makeUp: { by: 'never' },
      noSulk: 'forget',
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['wiggle'] },
      sleep: { emotes: ['goodNight'], zzz: true },
      leave: { how: 'hop' },
      back: { how: 'backward', emote: 'wiggle' },
      wake: { emote: 'wiggle' },
      caught: { doing: { emote: 'faint' }, cover: 'wiggle' },
    },
  },
  sleepy: {
    greet: 'perfectYawn',
    gaze: 'late',
    touch: {
      loves: { zones: ['head'], gesture: 'stroke', act: { emotes: ['goodNight'], hold: true } },
      hates: { zones: ['legs'], act: { emotes: ['shiver'] } },
      annoyed: { emotes: ['perfectYawn'] },
      finale: { emotes: ['shush'] },
      makeUp: { by: 'never' },
      noSulk: 'sleep',
    },
    idle: {
      tempo: 0.5,
      impatient: { emotes: ['perfectYawn'] },
      sleep: { emotes: ['goodNight'], zzz: true },
      leave: { how: 'stay' },
      stayAct: { emotes: ['goodNight'], glyph: 'z' },
      back: { how: 'walk' },
      wake: { emote: 'bigStretch', needs: 3 },
      caught: { doing: { emote: 'goodNight' } },
    },
  },
  drained: {
    greet: 'rubFace',
    gaze: 'late',
    touch: {
      loves: { zones: ['torso'], gesture: 'stroke', act: { emotes: ['neckRoll'] } },
      hates: { zones: ['head'], act: { emotes: ['rubFace'] } },
      annoyed: { emotes: ['fiveMoreMinutes'] },
      finale: { emotes: ['faceDesk'], hold: true },
      makeUp: { by: 'stroke', then: 'neckRoll' },
    },
    idle: {
      tempo: 0.7,
      impatient: { emotes: ['rubFace'] },
      sleep: { emotes: ['faceDesk'], zzz: true },
      leave: { how: 'slow' },
      back: { how: 'slow', emote: 'fiveMoreMinutes' },
      wake: { emote: 'fiveMoreMinutes' },
      caught: { doing: { emote: 'fridayDance' }, cover: 'rubFace' },
    },
  },
  sleepwalker: {
    greet: 'greetWardrobe',
    gaze: 'late',
    touch: {
      loves: { zones: ['arms'], gesture: 'poke', act: { emotes: ['greetWardrobe'] } },
      hates: { zones: ['head'], act: { emotes: ['sweep'], hold: true } },
      annoyed: { emotes: ['straightenPicture'] },
      finale: { emotes: ['shiver', 'nodOff'] },
      makeUp: { by: 'never' },
      noSulk: 'forget',
    },
    idle: {
      tempo: 0.7,
      impatient: { emotes: ['sweep'] },
      sleep: { emotes: ['waterPlants', 'openFridge'], zzz: false },
      leave: { how: 'walk' },
      back: { how: 'walk', otherSide: true },
      wake: {},
      caught: { doing: { emote: 'openFridge' } },
    },
    highFive: { emote: 'greetWardrobe' },
  },
  tragic: {
    greet: 'wipeTear',
    gaze: 'normal',
    touch: {
      loves: { zones: ['head'], gesture: 'stroke', act: { emotes: ['wipeTear'] } },
      hates: { zones: ['torso', 'arms', 'legs', 'tail'], act: { emotes: ['whyMe'] } },
      annoyed: { emotes: ['soliloquy'] },
      finale: { emotes: ['faint'] },
      makeUp: { by: 'stroke', then: 'heartbreak' },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['wipeTear'] },
      sleep: { emotes: ['goodNight'], zzz: true },
      leave: { how: 'slow', first: 'whyMe' },
      back: { how: 'run', emote: 'stretch' },
      wake: { emote: 'whyMe' },
      caught: { doing: { emote: 'soliloquy' }, cover: 'wipeTear' },
    },
  },
  butler: {
    greet: 'announceGuest',
    gaze: 'headOnly',
    touch: {
      loves: { zones: ['torso'], gesture: 'stroke', act: { emotes: ['fixCuff'] } },
      hates: { zones: ['head'], act: { emotes: ['disapprove'] } },
      annoyed: { emotes: ['disapprove'] },
      finale: { emotes: ['announceGuest', 'disapprove'] },
      makeUp: { by: 'time', after: 15, then: 'nod' },
      sulkAct: { emotes: ['dustSpeck'] },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['fixCuff'] },
      sleep: { emotes: ['pourTea'], zzz: false, awake: true },
      leave: { how: 'stay' },
      stayAct: { emotes: ['dustSpeck'] },
      back: { how: 'walk', emote: 'nod' },
      wake: { emote: 'nod' },
      caught: { doing: { emote: 'pourTea' }, cover: 'fixCuff' },
    },
    highFive: { emote: 'nod' },
  },
  diva: {
    greet: 'airKiss',
    gaze: 'normal',
    touch: {
      loves: { zones: ['head'], gesture: 'stroke', act: { emotes: ['hairFlip'] } },
      hates: { zones: ['legs'], act: { emotes: ['checkWatched'] } },
      annoyed: { emotes: ['airKiss'] },
      finale: { emotes: ['autograph'] },
      makeUp: { by: 'slowPokes', then: 'paparazzi' },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['checkWatched'] },
      sleep: { zzz: false, turnAway: true, awake: true },
      leave: { how: 'walk' },
      back: { how: 'walk', emote: 'paparazzi' },
      wake: { emote: 'airKiss' },
      caught: { doing: { emote: 'airKiss' }, cover: 'checkWatched' },
    },
  },
  mime: {
    greet: 'tipHat',
    gaze: 'exact',
    touch: {
      loves: { zones: ['arms'], gesture: 'poke', act: { emotes: ['tipHat'] } },
      hates: { zones: ['head'], act: { emotes: ['invisibleWall'] } },
      annoyed: { emotes: ['balloon'] },
      finale: { emotes: ['mimeBox'] },
      makeUp: { by: 'time', after: 12, then: 'tipHat' },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: [] },
      sleep: { zzz: false, still: true, awake: true },
      leave: { how: 'sink' },
      back: { how: 'rise', emote: 'tipHat' },
      wake: {},
      caught: { doing: { emote: 'slowScratch', timeScale: 3 } },
    },
    highFive: { emote: 'invisibleWall' },
  },
  slowmo: {
    greet: 'lateWave',
    gaze: 'late',
    touch: {
      loves: { zones: ['torso'], gesture: 'poke', act: { emotes: ['taiChi'] } },
      hates: { zones: ['head'], act: { emotes: ['slowGasp'] } },
      annoyed: { emotes: ['slowGasp'] },
      finale: { emotes: ['slowJump', 'slowGasp'] },
      makeUp: { by: 'time', after: 10, then: 'lateWave' },
      delay: 1,
    },
    idle: {
      tempo: 2,
      impatient: { emotes: ['taiChi'] },
      sleep: { emotes: ['goodNight'], zzz: true, slow: 0.5 },
      leave: { how: 'slow' },
      back: { how: 'slow', emote: 'lateWave' },
      wake: { emote: 'slowScratch' },
      caught: { doing: { timeScale: 2.6 } },
    },
  },
  student: {
    greet: 'tooFriendly',
    gaze: 'exact',
    touch: {
      loves: { zones: ['arms'], gesture: 'poke', act: { emotes: ['tooFriendly'] } },
      hates: { zones: ['head'], act: { emotes: ['loading'] } },
      annoyed: { emotes: ['laughX3'] },
      finale: { emotes: ['glitch'] },
      makeUp: { by: 'time', after: 15, then: 'tooFriendly' },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['tooFriendly'] },
      sleep: { emotes: ['loading'], zzz: false, awake: true },
      leave: { how: 'stay' },
      stayAct: { emotes: ['glitch'] },
      back: { how: 'walk', emote: 'glitch' },
      wake: { emote: 'glitch' },
      caught: { doing: { emote: 'loading' }, cover: 'tooFriendly' },
    },
  },
  counter: {
    greet: 'countHeads',
    gaze: 'exact',
    touch: {
      loves: { zones: ['head', 'torso', 'arms', 'legs', 'tail'], gesture: 'rhythm', act: { emotes: ['tapFoot'] } },
      hates: { zones: [], act: { emotes: ['mentalMath'] } },
      annoyed: { emotes: ['mentalMath'] },
      finale: { emotes: ['countdown', 'mindPalace'] },
      makeUp: { by: 'rhythm', then: 'tapFoot' },
      onPoke: 'count',
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['tapFoot'] },
      sleep: { emotes: ['nodOff'], zzz: true },
      leave: { how: 'walk', first: 'countdown' },
      back: { how: 'walk', emote: 'countHeads' },
      wake: { emote: 'countdown' },
      caught: { doing: { emote: 'mentalMath' }, cover: 'tapFoot' },
    },
  },
  voidSpirit: {
    greet: 'welcome',
    gaze: 'late',
    touch: {
      loves: { zones: ['head', 'torso'], gesture: 'stroke', act: { ring: true } },
      hates: { zones: [], act: { ring: true } },
      annoyed: { emotes: ['ripple'] },
      finale: { emotes: ['dive'] },
      makeUp: { by: 'time', after: 10, then: 'somersault' },
      onPoke: 'ring',
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['somersault'] },
      sleep: { zzz: true, opacity: 0.45 },
      leave: { how: 'thin' },
      back: { how: 'condense', emote: 'ripple' },
      wake: { emote: 'ripple' },
      caught: { doing: { plain: true } },
    },
    highFive: { ring: true },
  },
  cereteel: {
    greet: 'beckon',
    gaze: 'headOnly',
    touch: {
      // A trickster: every poke is a chance to vanish and pop back, teasing; never sulks, only gets wilder.
      loves: { zones: ['head', 'torso', 'arms', 'legs', 'tail'], gesture: 'poke', act: { emotes: ['poof'] } },
      hates: { zones: [], act: { emotes: ['poof'] } },
      annoyed: { emotes: ['beckon'] },
      finale: { emotes: ['poof', 'selfApplause'] },
      makeUp: { by: 'time', after: 3, then: 'selfApplause' },
      noSulk: 'hyper',
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['coinFlip'] },
      sleep: { zzz: true, opacity: 0.55 },
      leave: { how: 'thin', first: 'poof' },
      back: { how: 'condense', emote: 'poof' },
      wake: { emote: 'crown' },
      caught: { doing: { emote: 'coinFlip' }, cover: 'crown' },
    },
    highFive: { emote: 'selfApplause' },
  },
  fidget: {
    greet: 'lookThere',
    gaze: 'jumpy',
    touch: {
      loves: { zones: ['torso'], gesture: 'poke', act: { emotes: ['twirl'] } },
      hates: { zones: ['head'], act: { emotes: ['lookThere'] } },
      annoyed: { emotes: ['startStop'] },
      finale: { lap: true, emotes: ['forgotWhy'] },
      makeUp: { by: 'time', after: 5, then: 'forgotWhy' },
    },
    idle: {
      tempo: 1.5,
      impatient: { emotes: ['shuffleFeet', 'startStop'] },
      sleep: { emotes: ['shuffleFeet'], zzz: false, awake: true },
      leave: { how: 'run' },
      back: { how: 'run', emote: 'forgotWhy' },
      wake: { emote: 'lookThere' },
      caught: { doing: { plain: true } },
    },
  },
  grandpa: {
    greet: 'inMyDay',
    gaze: 'late',
    touch: {
      loves: { zones: ['torso'], gesture: 'stroke', act: { emotes: ['stretch'] } },
      hates: { zones: ['head'], act: { emotes: ['pardon'] } },
      annoyed: { emotes: ['inMyDay'] },
      finale: { emotes: ['radioExercise'] },
      makeUp: { by: 'stroke', then: 'nod' },
    },
    idle: {
      tempo: 0.8,
      impatient: { emotes: ['cough', 'inMyDay'] },
      sleep: { emotes: ['nodOff'], zzz: true },
      leave: { how: 'slow' },
      back: { how: 'slow', emote: 'pardon' },
      wake: { emote: 'pardon' },
      caught: { doing: { emote: 'radioExercise' }, cover: 'backAche' },
    },
  },
  tsundere: {
    // Not that she is glad to see you. Her back to you when she sulks, a stamp at each poke, and
    // on the third she gives in and waves.
    greet: 'hmph',
    gaze: 'headOnly',
    touch: {
      loves: { zones: ['head'], gesture: 'stroke', act: { emotes: ['flustered'] } },
      hates: { zones: ['legs'], act: { emotes: ['baka'] } },
      annoyed: { emotes: ['hmph'] },
      finale: { emotes: ['baka'] },
      makeUp: { by: 'pokes', count: 3, poke: 'hmph', then: 'wave' },
    },
    idle: {
      tempo: 1,
      impatient: { emotes: ['huff', 'fixBangs'] },
      sleep: { emotes: ['nodOff'], zzz: true, turnAway: true },
      leave: { how: 'walk', first: 'hmph' },
      back: { how: 'peek', emote: 'huff' },
      wake: { emote: 'flustered' },
      caught: { doing: { emote: 'wave' }, cover: 'hmph' },
    },
    highFive: { emote: 'flustered' },
  },
};

export const HOME_TEMPERS: Readonly<Record<string, HomeTemper>> = T;

/**
 * The table row for a temperament. A home-made one (from a `.subspace`) borrows the calm row but
 * plays its own emotes.
 */
export function homeTemper(profileId: string, ownEmotes: EmoteId[]): HomeTemper {
  const row = T[profileId];
  if (row) return row;
  const pick = (i: number): EmoteId => ownEmotes[i % Math.max(1, ownEmotes.length)] ?? 'wave';
  const calm = T.calm!;
  return {
    ...calm,
    greet: pick(0),
    touch: { ...calm.touch, loves: { ...calm.touch.loves, act: { emotes: [pick(1)] } }, annoyed: { emotes: [pick(2)] }, finale: { emotes: [pick(3)] } },
  };
}
