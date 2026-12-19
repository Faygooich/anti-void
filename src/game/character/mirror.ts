import type { Pose } from './CharacterAnimator';
import type { LimbRig, Rig } from './rig';

/*
 * «Левша»: a gesture made with the other hand. Swapping the arms' angles would not do — the
 * shoulders sit far apart, so a hand meant for the face would land beside it. Instead the pose is
 * mirrored across the Матия's middle, the emote is played on that mirror image looking the other
 * way (F → −F, the rig mirrored too), and the result is mirrored back: the very same gesture, made
 * with the left hand where it was made with the right, still facing where she faces.
 */

/** Mirrors the pose in place across the vertical through the hips. Its own inverse. */
export function mirrorPose(p: Pose): void {
  const swap = (a: keyof Pose, b: keyof Pose, negate: boolean) => {
    const x = p[a] as number;
    const y = p[b] as number;
    (p[a] as number) = negate ? -y : y;
    (p[b] as number) = negate ? -x : x;
  };
  swap('armL', 'armR', true);
  swap('armLBend', 'armRBend', true);
  swap('armLScale', 'armRScale', false);
  swap('armLElbow', 'armRElbow', false);
  swap('armLLayer', 'armRLayer', false);
  swap('legL', 'legR', true);
  swap('legLBend', 'legRBend', true);
  swap('legLScale', 'legRScale', false);
  swap('legLTurn', 'legRTurn', true);
  swap('legLX', 'legRX', true);
  swap('legLLayer', 'legRLayer', false);
  p.bodyRot = -p.bodyRot;
  p.headRot = -p.headRot;
  p.tail = -p.tail;
  p.figureRot = -p.figureRot;
  p.hatX = -p.hatX;
  p.hatRot = -p.hatRot;
}

const flip = (l: LimbRig): LimbRig => ({ ...l, x: -l.x });
const mirrored = new WeakMap<Rig, Rig>();

/** The rig of the mirror image: the left limbs where the right ones were, and the other way round. */
export function mirrorRig(r: Rig): Rig {
  let m = mirrored.get(r);
  if (!m) {
    m = {
      ...r,
      armL: flip(r.armR),
      armR: flip(r.armL),
      legL: flip(r.legR),
      legR: flip(r.legL),
      torso: { ...r.torso, left: -r.torso.right, right: -r.torso.left },
      head: { ...r.head, x: -r.head.x },
      neck: { ...r.neck, x: -r.neck.x },
      hat: { ...r.hat, x: -r.hat.x, ax: 1 - r.hat.ax },
    };
    mirrored.set(r, m);
  }
  return m;
}
