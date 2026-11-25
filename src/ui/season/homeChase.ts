/**
 * The home screen's gifts (New Year 2027): how each one wanders and runs from the pointer. Pure
 * (no DOM, no time of its own), so the chase is tested without a browser; HomeGifts feeds it the
 * pointer and turns its wish into the gift's walk. Screen px and seconds.
 *
 * The numbers are the prototype's (artifacts/new-year-2027/event-flow.md §2), slowed down where
 * the author asked the gift to move calmer:
 * - mouse: closer than 170 px scares it (a fast move towards it is seen 0.25 s ahead); it dashes
 *   away for 1.1 s, steering clear of the screen's edges;
 * - touch: no hovering, so it only takes fright at a tap that missed it by less than 210 px;
 * - after 3 dashes in a row it is tired and stands panting for 2.2 s (easy to click then);
 * - every 10 s of chase it is 10% slower, never under 55%.
 */

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ChasePointer {
  x: number;
  y: number;
  /** px/s, smoothed. */
  vx: number;
  vy: number;
  /** Over the page (a mouse); a finger is only "there" while it taps. */
  present: boolean;
  touch: boolean;
}

export type ChaseMode = 'pause' | 'wander' | 'notice' | 'dash' | 'tired';

export interface ChaseGift {
  x: number;
  y: number;
  mode: ChaseMode;
  /** Seconds left in the mode (pause, dash, tired). */
  left: number;
  target: { x: number; y: number };
  /** The dash's way, a unit vector. */
  dir: { x: number; y: number };
  /** Dashes in a row (3 = tired). */
  dashes: number;
  /** Seconds spent being chased (slows it down). */
  chased: number;
}

export const CHASE = {
  scareMouse: 170,
  scareTouch: 210,
  /** How far ahead a moving mouse is seen, s. */
  lookAhead: 0.25,
  dash: 1.1,
  dashSpeed: 250,
  wanderSpeed: 50,
  tiredAfter: 3,
  tired: 2.2,
  slowEvery: 10,
  slowBy: 0.1,
  slowest: 0.55,
  /** Two gifts keep this far apart. */
  apart: 80,
  /** How close to an edge counts as cornered for the dash's way. */
  edge: 60,
} as const;

export function newChaseGift(x: number, y: number, rand: () => number): ChaseGift {
  return { x, y, mode: 'pause', left: 0.5 + rand() * 2, target: { x, y }, dir: { x: 1, y: 0 }, dashes: 0, chased: 0 };
}

/** The share of its full speed a gift runs at after being chased that long. */
export function chaseSlow(chased: number): number {
  return Math.max(CHASE.slowest, 1 - CHASE.slowBy * Math.floor(chased / CHASE.slowEvery));
}

const inside = (b: Bounds, x: number, y: number) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Whether a (mouse) pointer is close enough to scare a gift standing at x, y. */
export function mouseScares(g: { x: number; y: number }, p: ChasePointer): boolean {
  if (!p.present || p.touch) return false;
  const near = Math.hypot(p.x - g.x, p.y - g.y);
  const ahead = Math.hypot(p.x + p.vx * CHASE.lookAhead - g.x, p.y + p.vy * CHASE.lookAhead - g.y);
  return Math.min(near, ahead) < CHASE.scareMouse;
}

/**
 * The best way to run from (px, py): of 12 directions, the one most away from it that leaves room
 * before an edge, not too sharp a turn from the way it ran before.
 */
export function fleeDir(g: ChaseGift, px: number, py: number, b: Bounds): { x: number; y: number } {
  let ax = g.x - px;
  let ay = g.y - py;
  const len = Math.hypot(ax, ay) || 1;
  ax /= len;
  ay /= len;
  let best = { x: ax, y: ay };
  let bestScore = -Infinity;
  const reach = CHASE.dashSpeed * CHASE.dash * 0.6;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const dx = Math.cos(a);
    // the floor is seen from the side: running up or down the screen is slower than across
    const dy = Math.sin(a) * 0.7;
    const ex = g.x + dx * reach;
    const ey = g.y + dy * reach;
    // room before the edges along the way (0 = it would hit one)
    const room = Math.min(ex - b.x0, b.x1 - ex, ey - b.y0, b.y1 - ey);
    let score = dx * ax + dy * ay;
    if (room < 0) score -= 2 + -room / CHASE.edge;
    else if (room < CHASE.edge) score -= (CHASE.edge - room) / CHASE.edge;
    score += 0.15 * (dx * g.dir.x + dy * g.dir.y);
    if (score > bestScore) {
      bestScore = score;
      best = { x: dx, y: dy };
    }
  }
  const n = Math.hypot(best.x, best.y) || 1;
  return { x: best.x / n, y: best.y / n };
}

/**
 * Frightens a gift (a tap that missed it): it notices first unless it is already running or too
 * tired. True = it took fright now (play the notice).
 */
export function scare(g: ChaseGift): boolean {
  if (g.mode !== 'pause' && g.mode !== 'wander') return false;
  g.mode = 'notice';
  return true;
}

