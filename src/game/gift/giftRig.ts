import { PX_PER_UNIT, segLength } from './giftParts';

/**
 * The gift's body and legs, without any drawing (pure, so the anim-lab and the tests run it):
 * the pose channels the states animate and the six legs that step on their own.
 *
 * Units are rig units (1 = one CSS px at scale 1), y down; the origin is the floor point under the
 * box's middle. `x` runs along the screen, `y` into the depth of the floor (a bigger y is nearer).
 *
 * The legs: each foot stays planted until the body has gone further from where it wants to be than
 * a stride, then swings over in an arc while the other tripod stands. So a standing foot never
 * slides, and the steps keep time with the body at any speed (artifacts/new-year-2027/gift-character.md §2).
 * Each leg is two drawn segments (thigh, shin) of fixed length bent at the knee: two-bone IK with
 * the knee up, the spider's silhouette.
 */

export const BOX_W = 58;
/** How high the box stands on its legs (as in the author's drawing with one leg, 2026-11-25). */
export const LIFT = 16;
/** The poses' dips were tuned for a lift of 34: they scale by this. */
export const LIFT_K = LIFT / 34;
export const BOX_H = 44;

export interface LegDef {
  row: 'front' | 'back';
  /** Along the box's bottom, from its middle. */
  hip: number;
  /** Where the foot rests, sideways from the body. */
  reach: number;
  /** Its depth on the floor (front feet a little nearer). */
  depth: number;
  /** Tripod: A = 0, B = 1. */
  group: 0 | 1;
  /** Length against the drawn segments: the middle pair points at (or away from) the viewer, so it looks shorter. */
  len: number;
}

/** Back row first (drawn behind the box), then the front row. Tripods A = f0 b1 f2, B = b0 f1 b2. */
export const LEGS: readonly LegDef[] = [
  { row: 'back', hip: -15, reach: -36, depth: -5, group: 1, len: 1 },
  { row: 'back', hip: 0, reach: -14, depth: -7, group: 0, len: 0.85 },
  { row: 'back', hip: 15, reach: 35, depth: -5, group: 1, len: 1 },
  { row: 'front', hip: -18, reach: -40, depth: 4, group: 0, len: 1 },
  { row: 'front', hip: -2, reach: 12, depth: 6, group: 1, len: 0.85 },
  { row: 'front', hip: 18, reach: 40, depth: 4, group: 0, len: 1 },
];

/** The wave of steps from the rear to the front: the rear pair, the middle pair, the front pair. */
const WAVE = [0, 3, 1, 4, 2, 5];

/** The back row is a little further away: drawn smaller. */
export const BACK_ROW_SCALE = 0.9;

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

export interface Foot {
  x: number;
  y: number;
  /** Height of the foot in its swing. */
  lift: number;
  from: { x: number; y: number };
  to: { x: number; y: number };
  /** Swing progress, 1 = planted. */
  t: number;
  dur: number;
  /** Has to step over after the box turned round. */
  restep?: boolean;
}

export interface Pt2 {
  x: number;
  y: number;
}

/** One leg as drawn: hip, knee and tip, plus how much it had to stretch (1 = drawn length). */
export interface LegGeo {
  i: number;
  def: LegDef;
  hip: Pt2;
  knee: Pt2;
  tip: Pt2;
  stretch: number;
  planted: boolean;
}

/** Everything a state animates. */
export interface GiftPose {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  /** −1..1: through 0 the box stands on its edge while turning round. */
  turn: number;
  /** Box bottom above the floor (standing LIFT 34, running 30, tired 24, sitting 0). */
  lift: number;
  bob: number;
  lean: number;
  squash: number;
  /** 0 shut .. 1 open. */
  lid: number;
  lidTilt: number;
  lidFly: number;
  lidSpin: number;
  /** 0 no eyes .. 1 eyes open; which picture is `eyeKind`. */
  eyes: number;
  eyeKind: 'open' | 'wide' | 'happy' | 'tired';
  look: number;
  blink: number;
  bowLag: number;
  bowUp: number;
  bowSpin: number;
  /** 0 = legs folded under the box. */
  legSpread: number;
  /** One front leg raised and waving. */
  wave: number;
  /** Off the floor. */
  hop: number;
  pant: number;
  tremble: number;
  /** Folded flat like an empty paper box. */
  flat: number;
  alpha: number;
  /** The «2027» badge rising out of the box in the finale, 0..1, then flying off, 0..1. */
  badge: number;
  badgeFly: number;
}

