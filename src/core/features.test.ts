import { describe, expect, it } from 'vitest';
import type { Keyboard } from '../game/input/Keyboard';
import { autoShapes, objectColliders } from '../game/objects/colliders';
import { LocalPlayer } from '../game/player/LocalPlayer';
import { groundAt, type Aabb } from '../game/room/collision';
import { BUILTIN_PROFILES } from '../model/profiles';
import { frameAt, isGif } from '../game/rendering/gif';
import { fitRects, hitRectsContain } from '../model/hitbox';
import { characterSchema, subspaceSchema } from '../model/schemas';
import { createDefaultCharacter } from '../model/character';
import { createEmptySubspace, createMusic, createSpatialObject, createWallObject, createWindowObject, isRemoved, objectAssetIds, surfaceAssetIds, surfaceLook } from '../model/subspace';
import { holeAlpha, windowShapes } from '../game/room/windowHoles';
import { surfaceFrame, surfaceLocal, surfacePoint } from '../model/walls';
import type { MusicTrack, SpatialObject } from '../types/subspace';
import { configureMusic, controlMusic, currentTrack, musicPosition } from './music';
import type { ThingObject } from '../types/subspace';

const tracks: MusicTrack[] = ['a', 'b', 'c'].map((id) => ({ id, name: id, source: { kind: 'url', url: `https://x/${id}.mp3` } }));

describe('music state', () => {
  it('plays, pauses, resumes where it stopped and advances on "ended"', () => {
    let m = configureMusic(createMusic(), { mode: 'list', volume: 1, tracks }, 0);
    m = controlMusic(m, { kind: 'play', trackId: null }, 1000)!;
    expect(currentTrack(m)?.id).toBe('a');
    expect(musicPosition(m, 4000)).toBe(3000);

    m = controlMusic(m, { kind: 'pause' }, 4000)!;
    expect(m.playing).toBe(false);
    expect(musicPosition(m, 99_000)).toBe(3000);
    m = controlMusic(m, { kind: 'play', trackId: null }, 10_000)!;
    expect(musicPosition(m, 10_500)).toBe(3500);

    expect(controlMusic(m, { kind: 'ended', trackId: 'b' }, 60_000)).toBeNull(); // not the current track
    m = controlMusic(m, { kind: 'ended', trackId: 'a' }, 60_000)!;
    expect(currentTrack(m)?.id).toBe('b');
    m = controlMusic(m, { kind: 'prev' }, 61_000)!;
    expect(currentTrack(m)?.id).toBe('a');
    m = controlMusic(m, { kind: 'prev' }, 62_000)!;
    expect(currentTrack(m)?.id).toBe('c'); // wraps around
  });

  it('repeats one track, shuffles to a different one, survives removing the current track', () => {
    let m = configureMusic(createMusic(), { mode: 'one', volume: 1, tracks }, 0);
    m = controlMusic(m, { kind: 'play', trackId: 'b' }, 0)!;
    m = controlMusic(m, { kind: 'ended', trackId: 'b' }, 10_000)!;
    expect(currentTrack(m)?.id).toBe('b');

    m = configureMusic(m, { mode: 'shuffle', volume: 1, tracks }, 20_000);
    for (let i = 0; i < 20; i++) {
      const before = currentTrack(m)!.id;
      m = controlMusic(m, { kind: 'next' }, 30_000 + i * 5000, Math.random)!;
      expect(currentTrack(m)!.id).not.toBe(before);
    }

    const playing = currentTrack(m)!.id;
    m = configureMusic(m, { mode: 'list', volume: 1, tracks: tracks.filter((t) => t.id !== playing) }, 200_000);
    expect(currentTrack(m)).not.toBeNull();
    expect(currentTrack(m)!.id).not.toBe(playing);
  });
});

