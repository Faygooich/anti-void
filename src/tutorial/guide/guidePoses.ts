import { bump, mix, seg } from '../../game/character/animMath';
import type { Pose } from '../../game/character/CharacterAnimator';
import * as KB from '../../game/character/emoteKit/base';
import * as CR from '../../game/character/emoteKit/cereteel';
import * as KC from '../../game/character/emoteKit/counter';
import { armTo, reach, sideSign } from '../../game/character/poseKit';
import type { Rig } from '../../game/character/rig';

/*
 * The tutorial guide's own two moves, a pose layer over his usual manner (not emotes of the game:
 * nobody else plays them, so they need no id, no name and nothing on the network). A Witch of Void
 * going somewhere far does not walk: he gathers himself into a point and is gone, and comes out of
 * a point where he is wanted, the cap dropping onto his head a moment later.
 */

export interface GuideClip {
  seconds: number;
  /** Times (on the clip's clock) of the rings he leaves, for the renderer's effects. */
  rings: readonly number[];
  apply(p: Pose, t: number, F: number, rig: Rig): void;
}

/** Shrinks the whole figure toward the floor under it (the seat sinks the figure by bodyY). */
function shrink(p: Pose, scale: number): void {
  p.figurePivot = -p.bodyY;
  p.figureScale *= scale;
}

/**
 * Gone: 0.00 rest → 0.04–0.22 he gathers (a small squat, hands pulled in to the chest, chin down) →
 * 0.20–0.50 he shrinks to a point on the floor, the cap with him; a ring at 0.44. Held gone after.
 */
export const VANISH: GuideClip = {
  seconds: 0.56,
  rings: [0.44],
  apply(p, t, F, rig) {
    const gather = seg(t, 0.04, 0.22);
    p.squash += -0.07 * gather;
    reach(p, rig, 'L', CR.chest(rig, F, 'L'), F, gather);
    reach(p, rig, 'R', CR.chest(rig, F, 'R'), F, seg(t, 0.07, 0.24));
    p.headRot += F * -0.12 * gather;
    shrink(p, mix(1, 0.02, seg(t, 0.2, 0.5)));
  },
};

/**
 * Here: 0.00 a point → 0.04–0.34 he pops up out of it a touch too big (ring at 0.04) and settles by
 * 0.55, arms flying out wide - ta-da - held to 0.9 and back on the knees by 1.35. The cap comes
 * later: it falls from `capFrom` units above him from `capAt` and lands 0.5 s on, bouncing once.
 */
export function appearClip(capAt: number, capFrom: number): GuideClip {
  const lands = capAt + 0.5;
  return {
    seconds: Math.max(1.45, lands + 0.6),
    rings: [0.04],
    apply(p, t, F, rig) {
      shrink(p, mix(0.02, 1, KC.back(t, 0.04, 0.55, 1.6)));
      const lead = CR.lead(F);
      const trail = CR.trail(F);
      // The lead arm opens first, the other a beat later: two hands that are not a mirror.
      armTo(p, lead, sideSign(lead) * 1.5, 0, KC.pulse(t, 0.18, 1.3, 0.24, 0.45));
      armTo(p, trail, sideSign(trail) * 1.5, 0, KC.pulse(t, 0.24, 1.35, 0.24, 0.45));
      p.headRot += F * 0.12 * KB.span(t, 0.2, 0.45, 0.85, 1.3);
      // A little dip as he lands at full size, and when the cap hits.
      p.bodyY -= 0.04 * bump(t, 0.38, 0.6) + 0.025 * bump(t, lands, lands + 0.2);
      // capFrom 0: the cap is someone else's business (the entrance brings it down itself).
      if (rig.hat.on && capFrom > 0) {
        // Falling as things fall: slow at the top, fastest just before it lands.
        const u = seg(t, capAt, lands);
        const fall = t < lands ? 1 - u * u : 0;
        p.hatY += capFrom * fall + CR.capBounce(t, lands, 0.06);
        p.hatRot += F * 0.35 * fall;
      }
    },
  };
}

/** Coming out somewhere on the way: the cap close behind him. */
export const APPEAR = appearClip(0.28, 1.1);

/**
 * His entrance in the spotlight: he comes out of a point bareheaded; then his cap comes down the beam
 * from above the screen like a leaf - swinging from side to side, tilting into each swing, slowing at
 * the ends of a swing - and lands on his head with a little bounce.
 * 0.00-1.35 he appears (ta-da) without the cap · 1.0-3.9 the cap drifts down · 3.9 lands.
 */
const CAP_FROM = 7.5;
const DRIFT_AT = 1.0;
const LANDS = 3.9;
export const ENTRANCE: GuideClip = {
  seconds: LANDS + 0.6,
  rings: [0.04],
  apply(p, t, F, rig) {
    const bare = appearClip(99, 0);
    bare.apply(p, Math.min(t, 1.45), F, rig);
    if (!rig.hat.on) return;
    if (t >= LANDS) {
      p.hatY += CR.capBounce(t, LANDS, 0.07);
      return;
    }
    // Out of sight above until it starts to fall; down at an easing pace, faster at the start.
    const u = seg(t, DRIFT_AT, LANDS);
    const down = 1 - u;
    // It still has some speed when it reaches the head (a falling thing does not stop in the air).
    const height = CAP_FROM * down * (0.7 + 0.3 * down);
    // Swings: about three, wide at first and narrowing as it nears his head.
    const ph = (t - DRIFT_AT) * Math.PI * 1.1;
    const width = 0.55 * down;
    // Not there at all until it starts to fall (it would show by him while he is still small).
    if (t < DRIFT_AT) p.hatScale = 0;
    p.hatY += t < DRIFT_AT ? CAP_FROM : height;
    p.hatX += width * Math.sin(ph);
    p.hatRot += F * 0.5 * down * Math.cos(ph);
  },
};