export function restPose(): GiftPose {
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    turn: 1,
    lift: LIFT,
    bob: 0,
    lean: 0,
    squash: 1,
    lid: 0,
    lidTilt: 0,
    lidFly: 0,
    lidSpin: 0,
    eyes: 0,
    eyeKind: 'open',
    look: 0,
    blink: 0,
    bowLag: 0,
    bowUp: 0,
    bowSpin: 0,
    legSpread: 1,
    wave: 0,
    hop: 0,
    pant: 0,
    tremble: 0,
    flat: 0,
    alpha: 1,
    badge: 0,
    badgeFly: 0,
  };
}

export class GiftRig {
  readonly pose: GiftPose = restPose();
  readonly feet: Foot[];
  time = 0;
  private lastFacing = 1;
  /** The wave's position (which leg steps next). */
  private wave = 0;
  /** The box rocking with the steps (radians, added to lean), its spring's speed and aim. */
  rock = 0;
  private rockV = 0;
  private rockAim = 0;
  /** Per leg: how far its foot stands off its usual spot (fidgeting while standing). */
  private readonly nudge = LEGS.map(() => 0);
  /** Per leg: −1 the knee bends left .. 1 right. */
  private readonly kneeSide = LEGS.map((l) => Math.sign(l.reach));
  /** Called when a foot leaves the floor (index). */
  onStep: ((i: number) => void) | null = null;

  constructor(private readonly rand: () => number = Math.random) {
    this.feet = LEGS.map((l) => ({ x: l.reach, y: l.depth, lift: 0, from: { x: l.reach, y: l.depth }, to: { x: l.reach, y: l.depth }, t: 1, dur: 0.16 }));
  }

  /** Where a foot wants to be: under its hip, reaching ahead in the direction of travel. */
  footTarget(i: number, lead: number, spread = this.pose.legSpread): Pt2 {
    const l = LEGS[i]!;
    const p = this.pose;
    const s = spread;
    const n = this.nudge[i]!;
    return { x: p.x + (l.reach + n) * p.turn * s + p.vx * lead * l.len, y: p.y + l.depth * s + p.vy * lead * l.len };
  }

  /** Standing still: one foot steps to a spot `by` px off its usual place (fidgeting). */
  shuffle(i: number, by: number): void {
    const f = this.feet[i]!;
    if (f.t < 1 || this.airborne) return;
    this.nudge[i] = by;
    f.restep = true;
  }

  /** Whether the feet are off the floor (a hop, folded, curled). */
  get airborne(): boolean {
    const p = this.pose;
    return p.hop > 0.5 || p.legSpread < 0.3;
  }

