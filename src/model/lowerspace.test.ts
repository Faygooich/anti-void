import { describe, expect, it } from 'vitest';
import { CUBELETS, SNOCUBES } from '../config/lowerspace';
import { createDefaultCharacter } from './character';
import { carryDirection, clearOfSnocubes, cubeletAtRest, cubeletById, cubeletsInCell, drawnByOwner, insideSnocube, kickCubelet, snocubesAround, snocubesInCell, stepCubelet, type Snocube } from './lowerspace';

describe('snocubes', () => {
  it('a cell always holds the same cubes', () => {
    expect(snocubesInCell(3, -7)).toEqual(snocubesInCell(3, -7));
    expect(snocubesAround(120, -40, 200)).toEqual(snocubesAround(120, -40, 200));
  });

  it('stand rarely: about one every 40-60 m, a few in clusters and figures', () => {
    let cubes = 0;
    let clusters = 0;
    const n = 80;
    for (let cx = 0; cx < n; cx++) {
      for (let cz = 0; cz < n; cz++) {
        const c = snocubesInCell(cx, cz).length;
        cubes += c;
        if (c >= 3) clusters++;
      }
    }
    const spacing = Math.sqrt((n * SNOCUBES.cell) ** 2 / cubes);
    expect(spacing).toBeGreaterThan(40);
    expect(spacing).toBeLessThan(70);
    expect(clusters / (n * n)).toBeGreaterThan(0.02);
    expect(clusters / (n * n)).toBeLessThan(0.16);
  });

  it('from room-sized to house-sized, on the ground, low and high', () => {
    const all: Snocube[] = [];
    for (let cx = 0; cx < 60; cx++) for (let cz = 0; cz < 60; cz++) all.push(...snocubesInCell(cx, cz));
    const size = (c: Snocube) => Math.max(c.w, c.h, c.d);
    const share = (f: (c: Snocube) => boolean) => all.filter(f).length / all.length;
    // No small ones standing about (the author's call): only a few, inside stacks and stairs.
    expect(share((c) => size(c) < 6 * 0.75)).toBeLessThan(0.08);
    expect(share((c) => size(c) > 20)).toBeGreaterThan(0.03);
    expect(share((c) => size(c) > 20)).toBeLessThan(0.14);
    expect(Math.max(...all.map(size))).toBeLessThanOrEqual(40 * 1.25);
    const bottom = (c: Snocube) => c.y - c.h / 2;
    expect(share((c) => bottom(c) === 0)).toBeGreaterThan(0.35);
    expect(share((c) => bottom(c) >= 6)).toBeGreaterThan(0.12);
    for (const c of all) expect(bottom(c)).toBeGreaterThanOrEqual(0);
  });

  it('a point is inside a turned cube by its own axes', () => {
    const c: Snocube = { id: 't', x: 10, y: 1, z: 0, w: 4, h: 2, d: 1, yaw: Math.PI / 2, theme: 0, seed: 0, period: 6, phase: 0 };
    // Turned a quarter, its long side runs along z.
    expect(insideSnocube(c, 10, 1, 1.9)).toBe(true);
    expect(insideSnocube(c, 11.9, 1, 0)).toBe(false);
    expect(insideSnocube(c, 10, 2.5, 0)).toBe(false);
    expect(insideSnocube(c, 10, 2.5, 0, 0.6)).toBe(true);
  });

  it('carries the way she went, jump included; standing still, the way she faces', () => {
    const d = carryDirection(3, 4, 0, { x: 0, z: 1 });
    expect(d.x).toBeCloseTo(0.6);
    expect(d.y).toBeCloseTo(0.8);
    expect(carryDirection(0, 0, 0, { x: 0, z: -2 })).toEqual({ x: 0, y: 0, z: -1 });
    expect(carryDirection(0, -5, 0, { x: 1, z: 0 }).y).toBeCloseTo(-1);
  });
});

describe('snocube figures', () => {
  const cells: Snocube[][] = [];
  for (let cx = -60; cx < 60; cx++) for (let cz = -60; cz < 60; cz++) cells.push(snocubesInCell(cx, cz));

  it('come now and then, and keep near their cell', () => {
    const big = cells.filter((c) => c.length >= 4).length / cells.length;
    expect(big).toBeGreaterThan(0.02);
    expect(big).toBeLessThan(0.15);
    for (let cx = -10; cx < 10; cx++)
      for (let cz = -10; cz < 10; cz++)
        for (const c of snocubesInCell(cx, cz)) expect(Math.hypot(c.x - (cx + 0.5) * SNOCUBES.cell, c.z - (cz + 0.5) * SNOCUBES.cell)).toBeLessThan(110);
  });

  it('small cubes stand only in figures, never alone', () => {
    let small = 0;
    for (const cell of cells)
      for (const c of cell)
        if (Math.max(c.w, c.h, c.d) < SNOCUBES.small.max + 0.01) {
          small++;
          expect(cell.length).toBeGreaterThanOrEqual(2);
        }
    expect(small).toBeGreaterThan(0);
  });

  it('cubes of the same sky seldom stand near each other', () => {
    let near = 0;
    let same = 0;
    for (let cx = 0; cx < 40; cx++)
      for (let cz = 0; cz < 40; cz++) {
        const mine = snocubesInCell(cx, cz).filter((c) => !c.id.includes(':') || c.id.endsWith(':0'));
        for (const [dx, dz] of [[1, 0], [0, 1], [1, 1], [1, -1]] as const)
          for (const a of mine)
            for (const b of snocubesInCell(cx + dx, cz + dz).filter((c) => c.id.endsWith(':0'))) {
              if (Math.hypot(a.x - b.x, a.z - b.z) > 60) continue;
              near++;
              if (a.theme === b.theme) same++;
            }
      }
    expect(near).toBeGreaterThan(100);
    // Only a figure's odd cube of a second sky may chance on a neighbour's.
    expect(same / near).toBeLessThan(0.03);
  });

  it('every sky turns up', () => {
    const themes = new Set(cells.flat().map((c) => c.theme));
    expect(themes.size).toBe(10);
  });
});

