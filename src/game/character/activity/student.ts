import { mix, seg } from '../animMath';
import type { EmoteDef, Pose } from '../CharacterAnimator';
import * as KM from '../emoteKit/mime';
import { add, ahead, armLen, book, dots, holdBook, holdNotebook, holdPhone, laps, notebook, pageTurn, pen, penTo, phone, route, within } from './kit';
import type { ActivitySet } from './types';

/*
 * Изучающий людей — does it all by the instructions, slightly wrong: too even, too exact. The
 * hands mirror each other on purpose (the lab's "mirror" hint stays), timing is exact to the
 * frame (no randomness), and every now and then the head tips and freezes — analysing.
 */

/** A snap of the head to one side, held exactly, and back — "analysis". */
const analyse = (c: number, at: number, hold: number) => KM.click(c, at, 0.15) - KM.click(c, at + hold, 0.16);

/** The head set, not added: his stance keeps it level, and the loops keep it exact. */
const head = (p: Pose, rot: number, k: number) => {
  p.headRot = mix(p.headRot, rot, k);
};

const build: EmoteDef = {
  seconds: 4,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // Both hands, mirrored, carry a thing along a grid: out (0.3–0.8), up one row (0.9–1.3), in to
    // its place (1.4–1.8), held · the head snaps 30° over and freezes (2.0–3.0) · the hands go back
    // the same way (3.1–3.9). Straight lines, exact holds.
    const { rig, F, k } = e;
    const L = armLen(rig);
    const { c } = laps(e.t, 4);
    const mid = ahead(rig, F, 0.5, -0.6);
    const x = seg(c, 0.3, 0.8) * (1 - seg(c, 3.5, 3.9));
    const y = seg(c, 0.9, 1.3) * (1 - seg(c, 3.1, 3.5));
    const ctr = add(mid, F * 0.18 * L * x, 0.28 * L * y);
    const half = 0.14 * L * (1 - 0.3 * seg(c, 1.4, 1.8) * (1 - seg(c, 3.1, 3.3)));
    route(p, rig, 'R', F, k, 0, [[0, add(ctr, F * half, 0)]], { hint: { x: 0.7, y: -1 } });
    route(p, rig, 'L', F, k, 0, [[0, within(rig, 'L', add(ctr, -F * half, 0), 0.97)]], { hint: { x: -0.7, y: -1 } });
    head(p, F * -0.1 + 0.5 * analyse(c, 2.0, 1.0), k);
  },
};

const write: EmoteDef = {
  seconds: 5,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // Takes notes on people: perfectly even letters (0–2.6) · the head snaps round to «the subject»
    // and freezes, exactly two seconds (2.6–4.6) · snaps back, writes on.
    const { rig, F, k } = e;
    const pad = notebook(rig, F);
    holdNotebook(p, rig, F, k, pad);
    const { n, c } = laps(e.t, 5);
    const wt = n * 2.9 + Math.min(c, 2.6) + Math.max(0, c - 4.7);
    // Even: no easing along the line, the loops like a machine's.
    penTo(p, rig, F, k, pen(rig, F, pad, wt * 0.87, { line: 1.3, ret: 0.2, size: 0.9 }));
    const look = analyse(c, 2.6, 2.0);
    head(p, F * (-0.26 + 0.36 * look), k);
  },
};

const read: EmoteDef = {
  seconds: 3,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // A scanner: the head goes down the page in exactly equal steps (every 0.4 s), and every three
    // seconds exactly the page turns, quick and neat.
    const { rig, F, k } = e;
    const { c } = laps(e.t, 3);
    const u = c < 2.4 ? 0 : c < 2.7 ? (c - 2.4) / 0.3 : Math.min(2, 1 + (c - 2.7) / 0.3);
    holdBook(p, rig, F, k, k, book(rig, F), pageTurn(rig, F, u));
    let step = 0;
    for (let i = 1; i < 6; i++) step += KM.click(c, i * 0.4, 0.08);
    step *= 1 - KM.click(c, 2.45, 0.2);
    head(p, F * (-0.12 - 0.028 * step), k);
  },
};

const type: EmoteDef = {
  seconds: 4,
  loop: true,
  ease: 0.3,
  apply(p, e) {
    // Taps at an inhumanly even rate, left-right-left-right (0–2.4) · stops dead · the head tips
    // over (2.5–3.5, frozen) · and on, as if nothing happened.
    const { rig, F, k } = e;
    const { c } = laps(e.t, 4);
    const on = 1 - seg(c, 2.35, 2.42) + seg(c, 3.55, 3.65);
    const i = Math.floor(e.t * 5);
    const u = e.t * 5 - i;
    const press = KM.arch(u, 0, 0.55) * on;
    holdPhone(p, rig, F, k, phone(rig, F), { L: i % 2 ? 0 : press, R: i % 2 ? press : 0 });
    head(p, F * -0.28 - 0.45 * analyse(c, 2.5, 1.0), k);
    dots(e, 2, 0.5, c > 2.3 && c < 3.7);
  },
};

export const STUDENT: ActivitySet = { build, write, read, type };
