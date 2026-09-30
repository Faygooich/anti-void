import { clamp01, hash, mix, seg, smooth, TAU } from '../animMath';
import type { EmoteCtx, Pose } from '../CharacterAnimator';
import { ahead, BEHIND, hip, reach as ikReach, sideSign, smallOfBack, type Pt, type ReachOpts, type Side } from '../poseKit';
import type { Rig } from '../rig';
import * as KT from '../emoteKit/tragic';

/*
 * What the activity loops are built from: where a notebook, a book and a phone are held, how a pen
 * writes, how a page turns, how thumbs tap, and the "…" over someone typing. Every place is in
 * torso space and measured in arm lengths, so it fits any Матия's proportions. The objects
 * themselves are never drawn — like every held thing in this game, they are mimed.
 */

/** One arm length of this Матия (sizes of mimed objects scale with it). */
export const armLen = (rig: Rig): number => rig.armR.length;

/** A clock that repeats every `T` seconds after `t0`: lap `n` (−1 before `t0`), time `c` inside it, and a random `h` 0..1 per lap. */
export function lap(t: number, T: number, t0 = 0): { n: number; c: number; h: number } {
  const n = Math.floor((t - t0) / T);
  return { n, c: t - t0 - n * T, h: hash(n * 7.31 + T) };
}

/** `lap`, plus the next lap's random `h2`: a lap ending on the next one's start stays continuous. */
export function laps(t: number, T: number, t0 = 0): { n: number; c: number; h: number; h2: number } {
  const l = lap(t, T, t0);
  return { ...l, h2: hash((l.n + 1) * 7.31 + T) };
}

/**
 * How near a hand may come to its own shoulder, in arm lengths. Nearer, the arc IK can't curl the
 * arm any more and draws it shorter instead (as if pointing at the viewer), which squashes the
 * picture. From here in, an arm only curls: it stays at least ~87 % of its length.
 */
export const NEAR = 0.8;

/** `pt` pushed out from the shoulder to at least `minK` arm lengths (see NEAR): no squashed arm. */
export function far(rig: Rig, side: Side, pt: Pt, minK = NEAR): Pt {
  const s = side === 'L' ? rig.armL : rig.armR;
  const dx = pt.x - s.x;
  const dy = pt.y - s.y;
  const d = Math.hypot(dx, dy);
  const min = minK * s.length;
  if (d >= min) return pt;
  if (d < 1e-6) return { x: s.x, y: s.y - min };
  return { x: s.x + (dx * min) / d, y: s.y + (dy * min) / d };
}

/** poseKit's `reach`, but the hand never comes nearer its shoulder than NEAR (no squashed arm). */
export function reach(p: Pose, rig: Rig, side: Side, target: Pt, F: number, k: number, opts: ReachOpts = {}): void {
  ikReach(p, rig, side, far(rig, side, target), F, k, opts);
}

/** A hand on its hip (poseKit's, kept out of squashing reach: the arm bows out instead). */
export function handOnHip(p: Pose, rig: Rig, side: Side, F: number, k: number): void {
  reach(p, rig, side, hip(rig, side), F, k, { hint: { x: sideSign(side), y: 0.2 } });
}

/** An arm's place for a hand at `pt` (arc IK, never squashed); `hint` = where its curve bulges (out and down by default). */
export const aimAt = (rig: Rig, side: Side, pt: Pt, F: number, hint?: Pt): KT.ArmKey =>
  KT.aim(rig, side, far(rig, side, pt), F, hint ?? (side === 'L' ? { x: -0.5, y: -1 } : { x: 0.7, y: -1 }));

/**
 * An arm through timed poses (points for the hand, or ready ArmKeys such as `KT.straight(angle)`),
 * blended in joint space: the hand travels on arcs and rests on each key.
 */
export function route(p: Pose, rig: Rig, side: Side, F: number, k: number, t: number, keys: ReadonlyArray<readonly [number, Pt | KT.ArmKey]>, o: { hint?: Pt; layer?: number } = {}): void {
  const ks = keys.map(([at, v]) => [at, 'angle' in v ? v : aimAt(rig, side, v, F, o.hint)] as const);
  KT.setArm(p, side, KT.armRoute(t, ks), k, o.layer);
}

/** 0 → 1 across [a, b], then back to 0 across [c, d] (eased at every end). */
export const span = (t: number, a: number, b: number, c: number, d: number): number => seg(t, a, b) * (1 - seg(t, c, d));

/** A point between `a` and `b` at `u`, bowed by (bx, by) in the middle: hands travel on arcs. */
export const arc = (a: Pt, b: Pt, u: number, bx: number, by = 0): Pt => {
  const s = Math.sin(Math.PI * u);
  return { x: mix(a.x, b.x, u) + bx * s, y: mix(a.y, b.y, u) + by * s };
};

export const add = (p: Pt, dx: number, dy: number): Pt => ({ x: p.x + dx, y: p.y + dy });

/**
 * `pt` pulled toward the shoulder until the hand can really get there (`maxK` of the arm's length),
 * so things held and things done on them (a pen on the page) meet where the hand actually is.
 */
