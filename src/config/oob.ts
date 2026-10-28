/**
 * Out of Bounds: what happens to a Матия who walks out of the room into the void, by how far she is from the
 * nearest wall (metres). Starting values, to be tuned by ear and eye. Each row is [distance, value]; between
 * rows the value is linear, before the first it is the first, after the last it is the last.
 */
export const OOB = {
  /** How dark the void's fog is at its thickest, as the eye sees it: 0 as it is, 1 black. Starts slowly. */
  dark: [
    [8, 0],
    [40, 0.3],
    [80, 0.75],
    [120, 0.93],
    [150, 0.97],
  ],
  /** The fog round the Матия: clear this many metres around her... */
  fogClear: [
    [8, 30],
    [40, 10],
    [80, 4],
    [120, 2],
    [150, 1.4],
  ],
  /** ...then thickening into the dark over this many metres. */
  fogSoft: [
    [8, 40],
    [40, 14],
    [80, 6],
    [120, 3],
    [150, 2],
  ],
  /** How much of its own light the room keeps, seen from the void: 1 all of it, like a lit place far off. */
  roomLight: [
    [100, 0.9],
    [160, 0.55],
  ],
  /** How much of the colour is left: 1 as it is, 0 grey. */
  saturation: [
    [4, 1],
    [60, 0.4],
    [100, 0.1],
    [140, 0],
  ],
  /** How much of the room's music is left: 1 as it is, 0 silent. */
  music: [
    [4, 1],
    [60, 0.4],
    [100, 0.05],
    [140, 0],
  ],
  /** How far the space is warped («Далёкие земли»): 0 not at all, 1 at its worst, reached only where she is taken away. */
  warp: [
    [100, 0],
    [160, 1],
  ],
  /** The last stretch before she is taken: the wildest lag, on top of all the rest. */
  frenzy: [
    [150, 0],
    [160, 1],
  ],
} as const satisfies Record<string, readonly (readonly [number, number])[]>;

/** Past this many metres from the wall there is no way back: an invisible wall stands behind the Матия at this distance. */
export const OOB_NO_RETURN = 100;

/** «Далёкие земли», at full warp: how the space breaks on the leaving Матия's own screen. */
export const OOB_GLITCH = {
  /** The breakage grows as warp to this power: barely there past the point of no return, worse and worse after. */
  curve: 1.8,
  /** New jerks of the torn picture and the stretched room a second, from the first sign of warp to the worst. */
  rate: [3, 14],
  /** With reduced motion: this many a second at most, and everything half as strong. */
  reducedRate: 2,
  /** How far the room and its objects stretch along each axis either way. */
  room: 0.22,
  /** The Матии break part by part: at full warp a part is broken this often when its new shape comes... */
  parts: 0.8,
  /** ...smudged as by a finger tool dragging this far across it (share of the part, at random between the two)... */
  stroke: [0.25, 0.9],
  /** ...and its slices sliding sideways like broken data, at most this much. */
  slices: 0.55,
  /** A new shape comes every this many seconds (at random between the two, sooner the worse the warp)... */
  shapeEvery: [0.35, 1.4],
  /** ...this share of them at once, in a jerk; the rest ooze into it at this rate (per second). */
  snap: 0.35,
  ease: 3,
  /** The last stretch (frenzy): the picture hangs this often a second at its worst, for this long (ms, at random between)... */
  hangs: 2.5,
  hangMs: [60, 450],
  /** ...she is snapped back to where she was this long ago (ms, at random between), this often a second... */
  rubberBand: 1.2,
  rubberBandMs: [300, 1000],
  /** ...and the rest goes this much further: the tearing (added to warp), the jerks a second, the room's stretch, the drips. */
  wildWarp: 1.6,
  wildRate: 26,
  wildRoom: 3,
  wildDrip: 2,
  /** The interface melts: its pixels drip down this many px at full warp, in streaks this many px apart, which shift every this many ms. */
  melt: { drip: 36, streak: 9, shiftMs: 1400 },
} as const;
