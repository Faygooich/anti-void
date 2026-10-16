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
 * later: it falls from above him from 0.28, lands on the head at 0.78 and bounces once.
 */
export const APPEAR: GuideClip = {
  seconds: 1.45,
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
    p.bodyY -= 0.04 * bump(t, 0.38, 0.6) + 0.025 * bump(t, 0.78, 0.98);
    if (rig.hat.on) {
      // Falling as things fall: slow at the top, fastest just before it lands.
      const u = seg(t, 0.28, 0.78);
      const fall = 1 - u * u;
      p.hatY += 1.1 * fall * (t < 0.78 ? 1 : 0) + CR.capBounce(t, 0.78, 0.06);
      p.hatRot += F * 0.35 * fall * (t < 0.78 ? 1 : 0);
    }
  },
};