describe('AUTO hitboxes', () => {
  const grid = (rows: string[]) => ({ grid: Uint8Array.from(rows.join('').split('').map((c) => (c === '#' ? 1 : 0))), gw: rows[0]!.length, gh: rows.length });

  it('covers an arch with separate pillars, leaving the opening free', () => {
    const g = grid(['######', '######', '##..##', '##..##', '##..##']);
    const rects = fitRects(g.grid, g.gw, g.gh);
    expect(rects.length).toBeGreaterThanOrEqual(2);
    // Under the arch (x in the middle, near the floor) is empty; the pillars are solid.
    expect(hitRectsContain(rects, 0.5, 0.1)).toBe(false);
    expect(hitRectsContain(rects, 0.1, 0.1)).toBe(true);
    expect(hitRectsContain(rects, 0.5, 0.95)).toBe(true);
  });

  it('never exceeds the rectangle cap and returns nothing for an empty image', () => {
    const noisy = grid(Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x * 7 + y * 3) % 5 === 0 ? '#' : '.')).join('')));
    expect(fitRects(noisy.grid, noisy.gw, noisy.gh, 8).length).toBeLessThanOrEqual(8);
    const empty = grid(['....', '....']);
    expect(fitRects(empty.grid, empty.gw, empty.gh)).toEqual([]);
  });

  it('stays fast on dithered (checkerboard) alpha', () => {
    const g = new Uint8Array(48 * 48).map((_, i) => ((i % 48) + Math.floor(i / 48)) % 2);
    const t = performance.now();
    const rects = fitRects(g, 48, 48);
    expect(performance.now() - t).toBeLessThan(500);
    expect(rects.length).toBeLessThanOrEqual(8);
    for (const r of rects) expect(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1.0001 && r.y + r.h <= 1.0001).toBe(true);
  });

  it('turns hitbox rectangles into boxes with their own heights', () => {
    const o = createSpatialObject('арка', 0, 0);
    o.size = { w: 2, h: 2 };
    o.hitbox = {
      mode: 'auto',
      rects: [
        { x: 0, y: 0, w: 0.25, h: 1 },
        { x: 0.75, y: 0, w: 0.25, h: 1 },
        { x: 0, y: 0.9, w: 1, h: 0.1 }, // the top of the arch: above body height
      ],
    };
    const boxes = objectColliders(o);
    expect(boxes).toHaveLength(3);
    expect(boxes[0]!.maxX).toBeCloseTo(-0.5);
    expect(boxes[1]!.minX).toBeCloseTo(0.5);
    expect(boxes[2]!.minY).toBeCloseTo(1.8); // the lintel hangs overhead
    expect(boxes[2]!.maxY).toBeCloseTo(2);
    o.collision.enabled = false;
    expect(objectColliders(o)).toEqual([]);
  });

  it('lays a tipped object flat: a rug is a thin slab on the floor, not a wall', () => {
    const o = createSpatialObject('ковёр', 0, 0);
    o.size = { w: 2, h: 2 };
    o.hitbox = { mode: 'sprite', rects: [] };
    o.collision = { enabled: true, width: 2, depth: 0.1 };
    o.billboard = 'none';
    o.tilt = { x: -90, z: 0 };
    const [box] = objectColliders(o);
    expect(box!.maxY).toBeCloseTo(0.05);
    expect(box!.minX).toBeCloseTo(-1);
    expect(box!.maxX).toBeCloseTo(1);
    // Tipped backwards, the picture's top lies towards -z (away from the default viewer).
    expect(box!.minZ).toBeCloseTo(-2);
    expect(box!.maxZ).toBeCloseTo(0);
    // Turning to the camera ignores the tilt.
    o.billboard = 'yaw';
    expect(objectColliders(o)[0]!.maxY).toBeCloseTo(2);
  });
});

