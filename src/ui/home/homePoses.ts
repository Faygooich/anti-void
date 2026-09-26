import { mix } from '../../game/character/animMath';
import type { Pose } from '../../game/character/CharacterAnimator';
import { armTo, behindBack, handOnChest, handOnHip } from '../../game/character/poseKit';
import type { Rig } from '../../game/character/rig';
import type { Dangle } from './homeBodyTemper';

/*
 * Whole-body poses the home screen's Матия takes that no emote has: hanging from a hand that
 * picked it up, sitting (on the floor, on an edge with the legs over it, on an invisible chair),
 * lying sprawled after a hard landing, hanging from a bar. Each blends in by `k`, over whatever
 * the animator made, so it starts and ends smoothly. Angles: 0 hangs down, + turns
 * counter-clockwise, F = which way the artwork looks (see poseKit.ts).
 */

type LegKey = 'legL' | 'legR';

/** Held up in the air. `sway` swings the limbs like a pendulum; `t` is a clock for kicking. */
export function dangle(p: Pose, rig: Rig, F: number, k: number, style: Dangle, sway: number, t: number, resist: boolean): void {
  if (k <= 0) return;
  const s = style === 'still' ? 0 : style === 'limp' ? sway * 1.5 : sway;
  p.plantLegs = mix(p.plantLegs, 0, k);
  armTo(p, 'L', -0.18 + s, 0, k);
  armTo(p, 'R', 0.18 + s, 0, k);
  let legL = 0.08 + s * 0.6;
  let legR = -0.08 + s * 0.6;
  switch (style) {
    case 'limp':
      p.headRot = mix(p.headRot, -F * 0.5 + s * 0.3, k);
      break;
    case 'curl':
      handOnChest(p, rig, 'L', F, k);
      handOnChest(p, rig, 'R', F, k);
      legL = F * 0.9;
      legR = F * 0.75;
      p.legLBend = mix(p.legLBend, -F * 1.1, k);
      p.legRBend = mix(p.legRBend, -F * 1.1, k);
      break;
    case 'airplane':
      armTo(p, 'L', -1.57 + s * 0.3, 0, k);
      armTo(p, 'R', 1.57 + s * 0.3, 0, k);
      p.bodyRot = mix(p.bodyRot, p.bodyRot - s * 0.4, k);
      break;
    case 'crossed':
      behindBack(p, rig, F, k);
      break;
    case 'heaven':
      armTo(p, 'L', -2.5, 0, k);
      armTo(p, 'R', 2.5, 0, k);
      p.headRot = mix(p.headRot, F * 0.35, k);
      break;
    case 'rope':
      // One hand up on an invisible rope.
      armTo(p, 'R', 2.95, 0, k);
      armTo(p, 'L', -0.4, 0, k * 0.8);
      break;
    case 'run':
      legL = 0.7 * Math.sin(t * 11);
      legR = -legL;
      armTo(p, 'L', -0.3 - 0.6 * Math.sin(t * 11), 0, k);
      armTo(p, 'R', 0.3 - 0.6 * Math.sin(t * 11), 0, k);
      break;
    case 'kick':
      legL = 0.6 * Math.sin(t * 17);
      legR = 0.6 * Math.sin(t * 13 + 1);
      armTo(p, 'L', -1.2 + 0.8 * Math.sin(t * 15), 0, k);
      armTo(p, 'R', 1.2 + 0.8 * Math.sin(t * 12), 0, k);
      break;
    case 'pose':
      handOnHip(p, rig, 'L', F, k);
      armTo(p, 'R', 2.3, 0, k);
      legL = F * 0.35;
      break;
    case 'walk':
      legL = 0.35 * Math.sin(t * 4);
      legR = -legL;
      armTo(p, 'L', F * 1.45, 0, k);
      armTo(p, 'R', F * 1.4, 0, k);
      break;
  }
  if (resist && style !== 'run' && style !== 'kick') {
    // Wriggling to get free.
    legL += 0.55 * Math.sin(t * 16);
    legR += 0.55 * Math.sin(t * 16 + 2.4);
  }
  p.legL = mix(p.legL, legL, k);
  p.legR = mix(p.legR, legR, k);
  if (style !== 'curl') {
    p.legLBend = mix(p.legLBend, 0, k);
    p.legRBend = mix(p.legRBend, 0, k);
  }
  p.frameState = 'jump';
}

