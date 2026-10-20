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
    // Without a cap of its own (capFrom 0) it is over once he has settled.
    seconds: capFrom > 0 ? Math.max(1.45, lands + 0.6) : 1.45,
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

/** His entrance in the spotlight: he comes out of a point bareheaded (the cap comes later: CAP_DROP). */
export const ENTRANCE = appearClip(99, 0);

/**
 * The cap comes down the beam from above the screen like a leaf - swinging from side to side, tilting
 * into each swing - and settles on his head (no bounce: the author asked it to just land).
 * 0.0-2.9 it drifts down · 2.9 on his head.
 */
const CAP_FROM = 7.5;
const LANDS = 2.9;
export const CAP_DROP: GuideClip = {
  seconds: LANDS,
  rings: [],
  apply(p, t, F, rig) {
    if (!rig.hat.on) return;
    const down = 1 - seg(t, 0, LANDS);
    // Slowing as it comes, so it settles rather than hits.
    const height = CAP_FROM * down * down * (0.4 + 0.6 * down) + CAP_FROM * 0.0;
    const ph = t * Math.PI * 1.1;
    p.hatY += height;
    p.hatX += 0.55 * down * Math.sin(ph);
    p.hatRot += F * 0.5 * down * Math.cos(ph);
  },
};

/**
 * A wink as anime draws it, over the half second of the winking face: the head tips toward the
 * viewer and to one side, a quick little nod with it, and back.
 */
export const WINK: GuideClip = {
  seconds: 0.6,
  rings: [],
  apply(p, t, F) {
    const k = KB.span(t, 0, 0.12, 0.38, 0.6);
    p.headRot += F * (0.14 * k - 0.05 * bump(t, 0.1, 0.3));
    p.headY -= 0.025 * bump(t, 0.06, 0.3);
    p.bodyRot += F * 0.03 * k;
  },
};

/**
 * «...он машет руками и рассеивает их»: shooing the flies off. 0.0-0.2 both arms come up and out,
 * then three quick fanning waves (the lead hand a beat ahead of the other), a little shake of the head,
 * hands back on the knees by 1.3.
 */
export const SHOO: GuideClip = {
  seconds: 1.3,
  rings: [],
  apply(p, t, F, rig) {
    void rig;
    const lead = CR.lead(F);
    const trail = CR.trail(F);
    const up = KC.pulse(t, 0.02, 1.25, 0.2, 0.3);
    const fan = (lag: number) => Math.sin(Math.max(0, t - 0.2 - lag) * Math.PI * 2 * 2.6) * seg(t, 0.15, 0.3) * (1 - seg(t, 0.95, 1.15));
    armTo(p, lead, sideSign(lead) * (1.35 + 0.45 * fan(0)), 0, up);
    armTo(p, trail, sideSign(trail) * (1.35 + 0.45 * fan(0.08)), 0, up);
    p.headRot += F * 0.06 * Math.sin(t * 14) * seg(t, 0.2, 0.35) * (1 - seg(t, 0.85, 1.05));
  },
};