  update(dt: number): void {
    this.time += dt;
    const p = this.pose;
    const speed = Math.hypot(p.vx, p.vy);
    // The author's gait (2026-11-20, after DST's walking table): high legs, long unhurried steps,
    // the legs step one after another in a wave from the back to the front, and the box rocks
    // with every step.
    // A long stride, the foot set down half a stride ahead, and the wave paced so that one round
    // of six steps covers one stride of the body: the feet keep up without ever being hurried.
    const stride = clamp(14 + speed * 0.08, 14, 26);
    const lead = clamp(stride / (2 * Math.max(speed, 1)), 0.12, 0.35);
    // the swing as long as the stride needs to stay unhurried
    // At a run quicker swings, so the body goes on no more than ~30 px in one (the feet stay round
    // the box instead of lying out far ahead and behind it), and three of them in the air at once.
    const dur = Math.max(0.1, Math.min(clamp(stride / 130, 0.18, 0.32), 30 / Math.max(speed, 1)));
    const spacing = clamp(stride / (Math.max(speed, 1) * 6 * dur), 0.1, 0.6);
    const maxAir = speed > 150 ? 3 : 2;
    const air = this.airborne;
    // On the move the fidgets are forgotten: every foot aims for its usual spot again.
    if (speed > 20) this.nudge.fill(0);
    // The knees follow the box's facing, easing over (see legs()).
    this.kneeSide.forEach((k, i) => {
      const want = Math.sign(LEGS[i]!.reach) * (p.turn >= 0 ? 1 : -1);
      this.kneeSide[i] = k + (want - k) * Math.min(1, dt * 9);
    });
    // Turned round: every foot belongs on the other side now, so each steps over in the wave.
    const facing = p.turn >= 0 ? 1 : -1;
    if (facing !== this.lastFacing) {
      this.lastFacing = facing;
      for (const f of this.feet) f.restep = true;
    }
    // The wave: rear pair, middle pair, front pair, then again (in the box's own terms: its rear is
    // the rear whichever way it faces; backwards it runs front to rear).
    const order = WAVE.map((i) => i);
    if (p.vx * facing < -1) order.reverse();
    let swinging = 0;
    let lastT = 1;
    this.feet.forEach((f) => {
      if (f.t < 1) {
        swinging++;
        lastT = Math.min(lastT, f.t);
      }
    });
    this.feet.forEach((f, i) => {
      if (f.t < 1) {
        f.t = Math.min(1, f.t + dt / f.dur);
        // The swing drifts a little towards where the foot is wanted now (the body moves on), but
        // gently: a sudden turn mustn't yank a foot already in the air.
        // (where it is wanted when it lands: the body goes on for the rest of the swing)
        const now = this.footTarget(i, lead + 0.75 * f.dur * (1 - f.t));
        const drift = Math.min(1, dt * 6);
        f.to = { x: f.to.x + (now.x - f.to.x) * drift, y: f.to.y + (now.y - f.to.y) * drift };
        const k = smooth(f.t);
        f.x = lerp(f.from.x, f.to.x, k);
        f.y = lerp(f.from.y, f.to.y, k);
        f.lift = Math.sin(Math.PI * f.t) * (4 + stride * 0.25);
        return;
      }
      if (air && p.hop > 0.5) {
        // In the air the feet drift along under the body (the drawing lets them hang), without
        // reaching ahead: they come down where the body lands. (Folded on the spot, as in the
        // spawn, they stay where they are: the legs unfold out to them.)
        const under = this.footTarget(i, 0);
        const k = Math.min(1, dt * 10);
        f.x += (under.x - f.x) * k;
        f.y += (under.y - f.y) * k;
        f.lift = 0;
      }
    });
    if (!air) {
      // The next leg of the wave steps once the one before is `spacing` through its swing; two at
      // most in the air (three at a run). A foot left very far behind (a sprint, a turn) steps out of turn.
      const start = (i: number, d: number, st: number) => {
        const f = this.feet[i]!;
        f.restep = false;
        f.from = { x: f.x, y: f.y };
        f.t = 0;
        f.dur = d > st * 1.6 ? Math.max(dur, 0.3) : dur;
        // Aimed where the body will be when it comes down, not where it is as it lifts: at a run the
        // body goes on 50 px in a swing, and the feet set down behind it dragged along (the author, 2026-11-25).
        f.to = this.footTarget(i, lead + 0.75 * f.dur);
        swinging++;
        lastT = 0;
        // the box rocks to the side of the leg that lifts
        this.rockAim = Math.sign(LEGS[i]!.reach * (p.turn || 1)) * 0.065 * clamp(0.4 + speed / 120, 0.4, 1);
        this.onStep?.(i);
      };
      const dist = (i: number) => {
        const f = this.feet[i]!;
        const w = this.footTarget(i, lead);
        return Math.hypot(w.x - f.x, w.y - f.y);
      };
      const next = order[this.wave % order.length]!;
      const nf = this.feet[next]!;
      const st = stride * LEGS[next]!.len;
      const nd = dist(next);
      if (nf.t >= 1 && swinging < maxAir && lastT > spacing && (nd > st * 0.3 || (nf.restep && nd > 3))) {
        start(next, nd, st);
        this.wave++;
      } else if (nf.t >= 1 && nd <= st * 0.3 && !nf.restep) {
        // this one is fine where it is: the wave moves on to the next leg
        this.wave++;
      }
      this.feet.forEach((f, i) => {
        if (f.t < 1) return;
        const sti = stride * LEGS[i]!.len;
        const d = dist(i);
        if (d > sti * 1.4) start(i, d, sti);
        // standing still: a fidget steps when nothing else does
        else if (speed < 20 && f.restep && swinging === 0 && d > 3) start(i, d, sti);
      });
    }
    // The rock: a soft spring after the aim, the aim fading away when it stands.
    this.rockAim *= Math.exp(-dt * 2.5);
    this.rockV += ((this.rockAim - this.rock) * 55 - this.rockV * 9) * dt;
    this.rock += this.rockV * dt;
    const inAir = this.feet.some((f) => f.t < 1);
    const target = inAir ? -1.6 - speed * 0.004 : 0;
    p.bob = lerp(p.bob, target, Math.min(1, dt * 10));
    // The bow trails the motion and settles (follow-through).
    const wantLag = clamp(-p.vx * 0.0016 * p.turn, -0.7, 0.7);
    p.bowLag = lerp(p.bowLag, wantLag, Math.min(1, dt * 5));
    if (p.blink > 0) p.blink = Math.max(0, p.blink - dt * 7);
    else if (this.rand() < dt * 0.35) p.blink = 1;
  }

