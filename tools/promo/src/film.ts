import type { Activity, EmoteId } from '../../../src/types/character';
import type { AmbienceFog, AmbienceLight, AmbienceParticles } from '../../../src/types/subspace';

/**
 * A promo film as data: the track, the rooms and players it uses, and a list of scenes from the
 * scene library (scenes.ts), each placed on the track's own timing (seconds, usually from beats or
 * measured hits of the analysed track). films/<name>.ts exports `film((t) => ({ ... }))`.
 */

export type V3 = readonly [number, number, number];

/** A camera move: positions and look-at points on smooth curves, the field of view from → to. */
export interface Cam {
  pos: readonly V3[];
  look: readonly V3[];
  fov?: readonly [number, number];
  ease?: 'inOut' | 'out' | 'in' | 'linear' | 'settle';
}

/** A Матия in a scene: a player's active Матия (or the room file's own: 'room'), where it stands. */
export interface ActorSpec {
  player: string;
  at: readonly [number, number];
  /** Walks to `to` between the two moments (seconds of the film). */
  walk?: { to: readonly [number, number]; from: number; until: number; run?: boolean };
  /** Walks in place (paper stages): the gait shows without the Матия leaving the spot. */
  treadmill?: boolean;
  /** Busy the whole scene with the temperament's own loop: 'build' (the editor), 'write', 'read' (the guestbook), 'type' (the chat). */
  activity?: Activity;
}

/** [seconds of the film, actor index, emote id] */
export type EmoteCue = readonly [number, number, EmoteId];

/** [seconds of the film, sound name (see SOUNDS in lib/mix.mjs), volume] */
export type SoundCue = readonly [number, string, number?];

/** Hand-drawn 2D graphics over a scene, in 1080×1920 coordinates. */
export type Overlay =
  /** Text written on by the pen, starting at `at` (heading font: Buccaneer). */
  | { type: 'write'; text: string; at: number; y: number; size?: number; body?: boolean; color?: string; x?: number }
  /** An ink pill (the template's main button) or a paper one, popping in at `at`. */
  | { type: 'pill'; text: string; at: number; y: number; size?: number; ink?: boolean; until?: number }
  /** The interface's hand-drawn card outline, drawn on by the pen from `at` (instant if `at` is before the scene). */
  | { type: 'card'; at: number; x: number; y: number; w: number; h: number; radius?: number }
  /** The game's first-person dot in the middle of the screen (layout.css .crosshair), pressed in at each of `clicks`. */
  | { type: 'crosshair'; at: number; until?: number; clicks?: readonly number[] };

/**
 * The game's ambience effects (game/ambience, as the rules' actions play them for one player):
 * 'clear' takes the room's own air away (no fog, full light, no particles, lamps off), 'room'
 * brings it back over `fade` seconds, 'lamps' switches the room's own lamps (the ones its author left on).
 */
export type AirCue =
  | { kind: 'clear' }
  | { kind: 'room'; fade: number }
  | { kind: 'lamps'; mode: 'on' | 'off' }
  /** The «Атмосфера» action of a rule: fog, light and particles changed over `fade` seconds (left out = as they are). */
  | { kind: 'ambience'; fade: number; fog?: AmbienceFog; light?: AmbienceLight; particles?: AmbienceParticles }
  | { kind: 'flash'; color: string; seconds: number; strength: number }
  | { kind: 'lightning'; strikes: number }
  | { kind: 'shake'; strength: number; seconds: number }
  /** A rule's «Сменить спрайт»: the object's picture becomes `assetId` (one of the room file's pictures). */
  | { kind: 'sprite'; objectId: string; assetId: string };

export type Transition = 'cut' | 'ink' | 'pixel';

interface Base {
  /** Seconds of the film. */
  from: number;
  to: number;
  /** How this scene comes in over the previous one. */
  in?: Transition;
  /** The room's «Название @id» in a pill at the bottom; `tagUntil` hides it early (seconds). */
  tag?: string;
  tagUntil?: number;
  /** Lands with a little punch-in (the quick cuts on hits). */
  punch?: boolean;
  /**
   * A 2D camera over the scene's frames (motion design for live interface shots): keyframes
   * [seconds, x, y, scale], the point (x, y) of the 1080×1920 frame shown in the middle at that
   * scale, sine-eased between them; the picture always covers the frame.
   */
  view?: readonly (readonly [number, number, number, number])[];
  overlay?: Overlay[];
  sfx?: SoundCue[];
}

