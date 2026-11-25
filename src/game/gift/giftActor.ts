import { GiftRig, LIFT, LIFT_K, type GiftPose } from './giftRig';

/**
 * The gift's states over the rig. Each one-shot state is a beat sheet that sets the pose over time
 * (the table in artifacts/new-year-2027/gift-character.md §3); the moving states (move, tired,
 * curious) take their velocity from the world: the home screen's chase or the room's brain. Every
 * channel eases towards what the state wants, so switching states never snaps.
 */

export type GiftState = 'spawn' | 'move' | 'tired' | 'curious' | 'gone' | 'notice' | 'skid' | 'jump' | 'dive' | 'vanish' | 'open' | 'finale';

/** One-shot states and their length, seconds. */
export const GIFT_BEATS: Record<Exclude<GiftState, 'move' | 'tired' | 'curious' | 'gone'>, number> = {
  spawn: 2.1,
  notice: 0.75,
  skid: 0.45,
  jump: 1.15,
  dive: 0.8,
  vanish: 1.2,
  open: 2.6,
  finale: 3.4,
};

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const seg = (t: number, a: number, b: number) => smooth((t - a) / (b - a));
export const bump = (t: number, a: number, b: number) => Math.sin(Math.PI * clamp((t - a) / (b - a), 0, 1));

const BLEND = 0.2;
/** Turning round, seconds. */
const TURN = 0.3;
const BLENDED = ['lean', 'squash', 'hop', 'lift', 'lid', 'eyes', 'look', 'bowUp', 'bowSpin', 'legSpread', 'tremble', 'wave', 'flat', 'alpha', 'lidFly', 'lidSpin', 'lidTilt', 'badge', 'badgeFly', 'turn'] as const satisfies readonly (keyof GiftPose)[];

export interface PlayOpts {
  onDone?: () => void;
  /** jump: where to, and the arc's height. */
  to?: { x: number; y: number };
  height?: number;
  dur?: number;
}

/** Where the curious gift looks (world x), or null. */
export interface Wish {
  vx: number;
  vy: number;
  lookAt?: number | null;
}

export class GiftActor {
  state: GiftState = 'move';
  t = 0;
  /** Gags and blinks off (prefers-reduced-motion). */
  reduced = false;
  private onDone: (() => void) | null = null;
  private jumpFrom = { x: 0, y: 0 };
  private jumpTo = { x: 0, y: 0 };
  private jumpH = 80;
  private jumpDur = 0.8;
  private jumpTurn = 1;
  private gag = 0;
  private shuffleT = 1;
  private gagT: number;
  /** Time since the box last turned round (the edge-on hop), and where `turn` started from. */
  private turnT = 1;
  private turnFrom = 1;
  /** The pose a one-shot state started from: its first `BLEND` s ease out of it. */
  private from: GiftPose | null = null;

  constructor(
    readonly rig: GiftRig,
    private readonly rand: () => number = Math.random,
  ) {
    this.gagT = 2 + rand() * 2;
  }

  /** Seconds of a one-shot state (the jump's own length). */
  length(state: GiftState): number {
    if (state === 'jump') return this.jumpDur;
    return (GIFT_BEATS as Record<string, number>)[state] ?? 0;
  }

  play(state: GiftState, o: PlayOpts = {}): void {
    this.from = { ...this.rig.pose };
    this.state = state;
    this.t = 0;
    this.onDone = o.onDone ?? null;
    if (state === 'jump') {
      const p = this.rig.pose;
      this.jumpFrom = { x: p.x, y: p.y };
      this.jumpTo = o.to ?? { x: p.x, y: p.y };
      this.jumpH = o.height ?? 26 + 0.12 * Math.hypot(this.jumpTo.x - p.x, this.jumpTo.y - p.y);
      this.jumpDur = o.dur ?? 1.15;
      this.jumpTurn = p.turn;
    }
  }

  /** Busy with a one-shot state (the world waits for it). */
  get busy(): boolean {
    return this.state !== 'move' && this.state !== 'tired' && this.state !== 'curious' && this.state !== 'gone';
  }

