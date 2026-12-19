import { mix, seg } from '../animMath';
import type { EmoteDef } from '../CharacterAnimator';
import * as TS from '../emoteKit/tsundere';
import { add, aimAt, armLen, book, dots, holdBook, holdNotebook, holdPhone, KT, lap, notebook, pageTurn, pen, penTo, phone, ready, span, taps } from './kit';
import type { ActivitySet } from './types';

/*
 * Цундере — not that she wants to be doing it. One hand does the work while the other stays in
 * the cross (the stance keeps it there; the loop doesn't touch it); she looks away from what she
 * made, then checks it on the sly; she hides behind the book and hides the phone when looked at.
 * The way in and out is the envelope, as for Спокойный: the arms leave the cross while clear of
 * the torso.
 */

const build: EmoteDef = {
  seconds: 4.8,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // A lap of 4.8 s, the lead hand only: 0.1–0.5 picks a thing up without bending much · 0.7–1.4
    // carries it up on an arc · 1.4–1.85 sets it down (a press, held) · 2.2–2.75 back into the cross,
    // chin up and away from it (held) · 3.15–3.5 a quick look down at it, held, chin up again ·
    // 4.2–4.8 the hand comes out again.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c, h } = lap(e.t, 4.8);
    const a = TS.lead(F);
    const s = a === 'R' ? 1 : -1;
    const hint = { x: 0.7 * s, y: -1 };
    const aimA = (pt: { x: number; y: number }) => aimAt(rig, a, pt, F, hint);
    const readyA = ready(rig, a, F);
    const pick = KT.front(rig, a, F, 0.55, -0.95);
    const place = KT.front(rig, a, F, 0.85, -0.15 + 0.22 * (h - 0.5));
    const pressed = add(place, 0, -0.05 * L);
    const crossed = KT.aim(rig, a, TS.crossPoint(rig, a), F, { x: s, y: -0.55 });
    const arm = KT.armRoute(c, [
      [0, aimA(readyA)],
      [0.5, aimA(pick)],
      [0.7, aimA(pick)],
      [1.05, aimA(add(KT.lerpPt(pick, place, 0.5), F * 0.16 * L, 0.12 * L))],
      [1.4, aimA(place)],
      [1.6, aimA(pressed)],
      [1.85, aimA(pressed)],
      [2.75, crossed],
      [4.2, crossed],
      [4.8, aimA(readyA)],
    ]);
    KT.setArm(p, a, arm, k, c > 2.4 && c < 4.45 ? 1 : 0);
    // Eyes on the work except from 2.3 to 4.3 (continuous across the lap's seam).
    const work = 1 - seg(c, 1.85, 2.3) * (1 - seg(c, 4.3, 4.75));
    const away = span(c, 2.2, 2.7, 3.1, 3.3) + span(c, 3.55, 3.8, 4.25, 4.6);
    const check = span(c, 3.15, 3.35, 3.5, 3.7);
    p.headRot += F * (-0.14 * work + 0.1 * away - 0.14 * check) * k;
    p.bodyRot += F * (-0.08 * work + 0.03 * away) * k;
    p.squash += 0.012 * away * k;
  },
};

const write: EmoteDef = {
  seconds: 5.6,
  loop: true,
  ease: 0.5,
  apply(p, e) {
    // The notebook in the left hand, the pen in the right going fast and hard (0–3.0) · the pen
    // lifts, the head comes up and looks round — anyone watching? (3.0–3.6, held) · scratches out
    // the last line in quick zigzags (3.7–4.5) · writes on (4.6–).
    const { rig, F, k } = e;
    const L = armLen(rig);
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = lap(e.t, 5.6);
    const writeT = (n * 4.0 + Math.min(c, 3.0) + Math.max(0, c - 4.6)) * 1.5;
    const at = pen(rig, F, pad, writeT);
    const look = span(c, 3.0, 3.25, 3.5, 3.7);
    const scratch = span(c, 3.65, 3.75, 4.45, 4.6);
    const zig = Math.sin((c - 3.7) * Math.PI * 2 * 4.5);
    const scratched = add(pad, F * 0.1 * L * zig, 0.04 * L);
    penTo(p, rig, F, k, add(mix2(at, scratched, scratch), -F * 0.03 * L * look, 0.07 * L * look));
    p.headRot += F * (-0.26 + 0.3 * look + 0.06 * scratch) * k;
    p.bodyRot += F * (-0.05 + 0.04 * look) * k;
  },
};

/** Between two points. */
const mix2 = (a: { x: number; y: number }, b: { x: number; y: number }, u: number) => ({ x: mix(a.x, b.x, u), y: mix(a.y, b.y, u) });

const read: EmoteDef = {
  seconds: 6,
  loop: true,
  ease: 0.55,
  apply(p, e) {
    // The book held up high, the face behind it; a line at a time · 2.4–3.0 it comes down a little
    // and she peeks over the top (held) · 3.4–3.9 back up · 4.5–5.5 turns the page.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = lap(e.t, 6);
    const peek = span(c, 2.4, 3.0, 3.4, 3.9);
    const mid = add(book(rig, F, 0.5, -0.5), 0, -0.14 * L * peek + 0.006 * L * Math.sin(e.t * 1.3));
    const u = c < 4.5 ? 0 : c < 5.2 ? (c - 4.5) / 0.7 : c < 5.3 ? 1 : 1 + (c - 5.3) / 0.5;
    holdBook(p, rig, F, k, k, mid, pageTurn(rig, F, Math.min(2, u)));
    let line = 0;
    for (let i = 1; i < 4; i++) line += seg(c, i * 0.7 - 0.25, i * 0.7);
    // Back at the top of the new page by the end of the lap (the seam is seamless).
    p.headRot += F * (-0.04 - 0.02 * line * (1 - peek) * (1 - seg(c, 4.5, 5.6)) + 0.14 * peek) * k;
    p.headY += 0.01 * peek * k;
  },
};

const type: EmoteDef = {
  seconds: 5.8,
  loop: true,
  ease: 0.45,
  apply(p, e) {
    // A phone held close, thumbs going fast · 3.6–4.0 she hides it against her chest, chin up and
    // away — nothing to see here (held) · 4.8–5.3 back to typing.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = lap(e.t, 5.8);
    const hide = span(c, 3.6, 4.0, 4.8, 5.3);
    const tp = taps(e.t, 7, 1.2);
    const quiet = 1 - hide;
    const at = add(phone(rig, F, 0.2, -0.82), -F * 0.12 * L * hide, 0.2 * L * hide);
    holdPhone(p, rig, F, k, at, { L: tp.L * quiet, R: tp.R * quiet });
    p.headRot += F * (-0.28 + 0.48 * hide + 0.01 * Math.sin(e.t * 2.3)) * k;
    p.bodyRot += F * (-0.04 + 0.06 * hide) * k;
    p.squash += 0.015 * hide * k;
    dots(e, 2.0, 0.6, hide > 0.2);
  },
};

export const TSUNDERE: ActivitySet = { build, write, read, type };