export type Scene =
  | (Base & {
      kind: 'assemble';
      player: string;
      /** When each group of parts appears (seconds), legs → torso → arms → head (→ hat/tail if the Матия has them). */
      parts: number[];
      cam?: Cam;
      emotes?: EmoteCue[];
    })
  | (Base & {
      kind: 'temper';
      player: string;
      /** [temperament id from src/content/anim/profiles.json, its Russian name, from (seconds)] */
      tempers: readonly (readonly [string, string, number])[];
      cam?: Cam;
    })
  | (Base & {
      kind: 'room';
      room: string;
      cam: Cam;
      actors?: ActorSpec[];
      emotes?: EmoteCue[];
      /** Objects taken out and built back in with the game's appear animation: ids per moment. */
      build?: readonly (readonly [number, readonly string[]])[];
      /** Seconds of the room running before the first frame (walls fade, lamps and particles settle). */
      warmup?: number;
      /** The room's air played with the game's own effects, [seconds, cue]; cues at or before `from` are set before the first frame. */
      air?: readonly (readonly [number, AirCue])[];
    })
  | (Base & {
      kind: 'stage';
      cam: Cam;
      actors: ActorSpec[];
      emotes?: EmoteCue[];
    })
  | (Base & {
      kind: 'drawing';
      /** Asset id of the picture that comes out from under the brush. */
      image: string;
      title?: string;
      credit?: string;
    })
  | (Base & {
      kind: 'stickers';
      /** Whose profile card: a player nick (its avatar portrait and Матия name are used). */
      player: string;
      name: string;
      /** Asset id of the avatar picture at the top of the card. */
      avatar?: string;
      stickers: readonly string[];
      title?: string;
    })
  | (Base & {
      kind: 'live';
      /** A script of lib/live.mjs played in the real game: 'editor' | 'guestbook'. */
      script: 'editor' | 'guestbook' | 'transform' | 'keys' | 'profile' | 'drawing' | 'matia' | 'placePicture' | 'home';
      room: string;
      /** The Матия the live player plays as (a player nick, or 'room' for the room file's own). */
      as?: string;
      params: LiveParams;
    });

export type LiveParams =
  | {
      /** Opens the editor on object `object` at `open`, grows its «Размер» from → to over [growFrom, growTo], presses «Дублировать» at `duplicate`. */
      open: number;
      object: string;
      scale?: readonly [number, number];
      growFrom?: number;
      growTo?: number;
      duplicate?: number;
      wave?: number;
    }
  | {
      /** «Трансформация» with the real keys and mouse (lib/live.mjs transform): drags are [from, to, dx, dy] (seconds, CSS px). */
      object: string;
      move?: readonly [number, number, number, number];
      rotate?: readonly [number, number, number, number];
      size?: readonly [number, number, number, number];
      full?: number;
      pick?: readonly string[];
      pickAt?: number;
      group?: number;
      groupMove?: readonly [number, number, number, number];
      undo?: number;
      /** Mouse-wheel steps before the first frame (negative = closer). */
      zoom?: number;
      /** When «Трансформация» is switched on (default: before the first frame). */
      toolAt?: number;
    }
  | {
      /** A player's profile window (lib/live.mjs profile): `open` (default before the first frame), wheel `scroll: [from, to, px]`. */
      user: string;
      open?: number;
      scroll?: readonly [number, number, number];
      /** Flicks of the wheel instead: [from, to, scroll top to reach, scroll top it starts at], each slowing down. */
      flicks?: readonly (readonly [number, number, number, number?])[];
    }
  | {
      /** The drawing editor over the whole screen (lib/live.mjs drawing): [from, to, step] - a tool by its label, a palette swatch, a stroke through points (0..1), a click. */
      steps: readonly (readonly [number, number, { tool?: string; swatch?: number; bigger?: number; picture?: string; more?: boolean; button?: string; corner?: readonly [string, number, number]; drag?: readonly [number, number]; ease?: 'inOut' | 'out' | 'back'; path?: readonly (readonly [number, number])[]; click?: readonly [number, number] }])[];
    }
  | {
      /** The Матия editor with a player's Матия, headwear off (lib/live.mjs matia): `part` opened, the switch `toggle` pressed `at`. */
      user?: string;
      /** A room key of the film whose .subspace file carries the Матия (instead of `user`). */
      fromRoom?: string;
      part?: string;
      toggle?: string;
      at: number;
    }
  | {
      /** A picture placed by hand in the drawing editor (lib/live.mjs placePicture). */
      picture: string;
      start: readonly [number, number, number];
      move: readonly [number, number];
      size: readonly [number, number];
      done: number;
      glide?: number;
    }
  | {
      /** The home screen's live Матия with the drawn cursor (lib/live.mjs home): eyes on the cursor, a part pulled, carried up, a guest. */
      user?: string;
      others?: readonly string[];
      /** A room key of the film whose .subspace file carries the guest Матия. */
      guestFrom?: string;
      look?: readonly [number, number];
      pull?: readonly [number, number, number, number, ('head' | 'arm')?];
      lift?: readonly [number, number, number, number];
      guest?: number;
      glide?: number;
    }
  | {
      /** Keys held: [KeyboardEvent.code, from, to] (seconds). */
      hold: readonly (readonly [string, number, number])[];
      /** Chat lines said by the live player, [seconds, text]. */
      chat?: readonly (readonly [number, string])[];
    }
  | {
      /** The room guestbook window with these entries of the site's home guestbook ([username, text prefix]), one more at each of `show`. */
      title: string;
      entries: readonly (readonly [string, string])[];
      show: readonly number[];
    };

