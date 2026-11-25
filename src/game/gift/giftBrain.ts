/**
 * The New Year 2027 gift in a subspace: how it runs from its player's Матия. Pure (no room, no
 * clock of its own), stepped by the room's authority on its 100 ms tick and tested alone. Metres
 * and seconds on the floor (x, z). Design: artifacts/new-year-2027/event-flow.md §3, slowed down to
 * the walk the author approved (a gift about 0.85 m tall).
 *
 * - It wanders while the Матия is further than 3 m (in a small room 45% of its side).
 * - Nearer: it notices (a start), then runs from her along the best of 12 ways (away from her,
 *   with room before walls and things, not turning back sharply).
 * - After 3 runs in a row it is tired for 2.6 s (the time to catch it).
 * - Cornered (no way with 0.9 m of room, the Матия nearer than 1.7 m): it jumps over her.
 * - She is further than 7 m (a big room): it comes back to 4.5 m and waits, so it is never lost.
 * - Every 10 s of chase it is 8% slower, never under 60%.
 * - Opened (caught): it only wanders slowly; nothing scares it any more.
 */

export const GIFT_MODES = ['spawn', 'pause', 'wander', 'notice', 'flee', 'tired', 'jump', 'come', 'open'] as const;
export type GiftBrainMode = (typeof GIFT_MODES)[number];
/** The same, as the protocol names it. */
export type GiftMode = GiftBrainMode;

export interface GiftBrain {
  x: number;
  z: number;
  vx: number;
  vz: number;
  mode: GiftBrainMode;
  /** Seconds left in a timed mode (spawn, pause, notice, flee, tired, jump). */
  left: number;
  /** The way it runs or walks, a unit vector. */
  dir: { x: number; z: number };
  target: { x: number; z: number };
  /** The jump: from where to where. */
  from: { x: number; z: number };
  to: { x: number; z: number };
  dashes: number;
  chased: number;
  /** Has the chase begun (it noticed the Матия once): the event's end no longer takes it away. */
  chasedOnce: boolean;
}

export const GIFT_BRAIN = {
  /** How long it comes out at first (the spawn animation). */
  spawn: 2.1,
  scare: 3,
  scareShare: 0.45,
  notice: 0.75,
  flee: 1.4,
  fleeSpeed: 2.6,
  wanderSpeed: 0.45,
  openSpeed: 0.3,
  tiredAfter: 3,
  tired: 2.6,
  /** Cornered: less room than this ahead whichever way, and the Матия this near. */
  cornerRoom: 0.9,
  cornerNear: 1.7,
  jump: 1.15,
  /** How far beyond the Матия it lands. */
  jumpBeyond: 1.4,
  far: 7,
  comeTo: 4.5,
  comeSpeed: 1.2,
  slowEvery: 10,
  slowBy: 0.08,
  slowest: 0.6,
  /** How far ahead a way is tried for room, m. */
  probe: 1.2,
} as const;

/** What the room tells the brain about the floor. */
export interface GiftWorld {
  /** Can the gift stand here (inside the room, not in a wall or a thing)? */
  free(x: number, z: number): boolean;
  /** The room's shorter side, m (a small room scares it from nearer). */
  side: number;
}

export function newGiftBrain(x: number, z: number): GiftBrain {
  return { x, z, vx: 0, vz: 0, mode: 'spawn', left: GIFT_BRAIN.spawn, dir: { x: 1, z: 0 }, target: { x, z }, from: { x, z }, to: { x, z }, dashes: 0, chased: 0, chasedOnce: false };
}

export function giftSlow(chased: number): number {
  return Math.max(GIFT_BRAIN.slowest, 1 - GIFT_BRAIN.slowBy * Math.floor(chased / GIFT_BRAIN.slowEvery));
}

/** How near the Матия scares it in a room of this side. */
export function scareRadius(side: number): number {
  return Math.min(GIFT_BRAIN.scare, GIFT_BRAIN.scareShare * side);
}

/** How far it can go along a way before something is in it (up to `probe`). */
export function roomAhead(w: GiftWorld, x: number, z: number, dx: number, dz: number, probe: number = GIFT_BRAIN.probe): number {
  const step = 0.15;
  for (let d = step; d <= probe + 1e-9; d += step) if (!w.free(x + dx * d, z + dz * d)) return d - step;
  return probe;
}

