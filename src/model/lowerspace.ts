import { CUBELETS, DREAD, LOWERSPACE, SNOCUBES, type DreadStop } from '../config/lowerspace';
import type { BodyPartId, CharacterData } from '../types/character';
import type { RoomDimensions } from '../types/subspace';

/** Lowerspace has no room: the Матия walks a floor as wide as the world, under a sky too high to touch. */
export const LOWER_DIMS: RoomDimensions = { width: LOWERSPACE.world * 2, depth: LOWERSPACE.world * 2, height: 100 };

const BODY: readonly BodyPartId[] = ['torso', 'head', 'leftArm', 'rightArm', 'leftLeg', 'rightLeg', 'tail', 'hat'];

/**
 * A Матия fit to stand far off in Lowerspace (D58): the whole body drawn by its owner. Every part that
 * is on (torso, head, arms, legs, and the tail and hat when they are worn) is the owner's own picture,
 * or the mirror of their own other one; a part switched off does not count against it. Any part still
 * in the default shape would show as a plain standard Матия, even filled black (D74).
 */
export function drawnByOwner(c: CharacterData): boolean {
  const own = (id: BodyPartId) => !!c.parts[id]?.sprite.assetId;
  return BODY.every((id) => {
    const p = c.parts[id];
    if (!p || !p.enabled) return true;
    return own(id) || (p.mirrorOf !== null && own(p.mirrorOf));
  });
}

/** FNV-1a: the same text gives the same number on the server and in every browser. */
function fnv(text: string, seed: number): number {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0) / 0x100000000;
}

/** Where someone who left the subspace `originId` comes down: always the same spot for that subspace. */
export function spawnPoint(originId: string): { x: number; z: number } {
  const r = LOWERSPACE.spawnRadius * Math.sqrt(fnv(originId, 1));
  const a = fnv(originId, 2) * Math.PI * 2;
  return { x: Math.round(Math.cos(a) * r * 100) / 100, z: Math.round(Math.sin(a) * r * 100) / 100 };
}

/** One player's stay down there, from their own coming in (authority clock, ms). */
export interface LowerTimeline {
  /** The music box starts. */
  box: number;
  /** The box has played to its end: silence. */
  silence: number;
  /** The picture cracks. */
  crack: number;
  /** Thrown out to the main menu. */
  end: number;
}