describe('jumping onto objects', () => {
  const room = { width: 12, depth: 12, height: 4.5 };
  const profile = BUILTIN_PROFILES[0]!;
  const keys = (held: string[] = []) => ({ isDown: (a: string) => held.includes(a) }) as unknown as Keyboard;
  const crate = (h: number, x = 0): Aabb => ({ minX: x - 0.5, maxX: x + 0.5, minZ: -0.5, maxZ: 0.5, minY: 0, maxY: h, id: 'crate' });
  const run = (p: LocalPlayer, boxes: Aabb[], seconds: number, held: string[] = []) => {
    for (let t = 0; t < seconds; t += 1 / 60) p.update(1 / 60, keys(held), 0, profile, room, boxes, 1.7);
  };

  it('a crate blocks walking, a jump lands on top of it, walking off its edge falls', () => {
    const boxes = [crate(1, 1.5)];
    const p = new LocalPlayer(0, 0);
    run(p, boxes, 1, ['right']);
    expect(p.x).toBeLessThan(1); // stopped at the side
    expect(p.y).toBe(0);
    p.jump();
    run(p, boxes, 0.3, ['right']); // a short hop to the right…
    run(p, boxes, 1); // …and let go
    expect(p.x).toBeGreaterThan(1);
    expect(p.x).toBeLessThan(2);
    expect(p.y).toBeCloseTo(1);
    expect(p.grounded).toBe(true);
    expect(p.touched).toContain('crate');
    run(p, boxes, 1.5, ['right']);
    expect(p.x).toBeGreaterThan(2.2);
    expect(p.y).toBe(0); // fell back to the floor
  });

  it('steps onto low things, walks under high ones, stops at the ceiling', () => {
    const p = new LocalPlayer(0, 0);
    run(p, [crate(0.2, 1.5)], 0.45, ['right']);
    run(p, [crate(0.2, 1.5)], 0.5);
    expect(p.x).toBeGreaterThan(1);
    expect(p.y).toBeCloseTo(0.2);
    const overhead: Aabb = { minX: 1, maxX: 2, minZ: -1, maxZ: 1, minY: 2, maxY: 2.3 };
    const q = new LocalPlayer(0, 0);
    run(q, [overhead], 1, ['right']);
    expect(q.x).toBeGreaterThan(2);
    expect(q.y).toBe(0);
    expect(groundAt(1.5, 0, 0, 0.35, [overhead]).y).toBe(0);
    const low = { width: 12, depth: 12, height: 2 };
    const c = new LocalPlayer(0, 0);
    c.jump();
    for (let t = 0; t < 0.5; t += 1 / 60) c.update(1 / 60, keys(), 0, profile, low, [], 1.7);
    expect(c.y).toBeLessThanOrEqual(0.3 + 1e-6);
  });
});

describe('GIF timing and old files', () => {
  it('picks frames by their own delays and loops', () => {
    expect(frameAt([100, 300, 100], 0)).toBe(0);
    expect(frameAt([100, 300, 100], 0.15)).toBe(1);
    expect(frameAt([100, 300, 100], 0.45)).toBe(2);
    expect(frameAt([100, 300, 100], 0.55)).toBe(0);
    expect(isGif(new TextEncoder().encode('GIF89a......'))).toBe(true);
    expect(isGif(new TextEncoder().encode('\x89PNG....'))).toBe(false);
  });

  it('fills in facing, hitboxes and music for data saved before they existed', () => {
    const c = createDefaultCharacter('Старая') as Partial<ReturnType<typeof createDefaultCharacter>>;
    delete c.artFacing;
    expect(characterSchema.parse(c).artFacing).toBe('right');
    const s = createEmptySubspace('старый') as unknown as Record<string, unknown>;
    const o = createSpatialObject('x', 0, 0) as unknown as Record<string, unknown>;
    delete o.hitbox;
    delete o.tilt;
    delete s.music;
    delete s.surfaces;
    s.objects = [o];
    const parsed = subspaceSchema.parse(s);
    expect(parsed.music.tracks).toEqual([]);
    expect((parsed.objects[0] as ThingObject).hitbox).toEqual({ mode: 'sprite', rects: [] });
    expect((parsed.objects[0] as SpatialObject).tilt).toEqual({ x: 0, z: 0 });
    // The white box stays white.
    expect(parsed.surfaces.floor).toEqual({ color: null, texture: null, repeat: 4, pixelArt: false });
    expect(parsed.surfaces.wallOverrides).toEqual({});
  });

  it('rooms saved before removable walls and the sky keep every wall and the white void', () => {
    const s = createEmptySubspace('старый');
    const surfaces = s.surfaces as unknown as Record<string, unknown>;
    delete surfaces.removed;
    delete surfaces.sky;
    const parsed = subspaceSchema.parse(s);
    expect(parsed.surfaces.removed).toEqual([]);
    expect(parsed.surfaces.sky.kind).toBe('color');
    expect(parsed.surfaces.sky.color).toBeNull();
  });
});