/** The best way to run from (mx, mz): of 12, the most away from her that has room, not a sharp turn back. */
/** `room` = the most room on any way away from her (little = cornered). */
export function fleeWay(g: GiftBrain, mx: number, mz: number, w: GiftWorld): { dir: { x: number; z: number }; room: number } {
  let ax = g.x - mx;
  let az = g.z - mz;
  const len = Math.hypot(ax, az) || 1;
  ax /= len;
  az /= len;
  let best = { dir: { x: ax, z: az }, room: 0 };
  let bestScore = -Infinity;
  // the most room on her far side (a way along the wall towards her doesn't count)
  let most = 0;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const room = roomAhead(w, g.x, g.z, dx, dz);
    if (dx * ax + dz * az > 0.1) most = Math.max(most, room);
    const score = (dx * ax + dz * az) + (room / GIFT_BRAIN.probe) * 1.2 + 0.2 * (dx * g.dir.x + dz * g.dir.z);
    if (score > bestScore) {
      bestScore = score;
      best = { dir: { x: dx, z: dz }, room };
    }
  }
  return { dir: best.dir, room: most };
}

function pickTarget(g: GiftBrain, w: GiftWorld, rand: () => number): void {
  for (let i = 0; i < 10; i++) {
    const a = rand() * Math.PI * 2;
    const d = 0.6 + rand() * 1.6;
    const x = g.x + Math.cos(a) * d;
    const z = g.z + Math.sin(a) * d;
    if (w.free(x, z) && roomAhead(w, g.x, g.z, Math.cos(a), Math.sin(a), d) >= d - 0.15) {
      g.target = { x, z };
      return;
    }
  }
  g.target = { x: g.x, z: g.z };
}

export type GiftBrainEvent = 'notice' | 'jump' | null;

/**
 * One step. `matia` = where its player's Матия is (null: not known yet). Moves the gift and returns
 * an event the client plays as a one-shot (the start, the jump).
 */