export function lowerTimeline(since: number, walkMs: number): LowerTimeline {
  const box = since + walkMs;
  const silence = box + LOWERSPACE.boxMs;
  const end = silence + LOWERSPACE.silenceMs;
  return { box, silence, crack: end - LOWERSPACE.crackMs, end };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixRange = (a: readonly [number, number], b: readonly [number, number], t: number): readonly [number, number] => [mix(a[0], b[0], t), mix(a[1], b[1], t)];
const mixStop = (a: DreadStop, b: DreadStop, t: number): DreadStop => ({
  shadeEvery: mixRange(a.shadeEvery, b.shadeEvery, t),
  cap: Math.round(mix(a.cap, b.cap, t)),
  group: mix(a.group, b.group, t),
  distance: mixRange(a.distance, b.distance, t),
  vanish: mix(a.vanish, b.vanish, t),
  lagEvery: mixRange(a.lagEvery, b.lagEvery, t),
  lagLength: mixRange(a.lagLength, b.lagLength, t),
});

/**
 * How bad the stay is at `now` (authority clock, ms) for someone who came in at `since` (D72): a slow
 * climb from the arrival to the music box, hardly seen; when the box starts, a steep rise (fast at
 * first, flattening) to the peak over the box's 33 s fade, held to the end.
 */
export function lowerDread(since: number, walkMs: number, now: number): DreadStop {
  const walk = Math.min(1, Math.max(0, (now - since) / walkMs));
  if (walk < 1 || now < since + walkMs) return mixStop(DREAD.start, DREAD.box, walk);
  const into = Math.min(1, (now - since - walkMs) / LOWERSPACE.boxFadeMs);
  return mixStop(DREAD.box, DREAD.peak, Math.sqrt(into));
}

/** A block of another sky: where it stands, how big, which way turned, its colour and its breath. */
export interface Snocube {
  id: string;
  /** Centre, metres (`y` the middle of its height). */
  x: number;
  y: number;
  z: number;
  /** Sides along its own axes, metres. */
  w: number;
  h: number;
  d: number;
  /** Turned round the vertical, radians. */
  yaw: number;
  /** Which sky is inside it (one of SNOCUBE_THEMES in the game's space generator). */
  theme: number;
  /** What the stars inside look like (0..1). */
  seed: number;
  /** Breathing: period, s, and where in it the cube starts (0..1). */
  period: number;
  phase: number;
}

/** How often each sky is inside a cube: violet, blue, green, red, teal, gold, pink, peach, black and white, stars only. */
const THEME_ODDS = [0.16, 0.13, 0.11, 0.1, 0.1, 0.09, 0.09, 0.08, 0.07, 0.07];
const THEMES = THEME_ODDS.map((_, i) => i);

/** A run of numbers, the same for the same key everywhere. */
function rolls(key: string): () => number {
  let i = 0;
  return () => fnv(key, 100 + i++);
}

const pick = <T>(r: number, odds: readonly number[], items: readonly T[]): T => {
  let acc = 0;
  for (let i = 0; i < items.length; i++) {
    acc += odds[i]!;
    if (r < acc) return items[i]!;
  }
  return items[items.length - 1]!;
};

/** A sky by the odds, leaving out those in `not` (the odds of the rest grow in proportion). */
function pickTheme(roll: number, not: ReadonlySet<number>): number {
  const odds = THEME_ODDS.map((o, i) => (not.has(i) ? 0 : o));
  const sum = odds.reduce((a, b) => a + b, 0);
  return sum > 0 ? pick(roll * sum, odds, THEMES) : pick(roll, THEME_ODDS, THEMES);
}

const themeMemo = new Map<string, number>();

/**
 * Each cell's own sky, never the same as any of its eight neighbours' (D65): cells take turns by their
 * place in a 3×3 pattern, and each picks by the odds among the skies its earlier neighbours left.
 * The same for everyone, worked out once and kept.
 */
function cellTheme(cx: number, cz: number): number {
  const key = `${cx},${cz}`;
  const known = themeMemo.get(key);
  if (known !== undefined) return known;
  const turn = (((cx % 3) + 3) % 3) + 3 * (((cz % 3) + 3) % 3);
  const taken = new Set<number>();
  for (let dx = -1; dx <= 1; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      if (!dx && !dz) continue;
      const nx = cx + dx;
      const nz = cz + dz;
      const nturn = (((nx % 3) + 3) % 3) + 3 * (((nz % 3) + 3) % 3);
      if (nturn < turn) taken.add(cellTheme(nx, nz));
    }
  }
  const theme = pickTheme(fnv(`sky${key}`, 7), taken);
  if (themeMemo.size > 200_000) themeMemo.clear();
  themeMemo.set(key, theme);
  return theme;
}

/** The cubes of one cell of the world (cells are SNOCUBES.cell wide). Nothing is stored: the hash decides. */
export function snocubesInCell(cx: number, cz: number): Snocube[] {
  const key = `${cx},${cz}`;
  const r = rolls(key);
  const n0 = r();
  const formed = formation(key, cx, cz, n0, r);
  if (formed) return formed;
  const count = n0 < SNOCUBES.cluster ? 3 + Math.floor(r() * 3) : n0 < SNOCUBES.cluster + SNOCUBES.two ? 2 : n0 < SNOCUBES.cluster + SNOCUBES.two + SNOCUBES.one ? 1 : 0;
  const cluster = count >= 3;
  // The first cube has the cell's own sky; the others in the cell each another one.
  const used = new Set([cellTheme(cx, cz)]);
  // A cluster huddles round one spot in the cell.
  const hub = { x: (cx + 0.2 + r() * 0.6) * SNOCUBES.cell, z: (cz + 0.2 + r() * 0.6) * SNOCUBES.cell };
  const out: Snocube[] = [];
  for (let i = 0; i < count; i++) {
    const kind = pick(r(), SNOCUBES.sizes.map((k) => k.share), SNOCUBES.sizes);
    // Never quite a cube: the sides differ by up to half again.
    const base = kind.min + r() * (kind.max - kind.min);
    const w = base * (0.75 + r() * 0.5);
    const h = base * (0.7 + r() * 0.55);
    const d = base * (0.75 + r() * 0.5);
    const where = r();
    const bottom = where < SNOCUBES.ground ? 0 : where < SNOCUBES.ground + SNOCUBES.low.share ? SNOCUBES.low.min + r() * (SNOCUBES.low.max - SNOCUBES.low.min) : SNOCUBES.high.min + r() * (SNOCUBES.high.max - SNOCUBES.high.min);
    const spread = cluster ? 6 + base * 1.2 : 0;
    const a = r() * Math.PI * 2;
    const x = cluster ? hub.x + Math.cos(a) * spread * r() : (cx + r()) * SNOCUBES.cell;
    const z = cluster ? hub.z + Math.sin(a) * spread * r() : (cz + r()) * SNOCUBES.cell;
    const roll = r();
    const theme = i === 0 ? cellTheme(cx, cz) : pickTheme(roll, used);
    used.add(theme);
    out.push({
      id: `${key}:${i}`,
      x,
      y: bottom + h / 2,
      z,
      w,
      h,
      d,
      yaw: r() * Math.PI * 2,
      theme,
      seed: r(),
      period: SNOCUBES.breath.min + r() * (SNOCUBES.breath.max - SNOCUBES.breath.min),
      phase: r(),
    });
  }
  return out;
}