describe('room surfaces', () => {
  it('walls share one look unless a wall has its own; bad colours and repeats are refused', () => {
    const s = createEmptySubspace('комната');
    s.surfaces.walls = { color: '#aa3322', texture: null, repeat: 6, pixelArt: false };
    s.surfaces.wallOverrides.east = { color: null, texture: 'a'.repeat(64), repeat: 2, pixelArt: true };
    expect(surfaceLook(s.surfaces, 'north').color).toBe('#aa3322');
    expect(surfaceLook(s.surfaces, 'east').repeat).toBe(2);
    expect(surfaceLook(s.surfaces, 'floor').color).toBeNull();
    expect(subspaceSchema.parse(s).surfaces.wallOverrides.east?.texture).toBe('a'.repeat(64));
    s.surfaces.floor = { ...s.surfaces.floor, repeat: 1000 };
    expect(subspaceSchema.safeParse(s).success).toBe(false);
    s.surfaces.floor = { ...s.surfaces.floor, repeat: 4, color: 'red; background: url(x)' };
    expect(subspaceSchema.safeParse(s).success).toBe(false);
  });

  it('the ceiling and walls can be taken away, never the floor; sky pictures travel with the room', () => {
    const s = createEmptySubspace('без стен');
    s.surfaces.removed = ['ceiling', 'north'];
    expect(isRemoved(s.surfaces, 'ceiling')).toBe(true);
    expect(isRemoved(s.surfaces, 'north')).toBe(true);
    expect(isRemoved(s.surfaces, 'south')).toBe(false);
    expect(isRemoved(s.surfaces, 'floor')).toBe(false);
    expect(subspaceSchema.parse(s).surfaces.removed).toEqual(['ceiling', 'north']);
    expect(subspaceSchema.safeParse({ ...s, surfaces: { ...s.surfaces, removed: ['floor'] } }).success).toBe(false);

    s.surfaces.sky = { ...s.surfaces.sky, kind: 'cube', panorama: 'b'.repeat(64), cube: { ...s.surfaces.sky.cube, top: 'c'.repeat(64) } };
    expect(surfaceAssetIds(s.surfaces).sort()).toEqual(['b'.repeat(64), 'c'.repeat(64)]);
    expect(subspaceSchema.parse(s).surfaces.sky.cube.top).toBe('c'.repeat(64));
  });
});

describe('windows', () => {
  it('a window object cuts its wall where it stands; hidden windows and posters do not', () => {
    const w = createWindowObject('окно', 'east', 1, 2);
    w.cutout = { mask: 'd'.repeat(64), invert: true };
    w.scale = 2;
    const hidden = { ...createWindowObject('закрыто', 'west', 0, 1), visible: false };
    const shapes = windowShapes([w, hidden, createWallObject('постер', 'north', 0, 1), createSpatialObject('x', 0, 0)]);
    expect(shapes).toHaveLength(1);
    expect(shapes[0]).toMatchObject({ wallId: 'east', x: 1, y: 2, w: w.size.w * 2, h: w.size.h * 2, mask: 'd'.repeat(64), invert: true });
    expect(objectAssetIds(w)).toContain('d'.repeat(64));
    const s = createEmptySubspace('с окном');
    s.objects = [w, createWallObject('старый постер', 'north', 0, 1)];
    const parsed = subspaceSchema.parse(s);
    expect(parsed.objects[0]).toMatchObject({ cutout: { mask: 'd'.repeat(64), invert: true } });
    expect(parsed.objects[1]).not.toHaveProperty('cutout');
  });

  it('windows and posters go on the floor and ceiling too; their surface coordinates map both ways', () => {
    const room = { width: 10, depth: 8, height: 4 };
    const floor = surfaceFrame('floor', room);
    expect(surfacePoint(floor, 2, 3)).toEqual({ x: 2, y: 0, z: -3 });
    const ceiling = surfaceFrame('ceiling', room);
    expect(surfacePoint(ceiling, 2, 3)).toEqual({ x: 2, y: 4, z: 3 });
    for (const id of ['north', 'east', 'floor', 'ceiling'] as const) {
      const f = surfaceFrame(id, room);
      expect(surfaceLocal(f, surfacePoint(f, 1.5, 0.5))).toEqual({ x: 1.5, y: 0.5 });
      // Seen from inside, never mirrored: right × up points into the room.
      const { right: r, up: u, normal: n } = f;
      expect([r.y * u.z - r.z * u.y, r.z * u.x - r.x * u.z, r.x * u.y - r.y * u.x].map((v) => v + 0)).toEqual([n.x, n.y, n.z]);
    }
    const s = createEmptySubspace('люк');
    s.objects = [createWindowObject('люк', 'floor', 0, 0), createWallObject('ковёр', 'ceiling', 1, 1)];
    expect(subspaceSchema.parse(s).objects.map((o) => o.kind === 'wall' && o.wallId)).toEqual(['floor', 'ceiling']);
    expect(windowShapes(s.objects)).toMatchObject([{ wallId: 'floor' }]);
  });

  it('masks open the wall where transparent, or where dark when the picture has no transparency', () => {
    const px = (...p: number[][]) => new Uint8ClampedArray(p.flat());
    // With transparency: alpha decides, colour does not.
    expect([...holeAlpha(px([0, 0, 0, 255], [255, 255, 255, 0]), false)]).toEqual([0, 255]);
    expect([...holeAlpha(px([0, 0, 0, 255], [255, 255, 255, 0]), true)]).toEqual([255, 0]);
    // Fully opaque: black opens, white stays.
    expect([...holeAlpha(px([0, 0, 0, 255], [255, 255, 255, 255]), false)]).toEqual([255, 0]);
    expect([...holeAlpha(px([0, 0, 0, 255], [255, 255, 255, 255]), true)]).toEqual([0, 255]);
  });
});