export function within(rig: Rig, side: Side, pt: Pt, maxK = 0.98): Pt {
  const s = side === 'L' ? rig.armL : rig.armR;
  const dx = pt.x - s.x;
  const dy = pt.y - s.y;
  const d = Math.hypot(dx, dy);
  const max = maxK * s.length;
  return d <= max ? pt : { x: s.x + (dx * max) / d, y: s.y + (dy * max) / d };
}

// ─── Notebook and pen (write) ───────────────────────────────────────────────────────────────

/**
 * A notebook in the left hand, low in front of the belly: down there the pen hand writes on it
 * with its arm nearly straight (held higher, the pen would come too near its own shoulder).
 */
export const notebook = (rig: Rig, F: number, reachK = 0.55, up = -1.02): Pt => within(rig, 'L', KT.front(rig, 'L', F, reachK, up));

/** Holds the notebook: the left arm curves out and down under it. */
export function holdNotebook(p: Pose, rig: Rig, F: number, k: number, pad: Pt): void {
  reach(p, rig, 'L', pad, F, k, { hint: { x: -1, y: -1 } });
}

/**
 * Handwriting: where the pen is on the page at time `t`. Lines take `line` seconds, then the pen
 * goes back to the start of the next line in `ret` seconds; `lines` lines fill the page, top down.
 * `size` scales the letters (1 = neat), `width` the line.
 */
export function pen(rig: Rig, F: number, pad: Pt, t: number, o: { line?: number; ret?: number; lines?: number; size?: number; width?: number } = {}): Pt {
  const L = armLen(rig);
  const line = o.line ?? 1.3;
  const ret = o.ret ?? 0.28;
  const lines = o.lines ?? 3;
  const size = o.size ?? 1;
  const width = o.width ?? 1;
  const P = line + ret;
  const n = Math.floor(t / P);
  const c = t - n * P;
  const row = ((n % lines) + lines) % lines;
  // Across the line at an even pace (eased only at its ends), back quickly on an arc.
  const across = c < line ? mix(c / line, smooth(c / line), 0.35) : 1 - seg(c, line, P);
  const writing = c < line ? seg(c, 0, 0.12) * (1 - seg(c, line - 0.12, line)) : 0;
  const w = t * TAU;
  const loopX = 0.035 * Math.sin(w * 3.1) * writing * size;
  const loopY = 0.028 * Math.sin(w * 6.2 + 1) * writing * size;
  // The next row is lower; going back up to the first row the pen travels over the page.
  const rowY = -0.03 * mix(row, (row + 1) % lines, c < line ? 0 : seg(c, line, P));
  const hop = c < line ? 0 : 0.025 * Math.sin(Math.PI * clamp01((c - line) / ret));
  return {
    x: pad.x + F * L * (0.02 + 0.16 * width * across + loopX),
    y: pad.y + L * (0.12 + rowY + loopY + hop),
  };
}

/** The pen hand on `at`: the arm curves out and down, drawn in front. */
export function penTo(p: Pose, rig: Rig, F: number, k: number, at: Pt, opts: ReachOpts = {}): void {
  reach(p, rig, 'R', at, F, k, opts);
}

// ─── An open book (read) ────────────────────────────────────────────────────────────────────

/**
 * The middle of an open book held wide open, low and out in front: the far hand at its near edge (as
 * far as that arm reaches), the near hand at its far edge — both arms long, neither squashed.
 */
export const book = (rig: Rig, F: number, reachK = 0.58, up = -0.82): Pt => ahead(rig, F, reachK, up);

/** Where each hand grips the book: at its two edges, `half` arm lengths from the middle (the near one as far as the back arm reaches). */
export const bookEdge = (rig: Rig, F: number, mid: Pt, side: Side, half = 0.26): Pt =>
  within(rig, side, { x: mid.x + (side === 'R' ? F : -F) * half * armLen(rig), y: mid.y });

/**
 * Turning a page: the right hand goes from its edge up and over to the other side (u 0 → 1) and
 * comes back under a flatter arc (u 1 → 2). The offset from the hand's edge, in torso units.
 */
export function pageTurn(rig: Rig, F: number, u: number, half = 0.26): Pt {
  const L = armLen(rig);
  const over = u <= 1;
  const a = Math.PI * (over ? smooth(u) : 1 - smooth(u - 1));
  const r = half * L;
  const lift = (over ? 0.85 : 0.35) * r;
  return { x: F * (r * Math.cos(a) - r), y: lift * Math.sin(a) };
}

/** Holds a book with both hands (the page-turning offset goes on the right hand). */
export function holdBook(p: Pose, rig: Rig, F: number, kL: number, kR: number, mid: Pt, turn: Pt = { x: 0, y: 0 }, half = 0.26): void {
  const l = bookEdge(rig, F, mid, 'L', half);
  const r = bookEdge(rig, F, mid, 'R', half);
  reach(p, rig, 'L', l, F, kL, { hint: { x: -0.4, y: -1 } });
  reach(p, rig, 'R', add(r, turn.x, turn.y), F, kR, { hint: { x: 0.6, y: -1 } });
}