type Formation = keyof typeof SNOCUBES.formations;

/**
 * A figure of cubes for a cell, when the roll `n0` falls on one (else null). The first share of the
 * roll goes to the figures, the rest to the lone cubes and loose clusters as before. Each figure keeps
 * within about 60 m of the middle of its cell.
 */
function formation(key: string, cx: number, cz: number, n0: number, r: () => number): Snocube[] | null {
  let acc = 0;
  let kind: Formation | null = null;
  for (const [k, share] of Object.entries(SNOCUBES.formations) as [Formation, number][]) {
    acc += share;
    if (n0 < acc) {
      kind = k;
      break;
    }
  }
  if (!kind) return null;
  const out: Snocube[] = [];
  const mid = { x: (cx + 0.5) * SNOCUBES.cell, z: (cz + 0.5) * SNOCUBES.cell };
  const dir = r() * Math.PI * 2;
  const ux = Math.cos(dir);
  const uz = Math.sin(dir);
  // One sky for the whole figure, now and then another one for some of its cubes.
  const theme = cellTheme(cx, cz);
  r();
  const other = pickTheme(r(), new Set([theme]));
  const between = (min: number, max: number) => min + r() * (max - min);
  const small = () => r() < SNOCUBES.small.share;
  const add = (x: number, bottom: number, z: number, w: number, h: number, d: number, yaw: number) =>
    out.push({
      id: `${key}:${out.length}`,
      x,
      y: bottom + h / 2,
      z,
      w,
      h,
      d,
      yaw,
      theme: r() < 0.2 ? other : theme,
      seed: r(),
      period: SNOCUBES.breath.min + r() * (SNOCUBES.breath.max - SNOCUBES.breath.min),
      phase: r(),
    });

  switch (kind) {
    case 'stack': {
      // A tower: each cube a little smaller, shifted and turned on the one below; small ones near the top.
      let size = between(7, 12);
      let bottom = 0;
      const n = 2 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        if (i > 0) size = i >= n - 2 && small() ? between(SNOCUBES.small.min, SNOCUBES.small.max) : size * between(0.6, 0.9);
        const h = size * between(0.75, 1.1);
        const shift = size * 0.25;
        add(mid.x + (r() - 0.5) * shift, bottom, mid.z + (r() - 0.5) * shift, size * between(0.85, 1.15), h, size * between(0.85, 1.15), dir + (r() - 0.5) * 0.8);
        bottom += h;
      }
      break;
    }
    case 'row': {
      // A line of cubes off into the distance, with gaps: a wall or a path.
      const n = 4 + Math.floor(r() * 4);
      const size = between(6, 10);
      const gap = between(3, 8);
      const bottom = r() < 0.6 ? 0 : between(SNOCUBES.low.min, SNOCUBES.low.max);
      const step = size + gap;
      for (let i = 0; i < n; i++) {
        const t = (i - (n - 1) / 2) * step;
        const s = size * between(0.85, 1.15);
        add(mid.x + ux * t, bottom, mid.z + uz * t, s, s * between(0.8, 1.2), s, -dir + (r() - 0.5) * 0.15);
      }
      break;
    }
    case 'stairs': {
      // Steps up into the air, each higher than the last, the way bending a little; small steps now and then.
      const n = 4 + Math.floor(r() * 5);
      const bend = (r() - 0.5) * 0.5;
      let a = dir;
      let x = mid.x - ux * 20;
      let z = mid.z - uz * 20;
      let bottom = 0;
      for (let i = 0; i < n; i++) {
        const size = small() ? between(SNOCUBES.small.min, SNOCUBES.small.max) : between(3, 7);
        const h = Math.min(size, between(2, 4));
        add(x, bottom, z, size, h, size, a + (r() - 0.5) * 0.3);
        const ahead = size / 2 + between(1, 3) + 2.5;
        a += bend;
        x += Math.cos(a) * ahead;
        z += Math.sin(a) * ahead;
        bottom += between(2, 4);
      }
      break;
    }
    case 'arch': {
      // Two pillars and a beam across their tops.
      const gap = between(8, 14);
      const pw = between(4, 7);
      const ph = between(10, 18);
      const side = gap / 2 + pw / 2;
      add(mid.x - ux * side, 0, mid.z - uz * side, pw, ph, pw, dir);
      add(mid.x + ux * side, 0, mid.z + uz * side, pw, ph, pw, dir);
      const beam = between(3, 5);
      // Along the arch: its width (w) lies along the line through both pillars.
      add(mid.x, ph, mid.z, gap + pw * 2, beam, pw, -dir);
      break;
    }
    case 'ring': {
      // Cubes standing in a circle, each turned to the middle.
      const n = 5 + Math.floor(r() * 4);
      const radius = between(14, 24);
      const size = between(5, 9);
      for (let i = 0; i < n; i++) {
        const a = dir + (i / n) * Math.PI * 2;
        const s = size * between(0.85, 1.15);
        add(mid.x + Math.cos(a) * radius, 0, mid.z + Math.sin(a) * radius, s, s * between(1, 1.6), s, -a);
      }
      break;
    }
  }
  return out;
}

