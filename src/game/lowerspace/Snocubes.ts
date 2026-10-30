import * as THREE from 'three';
import { SNOCUBES } from '../../config/lowerspace';
import { snocubesAround, type Snocube } from '../../model/lowerspace';
import { EDGE_FRAGMENT, EDGE_VERTEX } from './snocubeShaders';
import { BOX_FRAGMENT, BOX_VERTEX } from './snocubeSky';
import { SKY_TILE, skyAtlas } from './spaceGenerator';

/** A cube seen through or stood in fades to this. */
const FADED = 0.35;
/** How quickly a cube fades out of the way and back, per second. */
const FADE_RATE = 6;
/** The world round the player is gone over again after this many metres of walking. */
const REBUILD_AFTER = 16;
/** The chalk is redrawn this many times a second. */
const BOIL_FPS = 7;
/** The most layers a sky has (Void Fire has six). */
const MAX_LAYERS = 6;
/** Metres of a cube per pixel of its sky: chunky pixel art at the usual camera distance. */
const SKY_TEXEL = 0.05;
/** Stroke width, CSS px. */
const STROKE_PX = 2.4;

interface LiveCube {
  cube: Snocube;
  root: THREE.Group;
  box: THREE.Mesh<THREE.BoxGeometry, THREE.ShaderMaterial>;
  edge: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  alpha: number;
}