  /**
   * Every foot on its spot at once (after a teleport). `open`: on the spots of legs spread out,
   * whatever they are now (the spawn: the legs unfold out to where their feet already wait).
   */
  plantAll(open = false): void {
    this.feet.forEach((f, i) => {
      const w = this.footTarget(i, 0, open ? 1 : undefined);
      f.x = w.x;
      f.y = w.y;
      f.t = 1;
      f.lift = 0;
    });
  }

  /** Where the box stands: its bottom-middle point and the trembling, in rig units. */
  boxBase(): Pt2 {
    const p = this.pose;
    const tremble = p.tremble ? Math.sin(this.time * 38) * p.tremble * 0.8 : 0;
    const bottom = -(p.lift * (0.35 + 0.65 * p.legSpread) + p.bob) * p.squash;
    return { x: p.x + tremble, y: p.y - p.hop + bottom };
  }

  /** The six legs as drawn: hip on the box's bottom, the foot (tucked when in the air), the knee up. */
  legs(): LegGeo[] {
    const p = this.pose;
    const base = this.boxBase();
    const c = Math.cos(p.lean + this.rock);
    const sn = Math.sin(p.lean + this.rock);
    return LEGS.map((l, i) => {
      const f = this.feet[i]!;
      const scale = (l.row === 'back' ? BACK_ROW_SCALE : 1) * l.len;
      const L1 = segLength(l.row === 'back' ? 'leg-back-upper' : 'leg-front-upper') * scale;
      const L2 = segLength(l.row === 'back' ? 'leg-back-lower' : 'leg-front-lower') * scale;
      const hx = l.hip * p.turn * (1 - p.flat * 0.6);
      const hip = { x: base.x + hx * c, y: base.y + hx * sn - 2 };
      let fx = f.x;
      let fy = f.y - f.lift;
      if (i === 5 && p.wave > 0) {
        fx = lerp(fx, hip.x + 22 * p.turn + Math.sin(this.time * 8) * 5, p.wave);
        fy = lerp(fy, hip.y - 20, p.wave);
      }
      if (p.hop > 0.5 || p.legSpread < 1) {
        // In the air the legs hang loose under the hips, a little out; folded, they gather in.
        const tuck = Math.max(clamp(p.hop / 24, 0, 0.7), 1 - p.legSpread);
        const hang = { x: hip.x + l.reach * 0.45 * p.turn, y: hip.y + 14 * l.len };
        fx = lerp(fx, hang.x, tuck);
        fy = lerp(fy, hang.y, tuck);
        // never below the floor (a box sitting low, its legs folding)
        fy = Math.min(fy, p.y - p.hop + l.depth);
      }
      const tip = { x: fx, y: fy };
      // The knee stands over the middle of hip and foot, a little out (to the side the box faces,
      // kneeSide easing over when it turns round), as high as keeps the drawn thigh and shin
      // their length: a smooth function of the two ends, so it never jumps, and the legs never
      // look rubbery. Too far for that, it bottoms out and the leg stretches (the lab reports it).
      const kx = (hip.x + tip.x) / 2 + this.kneeSide[i]! * 3 * scale;
      const top = Math.min(hip.y, tip.y);
      const path = (h: number) => Math.hypot(kx - hip.x, top - h - hip.y) + Math.hypot(tip.x - kx, tip.y - top + h);
      const want = (L1 + L2) * 0.97;
      let lo = 2 * scale;
      let hi = 60 * scale;
      for (let k = 0; k < 14; k++) {
        const mid = (lo + hi) / 2;
        if (path(mid) < want) lo = mid;
        else hi = mid;
      }
      const kneeH = ((lo + hi) / 2) * (0.6 + 0.4 * p.legSpread);
      const knee = { x: kx, y: top - kneeH };
      const stretch = path(kneeH) / (L1 + L2);
      // Standing = the tip is drawn exactly on its planted foot (not tucked, not waving, not lying).
      const free = (i === 5 && p.wave > 0) || p.hop > 0.5 || p.legSpread < 1;
      return { i, def: l, hip, knee, tip, stretch, planted: f.t >= 1 && !this.airborne && !free };
    });
  }
}

/** The scale the parts are drawn at for a rig scale (template px → screen px). */
export const partScale = (scale: number) => scale / PX_PER_UNIT;