/** The biggest cube reaches this far from its own cell. */
const REACH = Math.ceil(SNOCUBES.sizes[SNOCUBES.sizes.length - 1]!.max / SNOCUBES.cell) + 1;

/** Every cube whose centre lies within `radius` of (x, z). */
export function snocubesAround(x: number, z: number, radius: number): Snocube[] {
  const c = SNOCUBES.cell;
  const out: Snocube[] = [];
  const x0 = Math.floor((x - radius) / c) - REACH;
  const x1 = Math.floor((x + radius) / c) + REACH;
  const z0 = Math.floor((z - radius) / c) - REACH;
  const z1 = Math.floor((z + radius) / c) + REACH;
  for (let cx = x0; cx <= x1; cx++) {
    for (let cz = z0; cz <= z1; cz++) {
      for (const cube of snocubesInCell(cx, cz)) if (Math.hypot(cube.x - x, cube.z - z) <= radius) out.push(cube);
    }
  }
  return out;
}

/** Whether a point is inside the cube (grown by `margin` on every side). */
export function insideSnocube(c: Snocube, x: number, y: number, z: number, margin = 0): boolean {
  const dx = x - c.x;
  const dz = z - c.z;
  const cos = Math.cos(c.yaw);
  const sin = Math.sin(c.yaw);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  return Math.abs(lx) <= c.w / 2 + margin && Math.abs(lz) <= c.d / 2 + margin && Math.abs(y - c.y) <= c.h / 2 + margin;
}

/**
 * Which way a cube carries the Матия: the way she was going, jump and fall included (a unit vector).
 * Standing still, she goes `fallback` (the way she faces, on the level).
 */
export function carryDirection(vx: number, vy: number, vz: number, fallback: { x: number; z: number }): { x: number; y: number; z: number } {
  const speed = Math.hypot(vx, vy, vz);
  if (Math.hypot(vx, vz) < 0.3 && vy > -0.3) {
    const f = Math.hypot(fallback.x, fallback.z) || 1;
    return { x: fallback.x / f, y: 0, z: fallback.z / f };
  }
  return { x: vx / speed, y: vy / speed, z: vz / speed };
}