/** The tap of a finger at (x, y) that missed the gifts: those near enough take fright. */
export function tapScares(g: { x: number; y: number }, x: number, y: number): boolean {
  return Math.hypot(x - g.x, y - g.y) < CHASE.scareTouch;
}

function pickTarget(g: ChaseGift, b: Bounds, rand: () => number): void {
  // a short walk somewhere near, not across the whole screen
  for (let i = 0; i < 8; i++) {
    const x = g.x + (rand() - 0.5) * 420;
    const y = g.y + (rand() - 0.5) * 160;
    if (inside(b, x, y)) {
      g.target = { x, y };
      return;
    }
  }
  g.target = { x: (b.x0 + b.x1) / 2 + (rand() - 0.5) * 100, y: (b.y0 + b.y1) / 2 };
}

export interface ChaseStep {
  /** The velocity the gift wants, px/s. */
  vx: number;
  vy: number;
  /** It has just taken fright: play the notice; the dash starts when it is over (`busy` false again). */
  noticed: boolean;
}

/**
 * One step of a gift's chase (`busy` = its one-shot animation is playing, it stands for it). The
 * caller moves the gift by the velocity (its walk does) and puts its new place back into x, y.
 */
export function chaseStep(g: ChaseGift, dt: number, p: ChasePointer, b: Bounds, others: readonly ChaseGift[], rand: () => number, busy = false): ChaseStep {
  const out: ChaseStep = { vx: 0, vy: 0, noticed: false };
  if ((g.mode === 'pause' || g.mode === 'wander') && mouseScares(g, p)) {
    g.mode = 'notice';
    out.noticed = true;
    return out;
  }
  switch (g.mode) {
    case 'pause':
      g.left -= dt;
      if (g.left <= 0) {
        pickTarget(g, b, rand);
        g.mode = 'wander';
      }
      break;
    case 'wander': {
      const dx = g.target.x - g.x;
      const dy = g.target.y - g.y;
      const d = Math.hypot(dx, dy);
      if (d < 8) {
        g.mode = 'pause';
        g.left = 1 + rand() * 2.5;
        g.dashes = 0;
        break;
      }
      out.vx = (dx / d) * CHASE.wanderSpeed;
      out.vy = (dy / d) * CHASE.wanderSpeed * 0.7;
      break;
    }
    case 'notice':
      // the caller plays the one-shot; the dash starts once it is over
      if (!busy) startDash(g, p, b);
      break;
    case 'dash': {
      g.left -= dt;
      g.chased += dt;
      // keep turning away while it runs (the pointer follows), never into an edge
      if (p.present || p.touch) {
        const d = fleeDir(g, p.x, p.y, b);
        g.dir = { x: g.dir.x + (d.x - g.dir.x) * Math.min(1, dt * 3), y: g.dir.y + (d.y - g.dir.y) * Math.min(1, dt * 3) };
        const n = Math.hypot(g.dir.x, g.dir.y) || 1;
        g.dir = { x: g.dir.x / n, y: g.dir.y / n };
      }
      const v = CHASE.dashSpeed * chaseSlow(g.chased);
      out.vx = g.dir.x * v;
      out.vy = g.dir.y * v;
      if (g.left <= 0) {
        g.dashes++;
        if (g.dashes >= CHASE.tiredAfter) {
          g.mode = 'tired';
          g.left = CHASE.tired;
          g.dashes = 0;
        } else if (mouseScares(g, p)) {
          startDash(g, p, b);
        } else {
          g.mode = 'pause';
          g.left = 0.6 + rand() * 1.2;
        }
      }
      break;
    }
    case 'tired':
      g.left -= dt;
      if (g.left <= 0) {
        g.mode = 'pause';
        g.left = 0.3;
      }
      break;
  }
  // Two gifts don't walk through each other: a soft push apart.
  for (const o of others) {
    if (o === g) continue;
    const dx = g.x - o.x;
    const dy = g.y - o.y;
    const d = Math.hypot(dx, dy);
    if (d > 0.01 && d < CHASE.apart) {
      const k = ((CHASE.apart - d) / CHASE.apart) * 60;
      out.vx += (dx / d) * k;
      out.vy += (dy / d) * k * 0.7;
    }
  }
  // Never out of the floor: whatever would take it over an edge is cut.
  if ((g.x <= b.x0 && out.vx < 0) || (g.x >= b.x1 && out.vx > 0)) out.vx = 0;
  if ((g.y <= b.y0 && out.vy < 0) || (g.y >= b.y1 && out.vy > 0)) out.vy = 0;
  return out;
}

export function startDash(g: ChaseGift, p: ChasePointer, b: Bounds): void {
  g.mode = 'dash';
  g.left = CHASE.dash;
  g.dir = fleeDir(g, p.x, p.y, b);
}

/** Puts a gift back on the floor (a window made smaller). */
export function keepInside(g: ChaseGift, b: Bounds): void {
  g.x = clamp(g.x, b.x0, b.x1);
  g.y = clamp(g.y, b.y0, b.y1);
}
