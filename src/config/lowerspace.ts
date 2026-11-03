/**
 * «Далёкие земли» in Lowerspace itself: now and then one thing in sight (a piece of the sky, a Матия,
 * a figure far off, a snocube) breaks for a moment, on the walker's own screen only. How often and how
 * long is the stay's dread (DREAD).
 */
export const LOWER_LAG = {
  /** A new jerk of the broken shape every this many seconds (at random between). */
  jerk: [0.06, 0.3],
  /** A Матия or a figure: how strongly each part is smudged and sliced (as at full warp beyond the wall). */
  smear: 0.85,
  /** A snocube stretches along each axis this much either way, and slips this far, metres. */
  stretch: 0.5,
  slip: 0.6,
  /** The sky: how torn the piece is, and how big a piece of the screen it takes (share of its width, height). */
  sky: 0.9,
  skyPiece: { w: [0.3, 0.6], h: [0.3, 0.6] },
  /** A snocube or a Матия counts as in sight only this close, metres. */
  near: 70,
} as const;

/**
 * Lowerspace: the dark shared world under every subspace, reached only by walking out of a room
 * far enough (see `OOB`). Not a subspace: its own server class, its own scene. Decisions: docs/lowerspace/.
 */
export const LOWERSPACE = {
  /** What a client asks for in HELLO: not an @id and not a subspace id, so no link, Blinkie or /goto leads here. */
  room: '~lowerspace',
  /** The id the client sees for this world (never stored, never a row). */
  id: 'lowerspace',
  /** Metres from the room's wall where the void takes the Матия away. */
  transfer: 160,
  /** Out there the void holds her this long in its wildest lag before it takes her down, ms. */
  transferHoldMs: 10_000,
  /** The world reaches this far from its centre either way, metres. */
  world: 5000,
  /** Every subspace leads to its own spot, all of them within this distance of the centre (so people can meet). */
  spawnRadius: 600,
  /** Another Матия is seen (and heard in the chat) this close, metres; once seen, until this far. */
  sight: 150,
  sightLost: 170,
  /** The server lets in someone it took away for this long, ms. */
  passMs: 30_000,
  /** The walk under the drone before the music box, ms (4:13). */
  walkMs: 253_000,
  /** The music box: `Stasis Box.flac`, played once to its end, ms. */
  boxMs: 90_185,
  /** How long the box fades in over the drone, ms. */
  boxFadeMs: 33_000,
  /** Absolute silence before the player is thrown out, ms. */
  silenceMs: 5_000,
  /** The picture cracks for this long at the end of the silence, ms (no sound). */
  crackMs: 500,
  /** The last torn frame hangs on the way down, then fades out, ms. */
  freezeMs: 2_000,
  fadeOutMs: 700,
  /** Lowerspace comes out of the dark, ms. */
  fadeInMs: 3_000,
  /** How many other players' Матии the server hands over for the figures far off (see SHADES). */
  shades: 8,
} as const;

/**
 * Figures far off: real players' Матии, all black, standing still and always turned to the one who
 * looks. Each player sees their own; they come and go only on that screen (D52-D56).
 */
export const SHADES = {
  /** Seconds of the stay before the first one; after it the dread sets the pace (DREAD). */
  first: [20, 40] as const,
  /** Now and then a second one stands near the first, this far from it, metres. */
  pair: 0.3,
  pairGap: [12, 35] as const,
  /** The camera blinks this long, s, when one is gone. */
  blink: 0.12,
  /** Left this far behind, it is gone quietly, metres. */
  forget: 200,
} as const;

/** One stop of the stay's growing dread: how the figures and the lags behave at that point (D72). */
export interface DreadStop {
  /** Seconds between one coming up of figures and the next, and how many figures may stand out at once. */
  shadeEvery: readonly [number, number];
  cap: number;
  /** How many come up together (fractions are drawn at random). */
  group: number;
  /** How far from the player they come up, and closer than this one is gone, metres. */
  distance: readonly [number, number];
  vanish: number;
  /** Seconds between two lags, and how long one lasts. */
  lagEvery: readonly [number, number];
  lagLength: readonly [number, number];
}

/**
 * The stay grows worse (D72): from the arrival to the music box the figures come up oftener and nearer,
 * go away only when nearly touched, and the lags crowd; hardly noticed. When the box starts it jumps
 * (fast at first, flattening out over the 33 s of the fade) to the peak, which holds to the silence.
 */