/**
 * Where to stand at (x, z) without being inside a snocube: the spot itself, or just outside the nearest
 * face of the cube it is in (cubes hanging above head height don't count). The same for everyone.
 */
export function clearOfSnocubes(x: number, z: number, margin = 0.6): { x: number; z: number } {
  let p = { x, z };
  for (let round = 0; round < 4; round++) {
    const cube = snocubesAround(p.x, p.z, 60).find((c) => c.y - c.h / 2 < 2 && insideSnocube(c, p.x, Math.max(c.y - c.h / 2, 0.9), p.z, margin));
    if (!cube) return p;
    const cos = Math.cos(cube.yaw);
    const sin = Math.sin(cube.yaw);
    const dx = p.x - cube.x;
    const dz = p.z - cube.z;
    let lx = dx * cos - dz * sin;
    let lz = dx * sin + dz * cos;
    // Out through the nearer of its sides.
    const outX = cube.w / 2 + margin + 0.05 - Math.abs(lx);
    const outZ = cube.d / 2 + margin + 0.05 - Math.abs(lz);
    if (outX < outZ) lx += Math.sign(lx || 1) * outX;
    else lz += Math.sign(lz || 1) * outZ;
    p = { x: cube.x + lx * cos + lz * sin, z: cube.z - lx * sin + lz * cos };
  }
  return p;
}

// ── Snocubelets ─────────────────────────────────────────────

/**
 * The snocubelets of one cell where they lie before anyone kicks them (small Snocubes, all sides alike).
 * Their own roll, apart from the snocubes': they never change how often those stand.
 */
export function cubeletsInCell(cx: number, cz: number): Snocube[] {
  const key = `k${cx},${cz}`;
  const r = rolls(key);
  if (r() >= CUBELETS.chance) return [];
  const n = pick(r(), [0.5, 0.3, 0.2], [1, 2, 3]);
  const hub = { x: (cx + 0.15 + r() * 0.7) * CUBELETS.cell, z: (cz + 0.15 + r() * 0.7) * CUBELETS.cell };
  const out: Snocube[] = [];
  for (let i = 0; i < n; i++) {
    const side = CUBELETS.size.min + r() * (CUBELETS.size.max - CUBELETS.size.min);
    const a = r() * Math.PI * 2;
    const spread = i === 0 ? 0 : 1.5 + r() * 2.5;
    const bottom = r() < CUBELETS.aloft.share ? CUBELETS.aloft.min + r() * (CUBELETS.aloft.max - CUBELETS.aloft.min) : 0;
    out.push({
      id: `${key}:${i}`,
      x: hub.x + Math.cos(a) * spread,
      y: bottom + side / 2,
      z: hub.z + Math.sin(a) * spread,
      w: side,
      h: side,
      d: side,
      yaw: r() * Math.PI * 2,
      theme: pick(r(), THEME_ODDS, THEMES),
      seed: r(),
      period: SNOCUBES.breath.min + r() * (SNOCUBES.breath.max - SNOCUBES.breath.min),
      phase: r(),
    });
  }
  return out;
}

/** Every snocubelet whose resting place lies within `radius` of (x, z). */
export function cubeletsAround(x: number, z: number, radius: number): Snocube[] {
  const c = CUBELETS.cell;
  const out: Snocube[] = [];
  for (let cx = Math.floor((x - radius) / c) - 1; cx <= Math.floor((x + radius) / c) + 1; cx++) {
    for (let cz = Math.floor((z - radius) / c) - 1; cz <= Math.floor((z + radius) / c) + 1; cz++) {
      for (const k of cubeletsInCell(cx, cz)) if (Math.hypot(k.x - x, k.z - z) <= radius) out.push(k);
    }
  }
  return out;
}

/** The snocubelet an id names, where it lay at the start (null: no such one). */
export function cubeletById(id: string): Snocube | null {
  const m = /^k(-?\d+),(-?\d+):(\d)$/.exec(id);
  if (!m) return null;
  return cubeletsInCell(Number(m[1]), Number(m[2]))[Number(m[3])] ?? null;
}