// ─── A phone (type) ─────────────────────────────────────────────────────────────────────────

/** A phone held in both hands low in front of the belly (both arms nearly straight). */
export const phone = (rig: Rig, F: number, reachK = 0.25, up = -0.9): Pt => ahead(rig, F, reachK, up);

/**
 * Thumbs tapping: 0..1 presses of the left and right thumb at time `t`. They come in bursts
 * (a word, a pause) at `rate` taps a second, the hands taking turns at random.
 */
export function taps(t: number, rate = 6, burst = 1.3, seed = 0): { L: number; R: number; on: number } {
  const slot = Math.floor(t / burst);
  const inSlot = t - slot * burst;
  const len = burst * (0.45 + 0.4 * hash(slot * 3.7 + seed));
  const on = seg(inSlot, 0, 0.08) * (1 - seg(inSlot, len - 0.1, len));
  const i = Math.floor(t * rate);
  const u = t * rate - i;
  const press = Math.sin(Math.PI * clamp01(u / 0.7)) ** 2 * on;
  const left = hash(i * 1.93 + seed) < 0.5;
  return { L: left ? press : 0, R: left ? 0 : press, on };
}

/** Holds the phone; each thumb press dips its hand toward it (`depth` in arm lengths). */
export function holdPhone(p: Pose, rig: Rig, F: number, k: number, at: Pt, press: { L: number; R: number }, depth = 0.025): void {
  const L = armLen(rig);
  const d = depth * L;
  reach(p, rig, 'L', { x: at.x - F * 0.05 * L, y: at.y - d * press.L }, F, k, { hint: { x: -0.4, y: -1 } });
  reach(p, rig, 'R', { x: at.x + F * 0.05 * L - F * 0.3 * d * press.R, y: at.y - 0.01 * L - d * press.R }, F, k, { hint: { x: 0.6, y: -1 } });
}

/**
 * The "…" over someone typing, every `period` seconds from `t0`, unless `quiet` (a pause in
 * the typing). A glyph the owner can swap for a picture of their own.
 */
export function dots(e: EmoteCtx, period = 2.2, t0 = 0.6, quiet = false): void {
  const n = Math.floor((e.t - t0) / period);
  if (n >= 0 && !quiet && e.at(t0 + n * period)) e.fx({ kind: 'glyph', text: '…' });
}

// ─── Hands that live behind the back (Дворецкий, Дед) ───────────────────────────────────────

/**
 * The weight of everything that isn't an arm brought out by `fromBehind` (the head, the lean):
 * rising while the hands come out (such loops fade in at once), 1 while the loop plays, fading to
 * 0 over its way out — the loop is gone at its end.
 */
export const stay = (e: EmoteCtx, outro: number, inT = 0.6): number => e.k * (e.out === undefined ? seg(e.t, 0, inT) : 1 - seg(e.out, 0, outro * 0.85));

/** A hand clasped behind the back, as the butler's and the grandpa's stance holds it. */
export const behindArm = (rig: Rig, side: Side, F: number): KT.ArmKey => KT.aim(rig, side, smallOfBack(rig, F), F, { x: sideSign(side), y: -0.4 });

/** Out at its own side, straight, far enough to be clear of the torso: the draw layer changes here. */
export const outArm = (side: Side, angle = 1.5): KT.ArmKey => KT.straight(sideSign(side) * angle);

/**
 * An arm that rests behind the back, brought out for an activity. `play` is the pose the loop
 * wants now; for the first `inT` seconds the arm comes out by its own side (clear of the torso,
 * where it changes its draw layer) and on to it; during the way out (`e.out`, see EmoteDef.outro)
 * it goes back the same way. Loops using it set `ease` short: this is their fade in and out.
 */
export function fromBehind(p: Pose, e: EmoteCtx, side: Side, play: KT.ArmKey, o: { inT?: number; outT?: number; layer?: number; lead?: number } = {}): void {
  const inT = o.inT ?? 0.55;
  const outT = o.outT ?? 0.5;
  const lead = o.lead ?? 0;
  const behind = behindArm(e.rig, side, e.F);
  const out = outArm(side);
  let arm = play;
  let layer = o.layer ?? 0;
  if (e.out !== undefined) {
    // `lead` lets this hand start later and still be back by `outT`.
    const span = outT - lead;
    const u = e.out - lead;
    arm = KT.armRoute(u, [[0, play], [span * 0.5, out], [span * 0.56, out], [span, behind]]);
    if (u > span * 0.53) layer = BEHIND;
  } else if (e.t - lead < inT) {
    const u = e.t - lead;
    arm = KT.armRoute(u, [[0, behind], [inT * 0.42, out], [inT * 0.48, out], [inT, play]]);
    if (u < inT * 0.45) layer = BEHIND;
  }
  KT.setArm(p, side, arm, e.k, layer);
}

// ─── Moving things around (build) ───────────────────────────────────────────────────────────

/** A hand's resting place when both are ready in front of the body, low. */
export const ready = (rig: Rig, side: Side, F: number, reachK = 0.35, up = -0.85): Pt => KT.front(rig, side, F, reachK, up);

export { ahead, KT };
export type { Pt };