describe('snocubelets', () => {
  const all: Snocube[] = [];
  for (let cx = 0; cx < 30; cx++) for (let cz = 0; cz < 30; cz++) all.push(...cubeletsInCell(cx, cz));

  it('lie about now and then, waist high, found again by id', () => {
    expect(all.length / 900).toBeGreaterThan(0.3);
    expect(all.length / 900).toBeLessThan(0.9);
    for (const c of all) {
      expect(c.w).toBeGreaterThanOrEqual(CUBELETS.size.min);
      expect(c.w).toBeLessThanOrEqual(CUBELETS.size.max);
      expect(cubeletById(c.id)).toEqual(c);
    }
  });

  it('a Матия walking into one kicks it up and away; it flies under the moon, lands and lies still', () => {
    const home = all.find((c) => c.y === c.w / 2)!;
    const c = cubeletAtRest(home);
    expect(kickCubelet(c, { x: home.x - 1, y: 0, z: home.z, vx: 0, vy: 0, vz: 0 })).toBe(false);
    expect(kickCubelet(c, { x: home.x - 0.5, y: 0, z: home.z, vx: 3, vy: 0, vz: 0 })).toBe(true);
    expect(c.vx).toBeGreaterThan(3);
    expect(c.vy).toBeGreaterThan(2);
    // Standing in it does not keep kicking.
    expect(kickCubelet(c, { x: home.x - 0.5, y: 0, z: home.z, vx: 3, vy: 0, vz: 0 })).toBe(false);
    let t = 0;
    let top = 0;
    while (stepCubelet(c, 0.05) && t < 60) {
      t += 0.05;
      top = Math.max(top, c.y);
    }
    expect(t).toBeGreaterThan(2);
    expect(t).toBeLessThan(30);
    expect(top).toBeGreaterThan(home.y + 1);
    expect(c.y).toBeCloseTo(c.s / 2);
    expect(c.x - home.x).toBeGreaterThan(4);
  });

  it('a jump sends it higher; one hanging in the air waits there until kicked', () => {
    const home = all.find((c) => c.y === c.w / 2)!;
    const walk = cubeletAtRest(home);
    const jump = cubeletAtRest(home);
    kickCubelet(walk, { x: home.x - 0.5, y: 0, z: home.z, vx: 3, vy: 0, vz: 0 });
    kickCubelet(jump, { x: home.x - 0.5, y: 0, z: home.z, vx: 3, vy: 4, vz: 0 });
    expect(jump.vy).toBeGreaterThan(walk.vy);
    const aloft = cubeletAtRest(all.find((c) => c.y - c.w / 2 > 0.4)!);
    const y = aloft.y;
    for (let i = 0; i < 40; i++) stepCubelet(aloft, 0.05);
    expect(aloft.y).toBe(y);
  });
});

describe('drawnByOwner', () => {
  const drawn = () => {
    const c = createDefaultCharacter('a');
    for (const id of ['torso', 'head', 'leftArm', 'leftLeg'] as const) c.parts[id].sprite.assetId = `pic_${id}`;
    c.parts.rightArm.mirrorOf = 'leftArm';
    c.parts.rightLeg.mirrorOf = 'leftLeg';
    return c;
  };

  it('takes a Матия whose whole body is drawn, mirrors of its own limbs included', () => {
    expect(drawnByOwner(drawn())).toBe(true);
  });

  it('leaves out the default one and one with any default body part', () => {
    expect(drawnByOwner(createDefaultCharacter('b'))).toBe(false);
    const c = drawn();
    c.parts.head.sprite.assetId = null;
    expect(drawnByOwner(c)).toBe(false);
    const m = drawn();
    m.parts.rightLeg.mirrorOf = null;
    expect(drawnByOwner(m)).toBe(false);
  });

  it('does not mind a part switched off, tail and hat included', () => {
    const c = drawn();
    c.parts.rightArm.enabled = false;
    c.parts.rightArm.mirrorOf = null;
    expect(drawnByOwner(c)).toBe(true);
  });

  it('leaves out one wearing a tail or a hat left in the default shape', () => {
    const c = drawn();
    c.parts.tail.enabled = true;
    expect(drawnByOwner(c)).toBe(false);
    c.parts.tail.sprite.assetId = 'pic_tail';
    expect(drawnByOwner(c)).toBe(true);
    c.parts.hat.enabled = true;
    expect(drawnByOwner(c)).toBe(false);
  });
});

describe('clearOfSnocubes', () => {
  it('puts a spot inside a standing cube just outside it, and leaves a free spot alone', () => {
    let tried = 0;
    for (let cx = 0; cx < 40 && tried < 20; cx++) {
      for (const c of snocubesInCell(cx, 3)) {
        if (c.y - c.h / 2 > 0) continue;
        tried++;
        const p = clearOfSnocubes(c.x, c.z);
        expect(insideSnocube(c, p.x, 0.9, p.z)).toBe(false);
        expect(Math.hypot(p.x - c.x, p.z - c.z)).toBeLessThan(Math.hypot(c.w, c.d) / 2 + 2);
      }
    }
    expect(tried).toBeGreaterThan(5);
    const free = snocubesAround(0, 0, 60).some((c) => insideSnocube(c, 0, 0.9, 0)) ? null : clearOfSnocubes(0, 0);
    if (free) expect(free).toEqual({ x: 0, z: 0 });
  });
});