describe('hand-made colliders', () => {
  const spatial = (rotation: number) => {
    const o = createSpatialObject('шкаф', 1, -2);
    o.size = { w: 2, h: 2 };
    o.billboard = 'none';
    o.rotation = rotation;
    o.hitbox = { mode: 'auto', rects: [{ x: 0, y: 0, w: 0.3, h: 1 }, { x: 0.6, y: 0, w: 0.4, h: 0.5 }] };
    o.collision = { enabled: true, width: 2, depth: 0.4 };
    return o;
  };

  it('writing the automatic collider out as shapes changes nothing in the room', () => {
    for (const rotation of [0, 30, 90, 137]) {
      const o = spatial(rotation);
      const auto = objectColliders(o);
      const manual = objectColliders({ ...o, collision: { ...o.collision, shapes: autoShapes(o) } });
      expect(manual).toHaveLength(auto.length);
      manual.forEach((m, i) => {
        const a = auto[i]!;
        for (const k of ['minX', 'maxX', 'minZ', 'maxZ', 'minY', 'maxY'] as const) expect(m[k]).toBeCloseTo(a[k]!, 2);
      });
    }
  });

  it('boxes follow the object, cylinders are round, a size change scales them', () => {
    const o = spatial(0);
    o.collision = { enabled: true, width: 1, depth: 1, shapes: [{ kind: 'cylinder', x: 1, y: 1, z: 0, r: 0.5, h: 2 }] };
    const [c] = objectColliders(o);
    expect(c!.shape).toMatchObject({ kind: 'cyl', cx: 2, cz: -2, r: 0.5 });
    expect(c!.minY).toBeCloseTo(0);
    expect(c!.maxY).toBeCloseTo(2);
    o.scale = 2;
    const [big] = objectColliders(o);
    expect(big!.shape).toMatchObject({ kind: 'cyl', cx: 3, r: 1 });
    o.collision.shapes = [];
    expect(objectColliders(o)).toEqual([]);
  });

  it('a collider turned by a rule (yaw) follows even a camera-facing sprite', () => {
    const o = spatial(0);
    o.billboard = 'yaw';
    o.collision = { enabled: true, width: 2, depth: 1 };
    o.hitbox = { mode: 'sprite', rects: [] };
    const [square] = objectColliders(o);
    o.collision = { ...o.collision, yaw: 90 };
    const [turned] = objectColliders(o);
    expect(turned!.maxX - turned!.minX).toBeCloseTo(square!.maxZ - square!.minZ);
    expect(turned!.maxZ - turned!.minZ).toBeCloseTo(square!.maxX - square!.minX);
  });
});