/** Leg length (the Матия's own units), for lowering the body into a seat. */
const legLength = (rig: Rig) => (rig.legL.length + rig.legR.length) / 2;

/**
 * Sitting. 'floor': legs straight out in front. 'edge': on the edge of something, legs hanging
 * over it and swinging. 'chair': the mime's invisible chair — knees bent, nothing under it.
 */
export function sit(p: Pose, rig: Rig, F: number, k: number, kind: 'floor' | 'edge' | 'chair', t: number, height: number): void {
  if (k <= 0) return;
  // Rig lengths are in the Матия's own units; the body offset is in metres.
  const L = legLength(rig) * height;
  p.plantLegs = mix(p.plantLegs, 0, k);
  const set = (key: LegKey, v: number) => (p[key] = mix(p[key], v, k));
  if (kind === 'floor') {
    // Hips down to the floor, legs forward.
    p.bodyY = mix(p.bodyY, p.bodyY - L * 0.95, k);
    set('legL', F * 1.45);
    set('legR', F * 1.35);
    p.legLBend = mix(p.legLBend, 0, k);
    p.legRBend = mix(p.legRBend, 0, k);
    // Hands on the floor behind.
    armTo(p, 'L', -F * 0.5, 0, k * 0.8);
    armTo(p, 'R', -F * 0.35, 0, k * 0.8);
  } else if (kind === 'edge') {
    // Hips on the edge: thighs forward along the top, shins curling down over it and swinging.
    p.bodyY = mix(p.bodyY, p.bodyY - L * 0.95, k);
    set('legL', F * (1.3 + 0.1 * Math.sin(t * 2.1)));
    set('legR', F * (1.2 + 0.1 * Math.sin(t * 2.1 + 2)));
    p.legLBend = mix(p.legLBend, -F * (1.3 + 0.12 * Math.sin(t * 2.1)), k);
    p.legRBend = mix(p.legRBend, -F * (1.3 + 0.12 * Math.sin(t * 2.1 + 2)), k);
    // Hands on the edge beside the hips.
    armTo(p, 'L', -F * 0.3, 0, k * 0.8);
    armTo(p, 'R', -F * 0.2, 0, k * 0.8);
  } else {
    // Thighs level, shins straight down: sitting on nothing.
    p.bodyY = mix(p.bodyY, p.bodyY - L * 0.45, k);
    set('legL', F * 1.5);
    set('legR', F * 1.4);
    p.legLBend = mix(p.legLBend, -F * 1.45, k);
    p.legRBend = mix(p.legRBend, -F * 1.45, k);
    armTo(p, 'L', F * 1.1, 0, k * 0.7);
    armTo(p, 'R', F * 1.2, 0, k * 0.7);
  }
}

/** Lying on the back, arms flung out (sprawled after a hard landing, or asleep on a card). */
export function lie(p: Pose, F: number, k: number, t: number): void {
  if (k <= 0) return;
  p.figureRot = mix(p.figureRot, F * 1.45, k);
  p.figurePivot = mix(p.figurePivot, 0.1, k);
  p.figureY = mix(p.figureY, 0.14, k);
  armTo(p, 'L', -F * 0.3, 0, k);
  armTo(p, 'R', F * 2.6, 0, k);
  p.legL = mix(p.legL, F * 0.12, k);
  p.legR = mix(p.legR, -F * 0.1, k);
  p.squash += 0.02 * Math.sin(t * 1.3) * k;
}

/** Hanging from a bar by both hands, legs swinging. */
export function hang(p: Pose, k: number, swing: number, t: number): void {
  if (k <= 0) return;
  p.plantLegs = mix(p.plantLegs, 0, k);
  armTo(p, 'L', -2.95, 0, k);
  armTo(p, 'R', 2.95, 0, k);
  p.legL = mix(p.legL, swing + 0.1 * Math.sin(t * 1.7), k);
  p.legR = mix(p.legR, swing - 0.08 + 0.1 * Math.sin(t * 1.7 + 1), k);
  p.bodyRot = mix(p.bodyRot, -swing * 0.3, k);
  p.frameState = 'jump';
}