export function stepGiftBrain(g: GiftBrain, dt: number, matia: { x: number; z: number } | null, w: GiftWorld, rand: () => number): GiftBrainEvent {
  let event: GiftBrainEvent = null;
  const B = GIFT_BRAIN;
  const dist = matia ? Math.hypot(matia.x - g.x, matia.z - g.z) : Infinity;
  const calm = g.mode === 'pause' || g.mode === 'wander' || g.mode === 'come';
  let vx = 0;
  let vz = 0;
  if (calm && dist < scareRadius(w.side)) {
    g.mode = 'notice';
    g.left = B.notice;
    g.chasedOnce = true;
    event = 'notice';
  } else if (calm && dist > B.far && matia) {
    g.mode = 'come';
  }
  switch (g.mode) {
    case 'spawn':
      g.left -= dt;
      if (g.left <= 0) {
        g.mode = 'pause';
        g.left = 0.5 + rand();
      }
      break;
    case 'pause':
      g.left -= dt;
      if (g.left <= 0) {
        pickTarget(g, w, rand);
        g.mode = 'wander';
      }
      break;
    case 'wander':
    case 'open': {
      if (g.mode === 'open' && g.left > 0) {
        g.left -= dt;
        break;
      }
      const dx = g.target.x - g.x;
      const dz = g.target.z - g.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.08) {
        if (g.mode === 'open') {
          g.left = 1.5 + rand() * 3;
          pickTarget(g, w, rand);
        } else {
          g.mode = 'pause';
          g.left = 1.2 + rand() * 2.5;
          g.dashes = 0;
        }
        break;
      }
      const v = g.mode === 'open' ? B.openSpeed : B.wanderSpeed;
      vx = (dx / d) * v;
      vz = (dz / d) * v;
      break;
    }
    case 'come': {
      if (!matia || dist <= B.comeTo) {
        g.mode = 'pause';
        g.left = 1 + rand();
        break;
      }
      const ux = (matia.x - g.x) / dist;
      const uz = (matia.z - g.z) / dist;
      if (roomAhead(w, g.x, g.z, ux, uz, 0.3) < 0.15) {
        // something in the way: wait here, she will come
        g.mode = 'pause';
        g.left = 2;
        break;
      }
      vx = ux * B.comeSpeed;
      vz = uz * B.comeSpeed;
      break;
    }
    case 'notice':
      g.left -= dt;
      if (g.left <= 0) event = startRun(g, matia, w) ?? event;
      break;
    case 'flee': {
      g.left -= dt;
      g.chased += dt;
      if (matia) {
        const way = fleeWay(g, matia.x, matia.z, w);
        const k = Math.min(1, dt * 4);
        const nx = g.dir.x + (way.dir.x - g.dir.x) * k;
        const nz = g.dir.z + (way.dir.z - g.dir.z) * k;
        const n = Math.hypot(nx, nz) || 1;
        g.dir = { x: nx / n, z: nz / n };
      }
      const v = B.fleeSpeed * giftSlow(g.chased);
      vx = g.dir.x * v;
      vz = g.dir.z * v;
      if (g.left <= 0) {
        g.dashes++;
        if (g.dashes >= B.tiredAfter) {
          g.mode = 'tired';
          g.left = B.tired;
          g.dashes = 0;
        } else if (dist < scareRadius(w.side)) {
          event = startRun(g, matia, w) ?? event;
        } else {
          g.mode = 'pause';
          g.left = 0.8 + rand();
        }
      }
      break;
    }
    case 'tired':
      g.left -= dt;
      if (g.left <= 0) {
        g.mode = 'pause';
        g.left = 0.4;
      }
      break;
    case 'jump': {
      g.left -= dt;
      const k = 1 - Math.max(0, g.left) / B.jump;
      g.x = g.from.x + (g.to.x - g.from.x) * k;
      g.z = g.from.z + (g.to.z - g.from.z) * k;
      g.vx = (g.to.x - g.from.x) / B.jump;
      g.vz = (g.to.z - g.from.z) / B.jump;
      if (g.left <= 0) {
        g.dashes++;
        g.mode = 'flee';
        g.left = B.flee * 0.6;
      }
      return event;
    }
  }
  // Moves only where it can stand; else it slides along whichever side is free, else stops.
  const nx = g.x + vx * dt;
  const nz = g.z + vz * dt;
  if (w.free(nx, nz)) {
    g.x = nx;
    g.z = nz;
  } else if (w.free(nx, g.z)) {
    g.x = nx;
    vz = 0;
  } else if (w.free(g.x, nz)) {
    g.z = nz;
    vx = 0;
  } else {
    vx = vz = 0;
    if (g.mode === 'wander' || g.mode === 'open') g.target = { x: g.x, z: g.z };
  }
  g.vx = vx;
  g.vz = vz;
  return event;
}

/** The run starts: away, or over the Матия when there is nowhere to go. */
function startRun(g: GiftBrain, matia: { x: number; z: number } | null, w: GiftWorld): GiftBrainEvent {
  if (!matia) {
    g.mode = 'pause';
    g.left = 1;
    return null;
  }
  const way = fleeWay(g, matia.x, matia.z, w);
  const dist = Math.hypot(matia.x - g.x, matia.z - g.z);
  if (way.room < GIFT_BRAIN.cornerRoom && dist < GIFT_BRAIN.cornerNear) {
    // over her, landing beyond on a free spot (or as far as it can)
    const ux = (matia.x - g.x) / (dist || 1);
    const uz = (matia.z - g.z) / (dist || 1);
    for (let beyond = GIFT_BRAIN.jumpBeyond; beyond >= 0.4; beyond -= 0.2) {
      const tx = matia.x + ux * beyond;
      const tz = matia.z + uz * beyond;
      if (w.free(tx, tz)) {
        g.mode = 'jump';
        g.left = GIFT_BRAIN.jump;
        g.from = { x: g.x, z: g.z };
        g.to = { x: tx, z: tz };
        g.dir = { x: ux, z: uz };
        return 'jump';
      }
    }
  }
  g.mode = 'flee';
  g.left = GIFT_BRAIN.flee;
  g.dir = way.dir;
  return null;
}

/** Caught in the subspace: it opens and from then on only strolls about. */
export function openGift(g: GiftBrain, seconds: number): void {
  g.mode = 'open';
  g.left = seconds;
  g.target = { x: g.x, z: g.z };
  g.vx = g.vz = 0;
}