export const DREAD: { start: DreadStop; box: DreadStop; peak: DreadStop } = {
  start: { shadeEvery: [40, 80], cap: 1, group: 1, distance: [50, 80], vanish: 30, lagEvery: [30, 60], lagLength: [0.3, 1.5] },
  box: { shadeEvery: [25, 40], cap: 1, group: 1, distance: [45, 70], vanish: 25, lagEvery: [20, 40], lagLength: [0.3, 1.5] },
  peak: { shadeEvery: [3, 6], cap: 6, group: 2.5, distance: [15, 30], vanish: 6, lagEvery: [0.3, 1], lagLength: [3, 6] },
};

/**
 * Standing still too long in Lowerspace (D73): black figures like the far ones come up out of sight and
 * run straight at her, as fast as she runs, and the one who catches her throws her out, without «Тьма».
 */
export const CHASERS = {
  /** Standing this long (s) brings them; moving further than `moved` metres from where she stood begins it again. */
  standS: 60,
  moved: 1.5,
  /** How many, and how far off they come up (metres, out of the camera's sight if it can be). */
  count: 3,
  distance: [90, 120] as const,
  /** Closer than this they have her, metres. */
  catch: 1,
} as const;

/** Snocubes: blocks of another sky standing and hanging in the dark. Walked into, they carry the Матия through. */
export const SNOCUBES = {
  /** The world is cut into square cells this wide; each cell's cubes come from a hash of where it is. */
  cell: 64,
  /** A cell holds one cube this often, two this often (else none); a few cells hold a cluster. */
  one: 0.55,
  two: 0.18,
  cluster: 0.05,
  /** Sizes, metres: share of each kind and the range of its sides. */
  sizes: [
    { share: 0.92, min: 6, max: 12 },
    { share: 0.08, min: 25, max: 40 },
  ],
  /**
   * Now and then a cell holds a figure of cubes instead (shares of all cells): a stack, a row, stairs
   * going up, an arch or a ring. Stacks and stairs may have small cubes in them, which never stand alone.
   */
  formations: { stack: 0.025, row: 0.015, stairs: 0.015, arch: 0.012, ring: 0.013 },
  small: { min: 1.2, max: 3, share: 0.3 },
  /** Where they hang: share on the ground, low (bottom this high), high up. */
  ground: 0.45,
  low: { share: 0.35, min: 0.3, max: 4 },
  high: { min: 6, max: 30 },
  /** Breathing: the period, s, and how much bigger and smaller, share of the size. */
  breath: { min: 5, max: 9, amount: 0.02 },
  /** How fast a cube carries the Матия through, m/s (D67: slower than at first). */
  carrySpeed: 2.5,
  /** Inside, the keys bend her way this fast, radians per second, never more than this far from the way in. */
  steerRate: Math.PI / 4,
  steerMax: 1.3,
  /** Out of the far side the cube flings her on this fast, m/s, and lets go of the speed over this long, s. */
  exitSpeed: 7,
  exitHold: 0.5,
  /** The ring that runs over the screen from her on the way in and out, s. */
  rippleS: 0.6,
  /** Cubes are drawn this far round the player, metres (the camera sees no further). */
  drawRadius: 210,
} as const;

/**
 * Snocubelets: small blocks of sky, waist high, standing about on their own (not among the snocubes'
 * odds). A Матия walking or jumping into one kicks it; it flies off under a moon's pull, bounces and
 * comes to rest. One world for everyone: the server works out their flight (D61-D64).
 */
export const CUBELETS = {
  /** They lie in square cells this wide; a cell holds some this often, 1-3 of them. */
  cell: 64,
  chance: 0.3,
  /** Side, metres. */
  size: { min: 0.7, max: 1 },
  /** Share hanging in the air (bottom this high) until kicked; the rest stand on the ground. */
  aloft: { share: 0.4, min: 0.5, max: 3 },
  /** A moon's pull, m/s². */
  gravity: 1.62,
  /** The Матия's body: radius and height, metres. */
  body: { radius: 0.35, height: 1.7 },
  /** A kick sends it off at least this fast, times this much of the Матия's own speed, m/s... */
  kickMin: 1.6,
  kick: 1.5,
  /** ...and up at least this fast, more when she jumps into it. */
  lift: 2.4,
  liftJump: 1.2,
  /** Never faster than this, m/s. */
  maxSpeed: 9,
  /** Off the ground it keeps this much of its speed, and slides to a stop on it this fast (per s). */
  bounce: 0.5,
  airDrag: 0.15,
  groundFriction: 2.2,
  /** Slower than this on the ground, it lies still, m/s. */
  rest: 0.06,
  /** The server works it out this often, per s. */
  tickHz: 20,
} as const;