export interface Room {
  /** A .subspace file (absolute path) or a subspace on the site by its @handle. */
  file?: string;
  handle?: string;
  /** The room's name as players see it, for the live game and tags. */
  name: string;
  /** Its @id on the site. */
  id: string;
}

export interface Film {
  name: string;
  track: {
    /** Absolute path of the audio. */
    file: string;
    /** Where the film starts in the track, seconds (the film's 0). */
    start?: number;
    volume?: number;
  };
  /** Film length, seconds. */
  duration: number;
  rooms: Record<string, Room>;
  /** Players whose active Матии are used (fetched from their public profiles). */
  players: readonly string[];
  /** Sounds of the transitions (cue names, see SOUNDS in lib/mix.mjs): default ink 'whooshLow', pixel 'glitch'. */
  transitionSounds?: { ink?: SoundCue[1]; pixel?: SoundCue[1] };
  /** The pen's sound under written text and drawn cards: default the scratches, null = silent. */
  penSound?: SoundCue[1] | null;
  scenes: Scene[];
}

/** What the analysis of the track (lib/track.mjs) found. */
export interface TrackInfo {
  duration: number;
  bpm: number;
  beat: number;
  phase: number;
  /** Where the music stops (sound under the noise floor), seconds. */
  musicEnd: number;
  onsets: { t: number; s: number }[];
  /** The strongest onsets, in time order. */
  hits: number[];
  loudness: number[];
}

/** Timing helpers handed to a film: everything in seconds of the film (the track's start subtracted). */
export interface Timing {
  info: TrackInfo;
  /** Beat n of the grid. */
  beat(n: number): number;
  /** The measured onset nearest to `t` (snap a cut to the real hit). */
  onset(t: number, min?: number): number;
  /** The i-th strongest hit after `after`. */
  hit(i: number, after?: number): number;
  frame(t: number): number;
}

export function timing(info: TrackInfo, start = 0, fps = 30): Timing {
  return {
    info,
    beat: (n) => info.phase + n * info.beat - start,
    onset(t, min = 1.2) {
      let best = t;
      let d = Infinity;
      for (const o of info.onsets) {
        const dt = Math.abs(o.t - start - t);
        if (o.s >= min && dt < d) {
          d = dt;
          best = o.t - start;
        }
      }
      return best;
    },
    hit: (i, after = 0) => (info.hits.filter((h) => h - start >= after)[i] ?? info.duration) - start,
    frame: (t) => Math.round(t * fps),
  };
}

export const film = (make: (t: Timing) => Film) => make;

/**
 * Builds a film on its track's timing. The film says where in the track it starts (`track.start`),
 * so it is made twice: once to read that, then on a timing shifted by it — every helper of `t`
 * then answers in seconds of the film, as the film's code expects.
 */
export function build(make: (t: Timing) => Film, info: TrackInfo, fps = 30): Film {
  const start = make(timing(info, 0, fps)).track.start ?? 0;
  return make(timing(info, start, fps));
}

/** Six (or any number of) players in an arc around a point, facing +z-wise towards a camera on the -z side. */
export function ring(players: readonly string[], radius = 2.3, from = -70, to = 70, centre: readonly [number, number] = [0, 0]): ActorSpec[] {
  return players.map((player, i) => {
    const a = ((from + ((to - from) * i) / Math.max(1, players.length - 1)) * Math.PI) / 180;
    return { player, at: [centre[0] + Math.sin(a) * radius, centre[1] - Math.cos(a) * radius] as const };
  });
}

/** A group photo: in a row, every other one a step back so they overlap a little. */
export function row(players: readonly string[], spacing = 0.55, stagger = 0.27): ActorSpec[] {
  return players.map((player, i) => ({ player, at: [(i - (players.length - 1) / 2) * spacing, i % 2 ? -stagger : stagger] as const }));
}

export const v = (x: number, y: number, z: number): V3 => [x, y, z];