  update(dt: number, wish: Wish = { vx: 0, vy: 0 }): void {
    const r = this.rig;
    const p = r.pose;
    this.t += dt;
    const t = this.t;
    const ease = <K extends keyof typeof p>(ch: K, v: number, k = 12) => {
      (p[ch] as number) = lerp(p[ch] as number, v, Math.min(1, dt * k));
    };

    switch (this.state) {
      case 'gone': {
        // After a dive, a vanish or the finale: nothing left to draw until it spawns again.
        p.vx = p.vy = 0;
        p.alpha = 0;
        break;
      }
      case 'spawn': {
        p.vx = p.vy = 0;
        // whatever the last life left
        p.alpha = seg(t, 0, 0.25);
        p.hop = p.flat = p.lidFly = p.lidSpin = p.lidTilt = p.badgeFly = p.badge = p.wave = p.bowSpin = p.bowUp = p.pant = 0;
        p.squash = 1;
        p.lean = 0;
        // 0.0-0.4 sits without legs · 0.4-0.7 a shiver · 0.7-1.3 legs unfold, the box rises ·
        // 1.4-1.8 the lid lifts, the eyes look left and right · 1.8-2.1 the lid settles
        p.legSpread = seg(t, 0.7, 1.3);
        p.tremble = 0.6 * bump(t, 0.4, 0.7);
        p.lift = LIFT * (seg(t, 0.7, 1.3) + 0.06 * bump(t, 1.1, 1.5));
        p.lid = 0.6 * seg(t, 1.35, 1.55) * (1 - 0.55 * seg(t, 1.8, 2.1));
        p.eyes = seg(t, 1.4, 1.55);
        p.eyeKind = 'open';
        p.look = 0.8 * Math.sin(Math.PI * 2 * seg(t, 1.5, 1.85));
        if (t < 0.7) r.plantAll(true);
        break;
      }
      case 'move':
      case 'tired':
      case 'curious': {
        const { vx, vy } = wish;
        const speed = Math.hypot(vx, vy);
        p.vx = vx;
        p.vy = vy;
        p.x += vx * dt;
        p.y += vy * dt;
        if (Math.abs(vx) > 18 && Math.sign(vx) !== p.facing) {
          p.facing = vx > 0 ? 1 : -1;
          this.turnT = 0;
          this.turnFrom = p.turn;
        }
        // Turning round: through the edge in 0.3 s, the bow left behind.
        this.turnT += dt;
        p.turn = lerp(this.turnFrom, p.facing, seg(this.turnT, 0, TURN));
        const turning = bump(this.turnT, 0, TURN);
        const tired = this.state === 'tired';
        const curious = this.state === 'curious';
        ease('lean', clamp(vx * 0.00035, -0.09, 0.09), 5);
        ease('lift', tired ? LIFT - 6 * LIFT_K : speed > 140 ? LIFT - 3 * LIFT_K : LIFT, 4);
        ease('pant', tired ? 1 : 0, 3);
        ease('legSpread', 1, 6);
        ease('bowUp', speed > 200 ? 0.2 : 0, 4);
        ease('squash', 1 + (speed < 20 ? Math.sin(r.time * 2.2) * 0.012 : 0) - turning * 0.04, 6);
        ease('hop', 0, 10);
        ease('wave', 0, 6);
        ease('flat', 0, 6);
        ease('lidFly', 0, 6);
        ease('lidSpin', 0, 6);
        ease('bowSpin', 0, 4);
        // the badge has flown off: gone at once (easing back would bring it into sight again)
        if (p.badgeFly > 0.5) p.badge = p.badgeFly = 0;
        ease('badge', 0, 6);
        ease('lidTilt', 0, 6);
        // Lid: breathing when standing, a little open and watchful when running.
        // Shut while it walks or stands: the eyes show only when it peeks (the author, 2026-11-25).
        let lid = 0;
        let look = clamp(vx / 300, -1, 1);
        if (curious) {
          lid = 0.45;
          if (wish.lookAt != null) look = clamp((wish.lookAt - p.x) / 120, -1, 1);
        }
        // Standing, it shifts a foot now and then (one at a time, a small step on the spot).
        if (speed < 20 && !this.reduced) {
          this.shuffleT -= dt;
          if (this.shuffleT <= 0) {
            this.shuffleT = 0.7 + this.rand() * 1.3;
            r.shuffle(Math.floor(this.rand() * 6), (this.rand() - 0.5) * 10);
          }
        }
        // An idle gag: a slow peek from under the lid, looking round.
        if (speed < 20 && !tired && !curious && !this.reduced) {
          this.gagT -= dt;
          if (this.gagT <= 0) {
            this.gag = 2;
            this.gagT = 5 + this.rand() * 5;
          }
          if (this.gag > 0) {
            this.gag -= dt;
            const g = 2 - this.gag;
            lid = 0.2 + 0.6 * bump(g, 0, 2);
            look = 0.8 * Math.sin(Math.PI * 2 * seg(g, 0.3, 1.7));
          }
        }
        p.eyeKind = tired ? 'tired' : 'open';
        ease('lid', tired ? 0.15 : lid, 5);
        ease('eyes', 1, 6);
        ease('look', look, 5);
        ease('alpha', 1, 4);
        ease('tremble', 0, 6);
        break;
      }
      case 'notice': {
        // 0.0-0.2 a small crouch · 0.2-0.45 starts up, the bow on end, the lid pops, eyes wide ·
        // 0.45-0.75 settles and runs
        p.vx = p.vy = 0;
        p.squash = 1 - 0.07 * bump(t, 0, 0.3) + 0.03 * bump(t, 0.2, 0.45) - 0.04 * bump(t, 0.45, 0.75);
        p.lift = LIFT + LIFT_K * (-5 * bump(t, 0, 0.3) + 4 * bump(t, 0.2, 0.5));
        p.bowUp = 0.8 * bump(t, 0.15, 0.75);
        p.lid = 0.18 + 0.55 * bump(t, 0.15, 0.6);
        p.eyes = 1;
        p.eyeKind = 'wide';
        p.look = 0;
        break;
      }
      case 'skid': {
        p.vx *= Math.max(0, 1 - dt * 5);
        p.x += p.vx * dt;
        p.lean = -p.facing * 0.12 * bump(t, 0, 0.45);
        p.squash = 1 - 0.04 * bump(t, 0, 0.45);
        p.turn = p.facing;
        break;
      }
      case 'jump': {
        // 0.0-0.35 crouches low (the legs bend, the box sinks) · 0.35-0.85 pushes off and flies in a
        // low arc, the legs hanging loose · 0.85-1.15 the feet meet the floor first, the box sinks
        // onto them and rises back
        const d = this.jumpDur;
        const a = 0.35;
        const land = d - 0.3;
        const f = this.jumpFrom;
        const to = this.jumpTo;
        const k = seg(t, a, land);
        p.x = lerp(f.x, to.x, k);
        p.y = lerp(f.y, to.y, k);
        p.hop = bump(t, a, land) * this.jumpH;
        p.lift = LIFT + LIFT_K * (-13 * seg(t, 0, a) + 13 * seg(t, a, a + 0.12) - 9 * (t > land ? bump(t, land, d) : 0));
        p.squash = 1 - 0.07 * bump(t, 0.05, a + 0.05) - 0.06 * (t > land ? bump(t, land, d) : 0);
        p.vx = t > a && t < land ? (to.x - f.x) / (land - a) : 0;
        p.vy = 0;
        // facing the way it jumps: turned round during the crouch, never in the air
        if (Math.abs(to.x - f.x) > 5) p.facing = to.x > f.x ? 1 : -1;
        p.turn = lerp(this.jumpTurn, p.facing, seg(t, 0, 0.3));
        p.lean = p.facing * 0.08 * bump(t, a, land);
        p.bowUp = 0.35 * bump(t, a, land + 0.1);
        p.lid = 0;
        // the feet come down where they hang; the next steps put them right
        break;
      }
      case 'dive': {
        p.vx = p.vy = 0;
        p.squash = 1 - 0.15 * bump(t, 0, 0.45);
        p.alpha = 1 - seg(t, 0.35, 0.8);
        p.hop = -12 * seg(t, 0.25, 0.8);
        p.legSpread = 1 - seg(t, 0.05, 0.6);
        break;
      }
      case 'vanish': {
        p.vx = p.vy = 0;
        p.squash = 1 - 0.08 * bump(t, 0, 0.35);
        p.hop = -24 * seg(t, 0.35, 1.2);
        p.alpha = 1 - seg(t, 0.5, 1.2);
        p.legSpread = 1 - seg(t, 0.25, 0.95);
        break;
      }
      case 'open':
      case 'finale': {
        // Caught in a subspace: no eyes, the gift shut. The lid lifts straight up over the box.
        // 'open' (the first two gifts): nothing inside, the lid comes back down.
        // 'finale' (the third): the «2027» badge rises out, hangs over the box and flies off to the
        // award scene; the lid comes back down. The gift stays (no vanishing): afterwards it idles.
        // 0.0-0.4 settles a little lower · 0.4-0.7 a gathering squash · 0.7-1.4 the lid rises ·
        // finale: 1.0-1.8 the badge rises, 1.8-2.3 flies off · the lid down 2.0-2.6 (open: 1.6-2.2)
        p.vx = p.vy = 0;
        p.wave = 0;
        p.eyes = 0;
        p.look = 0;
        p.tremble = 0.25 * bump(t, 0.4, 0.7);
        p.lid = 0;
        p.lidTilt = 0;
        p.lidSpin = 0;
        const badge = this.state === 'finale';
        const down = badge ? 2.0 : 1.6;
        p.lidFly = 40 * seg(t, 0.7, 1.4) * (1 - seg(t, down, down + 0.6));
        p.lift = LIFT + LIFT_K * (-6 * seg(t, 0, 0.4) + 6 * seg(t, down + 0.4, down + 1.0));
        p.squash = 1 - 0.05 * bump(t, 0.4, 0.8) - 0.04 * bump(t, down + 0.5, down + 0.8);
        p.bowUp = 0.25 * bump(t, 0.7, down + 0.3);
        p.badge = badge ? seg(t, 1.0, 1.8) : 0;
        p.badgeFly = badge ? seg(t, 1.8, 2.3) : 0;
        break;
      }
    }
    // A one-shot starts from wherever the last state left the pose (a catch mid-run): its first
    // moments ease out of that pose instead of jumping to the beat sheet's first values.
    if (this.busy && this.state !== 'spawn' && this.from && t < BLEND) {
      const k = seg(t, 0, BLEND);
      for (const ch of BLENDED) (p[ch] as number) = lerp(this.from[ch] as number, p[ch] as number, k);
    }
    if (this.reduced) p.blink = 0;
    r.update(dt);
    if (this.busy && t >= this.length(this.state)) {
      const done = this.onDone;
      this.onDone = null;
      // The box is gone after these (dived into the button, buried in the snow).
      this.state = this.state === 'dive' || this.state === 'vanish' ? 'gone' : 'move';
      this.t = 0;
      done?.();
    }
  }
}