/** The twelve edges of a unit box as ribbons of a few segments each, a little past the corners. */
function edgeGeometry(): THREE.BufferGeometry {
  const c = [-0.5, 0.5];
  const edges: [THREE.Vector3, THREE.Vector3][] = [];
  for (const a of c) for (const b of c) {
    edges.push([new THREE.Vector3(-0.5, a, b), new THREE.Vector3(0.5, a, b)]);
    edges.push([new THREE.Vector3(a, -0.5, b), new THREE.Vector3(a, 0.5, b)]);
    edges.push([new THREE.Vector3(a, b, -0.5), new THREE.Vector3(a, b, 0.5)]);
  }
  const SEGMENTS = 6;
  const pos: number[] = [];
  const aA: number[] = [];
  const aB: number[] = [];
  const aT: number[] = [];
  const aSide: number[] = [];
  const aEdge: number[] = [];
  const index: number[] = [];
  edges.forEach(([A, B], e) => {
    // Every edge runs past its corners by its own amount, as a quick hand does.
    const over0 = 0.03 + 0.05 * ((e * 0.618) % 1);
    const over1 = 0.03 + 0.05 * ((e * 0.382 + 0.5) % 1);
    const base = pos.length / 3;
    for (let k = 0; k <= SEGMENTS; k++) {
      const t = -over0 + (1 + over0 + over1) * (k / SEGMENTS);
      const p = A.clone().lerp(B, t);
      for (const side of [-1, 1]) {
        pos.push(p.x, p.y, p.z);
        aA.push(A.x, A.y, A.z);
        aB.push(B.x, B.y, B.z);
        aT.push(t);
        aSide.push(side);
        aEdge.push(e);
      }
      if (k < SEGMENTS) {
        const i = base + k * 2;
        index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aA', new THREE.Float32BufferAttribute(aA, 3));
  g.setAttribute('aB', new THREE.Float32BufferAttribute(aB, 3));
  g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(aSide, 1));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(aEdge, 1));
  g.setIndex(index);
  return g;
}

/**
 * The snocubes round the player in Lowerspace: built from the world's hash as she walks, breathing,
 * their outlines boiling; the one she is in and those between her and the camera let her be seen.
 */
export class Snocubes {
  readonly group = new THREE.Group();
  private readonly live = new Map<string, LiveCube>();
  /** Snocubelets: drawn the same way, but placed (and turned) by whoever moves them. */
  private readonly loose = new Map<string, LiveCube>();
  private centre: { x: number; z: number } | null = null;
  /** One cube broken for a moment (a lag of the far lands): stretched by `scale` and slipped by `shift`, metres. */
  private broken: { id: string; scale: THREE.Vector3; shift: THREE.Vector3 } | null = null;
  private readonly boxGeometry = new THREE.BoxGeometry(1, 1, 1);
  private readonly edges = edgeGeometry();
  private readonly resolution = new THREE.Vector2(1, 1);
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpB = new THREE.Vector3();

  constructor(
    private readonly reducedMotion: () => boolean,
  ) {}

  /** The first of the cubes drawn round the player that passes `test` (the one she is in, say). */
  find(test: (c: Snocube) => boolean): Snocube | null {
    for (const l of this.live.values()) if (test(l.cube)) return l.cube;
    return null;
  }

  /** The cubes drawn round the player now. */
  get cubes(): Snocube[] {
    return [...this.live.values()].map((l) => l.cube);
  }

  /**
   * The snocubelets to draw this frame, where they are now; `roll` tips each one over (they tumble as
   * they fly). Those not in the list are taken away.
   */
  setLoose(cubes: readonly { cube: Snocube; roll: number }[]): void {
    const want = new Set<string>();
    for (const { cube, roll } of cubes) {
      want.add(cube.id);
      let l = this.loose.get(cube.id);
      if (!l) this.loose.set(cube.id, (l = this.build(cube)));
      l.cube = cube;
      l.root.position.set(cube.x, cube.y, cube.z);
      l.root.rotation.set(roll, cube.yaw, 0, 'YXZ');
    }
    for (const [id, l] of this.loose) {
      if (want.has(id)) continue;
      this.group.remove(l.root);
      l.box.material.dispose();
      l.edge.material.dispose();
      this.loose.delete(id);
    }
  }

  /** Breaks one cube for now (see `broken`), or mends it (null). */
  distort(id: string | null, scale?: THREE.Vector3, shift?: THREE.Vector3): void {
    this.broken = id && scale && shift ? { id, scale, shift } : null;
  }

  update(dt: number, time: number, camera: THREE.Camera, self: THREE.Vector3, buffer: THREE.Vector2, pixelRatio: number): void {
    if (!this.centre || Math.hypot(self.x - this.centre.x, self.z - this.centre.z) > REBUILD_AFTER) this.rebuild(self.x, self.z);
    this.resolution.copy(buffer);
    const reduced = this.reducedMotion();
    const frame = reduced ? 0 : Math.floor(time * BOIL_FPS);
    const k = Math.min(1, dt * FADE_RATE);
    for (const l of [...this.live.values(), ...this.loose.values()]) {
      const c = l.cube;
      const breath = 1 + SNOCUBES.breath.amount * (reduced ? 0.5 : 1) * Math.sin(Math.PI * 2 * (time / c.period + c.phase));
      l.root.scale.set(c.w * breath, c.h * breath, c.d * breath);
      const b = this.broken?.id === c.id ? this.broken : null;
      if (b) l.root.scale.multiply(b.scale);
      if (b || l.root.userData.broken) l.root.position.set(c.x + (b?.shift.x ?? 0), c.y + (b?.shift.y ?? 0), c.z + (b?.shift.z ?? 0));
      l.root.userData.broken = !!b;
      l.root.updateMatrixWorld();
      // In the box's own unit space: is she inside, is it between her and the camera.
      const me = l.root.worldToLocal(this.tmpA.copy(self));
      const eye = l.root.worldToLocal(this.tmpB.copy(camera.position));
      const inside = Math.abs(me.x) <= 0.5 && Math.abs(me.y) <= 0.5 && Math.abs(me.z) <= 0.5;
      const target = inside || segmentHitsUnitBox(eye, me) ? FADED : 1;
      l.alpha += (target - l.alpha) * k;
      if (Math.abs(l.alpha - target) < 0.002) l.alpha = target;
      const see = l.alpha < 0.999;
      const box = l.box.material;
      box.transparent = see;
      box.depthWrite = !see;
      l.box.renderOrder = see ? 20 : 0;
      l.edge.renderOrder = see ? 21 : 1;
      const size = box.uniforms.uSize!.value as THREE.Vector3;
      size.copy(l.root.scale);
      (box.uniforms.uCam!.value as THREE.Vector3).copy(eye).multiply(size);
      box.uniforms.uAlpha!.value = l.alpha;
      const edge = l.edge.material;
      (edge.uniforms.uSize!.value as THREE.Vector3).copy(size);
      edge.uniforms.uFrame!.value = frame;
      edge.uniforms.uAlpha!.value = 0.55 + 0.45 * l.alpha;
      (edge.uniforms.uResolution!.value as THREE.Vector2).copy(this.resolution);
      edge.uniforms.uWidth!.value = STROKE_PX * pixelRatio;
    }
  }

  private rebuild(x: number, z: number): void {
    this.centre = { x, z };
    const want = new Map(snocubesAround(x, z, SNOCUBES.drawRadius).map((c) => [c.id, c]));
    for (const [id, l] of this.live) {
      if (want.has(id)) continue;
      this.group.remove(l.root);
      l.box.material.dispose();
      l.edge.material.dispose();
      this.live.delete(id);
    }
    for (const [id, cube] of want) if (!this.live.has(id)) this.live.set(id, this.build(cube));
  }

  private build(cube: Snocube): LiveCube {
    const sky = skyAtlas(cube.theme);
    const depths = Array.from({ length: MAX_LAYERS }, (_, i) => sky.depths[i] ?? 0);
    const box = new THREE.Mesh(
      this.boxGeometry,
      new THREE.ShaderMaterial({
        vertexShader: BOX_VERTEX,
        fragmentShader: BOX_FRAGMENT,
        defines: { MAX_LAYERS, SKY_TILE: SKY_TILE.toFixed(1), INSIDE_TEXEL: ((Math.PI * 2) / (7 * SKY_TILE)).toFixed(8) },
        uniforms: {
          uSize: { value: new THREE.Vector3(cube.w, cube.h, cube.d) },
          uCam: { value: new THREE.Vector3() },
          uAlpha: { value: 1 },
          uAtlas: { value: sky.texture },
          uLayers: { value: sky.layers },
          uDepth: { value: depths },
          uBase: { value: sky.base },
          uTexel: { value: SKY_TEXEL },
          uOffset: { value: new THREE.Vector2(cube.seed, (cube.seed * 7.31) % 1) },
        },
        side: THREE.DoubleSide,
      }),
    );
    const edge = new THREE.Mesh(
      this.edges,
      new THREE.ShaderMaterial({
        vertexShader: EDGE_VERTEX,
        fragmentShader: EDGE_FRAGMENT,
        uniforms: {
          uSize: { value: new THREE.Vector3(cube.w, cube.h, cube.d) },
          uFrame: { value: 0 },
          uSeed: { value: cube.seed },
          uResolution: { value: new THREE.Vector2(1, 1) },
          uWidth: { value: STROKE_PX },
          uAlpha: { value: 1 },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    // The ribbons are turned to the screen in the shader: their box is no guide to where they are.
    edge.frustumCulled = false;
    const root = new THREE.Group();
    root.position.set(cube.x, cube.y, cube.z);
    root.rotation.y = cube.yaw;
    root.scale.set(cube.w, cube.h, cube.d);
    root.add(box, edge);
    this.group.add(root);
    return { cube, root, box, edge, alpha: 1 };
  }

  dispose(): void {
    for (const l of [...this.live.values(), ...this.loose.values()]) {
      l.box.material.dispose();
      l.edge.material.dispose();
    }
    this.live.clear();
    this.loose.clear();
    this.boxGeometry.dispose();
    this.edges.dispose();
  }
}

/** Whether the segment a → b (unit-box space) passes through the box. */
function segmentHitsUnitBox(a: THREE.Vector3, b: THREE.Vector3): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const axis of ['x', 'y', 'z'] as const) {
    const d = b[axis] - a[axis];
    if (Math.abs(d) < 1e-9) {
      if (Math.abs(a[axis]) > 0.5) return false;
      continue;
    }
    let ta = (-0.5 - a[axis]) / d;
    let tb = (0.5 - a[axis]) / d;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 > t1) return false;
  }
  return true;
}