/** Where a snocubelet is and how it moves; `awake` while it flies or slides (else it lies still). */
export interface CubeletState {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Its side, metres. */
  s: number;
  awake: boolean;
}

/** A Матия as a snocubelet feels her: feet at y, and how she moves. */
export interface CubeletBody {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
}

export const cubeletAtRest = (c: Snocube): CubeletState => ({ id: c.id, x: c.x, y: c.y, z: c.z, vx: 0, vy: 0, vz: 0, s: c.w, awake: false });

/**
 * A Матия walking (or jumping, or coming down) into a snocubelet kicks it: off away from her at least
 * as fast as she goes, and up into the air, higher when she jumps. Kicking one that already flies away
 * fast enough changes nothing, so a body standing in it does not keep adding. True if it was kicked.
 */
export function kickCubelet(c: CubeletState, b: CubeletBody): boolean {
  const dx = c.x - b.x;
  const dz = c.z - b.z;
  const d = Math.hypot(dx, dz);
  const reach = c.s / 2 + CUBELETS.body.radius;
  if (d >= reach) return false;
  if (c.y - c.s / 2 > b.y + CUBELETS.body.height || c.y + c.s / 2 < b.y) return false;
  const bs = Math.hypot(b.vx, b.vz);
  const nx = d > 1e-4 ? dx / d : bs > 1e-4 ? b.vx / bs : 1;
  const nz = d > 1e-4 ? dz / d : bs > 1e-4 ? b.vz / bs : 0;
  const want = Math.max(CUBELETS.kickMin, bs * CUBELETS.kick);
  const along = c.vx * nx + c.vz * nz;
  let kicked = false;
  if (along < want - 0.01) {
    c.vx += nx * (want - along);
    c.vz += nz * (want - along);
    kicked = true;
  }
  // Coming down on it from above presses it down and away; otherwise it goes up.
  const fromAbove = b.y > c.y && b.vy < 0;
  const lift = fromAbove ? Math.min(c.vy, b.vy * 0.5) : CUBELETS.lift + Math.max(0, b.vy) * CUBELETS.liftJump;
  if (fromAbove ? c.vy > lift + 0.01 : c.vy < lift - 0.01) {
    c.vy = lift;
    kicked = true;
  }
  const sp = Math.hypot(c.vx, c.vy, c.vz);
  if (sp > CUBELETS.maxSpeed) {
    c.vx *= CUBELETS.maxSpeed / sp;
    c.vy *= CUBELETS.maxSpeed / sp;
    c.vz *= CUBELETS.maxSpeed / sp;
  }
  if (kicked) c.awake = true;
  return kicked;
}

/**
 * One step of a snocubelet's flight: the moon pulls it down, it bounces off the ground losing half its
 * speed, slides to a stop and lies still (`awake` false). One asleep in the air stays hanging there.
 * True while it still moves.
 */
export function stepCubelet(c: CubeletState, dt: number): boolean {
  if (!c.awake) return false;
  c.vy -= CUBELETS.gravity * dt;
  c.x += c.vx * dt;
  c.y += c.vy * dt;
  c.z += c.vz * dt;
  const half = c.s / 2;
  const grounded = c.y <= half + 1e-3;
  if (c.y < half) {
    c.y = half;
    // A bounce, or it settles when there is too little left to leave the ground.
    c.vy = c.vy < 0 ? -c.vy * CUBELETS.bounce : c.vy;
    if (c.vy < 0.4) c.vy = 0;
  }
  const f = Math.exp(-(grounded && c.vy === 0 ? CUBELETS.groundFriction : CUBELETS.airDrag) * dt);
  c.vx *= f;
  c.vz *= f;
  const edge = LOWERSPACE.world - half;
  if (Math.abs(c.x) > edge) {
    c.x = Math.sign(c.x) * edge;
    c.vx = -c.vx * CUBELETS.bounce;
  }
  if (Math.abs(c.z) > edge) {
    c.z = Math.sign(c.z) * edge;
    c.vz = -c.vz * CUBELETS.bounce;
  }
  if (c.y <= half + 1e-3 && c.vy === 0 && Math.hypot(c.vx, c.vz) < CUBELETS.rest) {
    c.vx = 0;
    c.vz = 0;
    c.awake = false;
  }
  return c.awake;
}
