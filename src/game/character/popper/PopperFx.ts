import * as THREE from 'three';
import { withAmbience } from '../../ambience/lightingChunk';
import { graphicsPref, PARTICLE_SHARE } from '../../graphics';
import { hash } from '../animMath';
import { CONFETTI_SHAPES, GARLAND_PALETTE, popperArtUrl, type ConfettiShape, type PopperPalette } from './popperArt';

/*
 * «Хлопушка»: what flies out of the popper. Lives in the room (not on the Матия), so the paper
 * stays where it fell when she walks off.
 *
 * - paper: bits in the player's own colours (from their @nick; the garland's without one) that
 *   tumble (the back of each is paler), slow down in the air at once, flutter side to side on the
 *   way down and lie flat on the floor, then melt away;
 * - streamers: curly ribbons shot up that fall slower than the paper and lie in loops;
 * - sparks: gold stars that twinkle out in the first second, lit by themselves;
 * - the bang: a pencil star at the mouth for a few frames and three puffs of smoke;
 * - one bit is aimed: it comes down on her head and stays there a while.
 *
 * One PopperFx per scene, shared by every Матия in it (PopperFx.acquire): a crowd firing at once
 * costs the same few draw calls (4 paper meshes, 1 ribbon mesh, the flashes) and never more than
 * the caps below; the more shots in the last seconds, the smaller each one. Every Матия holding it
 * steps it from her own update (step(): once a frame however many call); with nobody left it runs
 * on its own rAF until the paper has melted. Not from a draw hook (Scene/mesh onBeforeRender): the
 * paper changed there was lost from the picture (the e2e's screenshots showed none of it).
 */

/** Paper bits in one shot (alone in the room, all particles on). */
const PAPER = 140;
const STREAMERS = 7;
const SPARKS = 18;
/** Alive at once in the whole room, from everyone's shots; past them the oldest go first. */
const PAPER_CAP = 1400;
const STREAMER_CAP = 48;
const FLASH_CAP = 140;
/** Shots counted as a crowd: within this many seconds. */
const CROWD_S = 3;
/** Seconds on the floor before melting, and how long the melt takes. */
const FLOOR_STAY = [8, 10] as const;
const MELT = 0.9;
/** Air: how fast speed dies (1/s), and the pull down (m/s²). Terminal fall ≈ G / DRAG. */
const DRAG = 3.1;
const G = 3.4;
const STREAMER_NODES = 18;
const STREAMER_SEG = 0.07;

const textures = new Map<string, THREE.Texture>();

/** A picture drawn at `scale`× its own size onto a canvas (an SVG loads as small as its viewBox). */
export function popperTexture(name: Parameters<typeof popperArtUrl>[0], scale = 4, wrap = false): THREE.Texture {
  const key = `${name}:${scale}`;
  let tex = textures.get(key);
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 4;
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  if (wrap) t.wrapS = THREE.RepeatWrapping;
  const img = new Image();
  img.onload = () => {
    // An SVG comes as small as its viewBox and is drawn `scale`× larger; the author's PNG may be big
    // already: no side over 1024.
    const k = Math.min(scale, 1024 / Math.max(1, img.naturalWidth, img.naturalHeight));
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    // The size changed: if the empty 4x4 was already sent to the GPU, its storage keeps that size
    // (WebGL 2 texStorage) and the picture never gets in - the paper stayed see-through. Dropped,
    // it is sent again whole at the next draw.
    t.dispose();
    t.needsUpdate = true;
  };
  img.onerror = () => console.warn(`[popper] the picture ${name} did not load`);
  img.src = popperArtUrl(name);
  textures.set(key, t);
  return t;
}

/** Instanced paper needs the instance's own place for the room's light (lightingChunk uses modelMatrix alone). */
function paperMaterial(shape: ConfettiShape): THREE.MeshBasicMaterial {
  const m = withAmbience(
    new THREE.MeshBasicMaterial({ map: popperTexture(`confetti-${shape}`), side: THREE.DoubleSide, alphaTest: 0.45 }),
    (shader) => {
      // The back of a bit of paper is paler (the colour is printed on one side).
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif (!gl_FrontFacing) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), 0.25);');
    },
  );
  const compile = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    compile.call(m, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace(
      'vAvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;',
      '#ifdef USE_INSTANCING\nvAvWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;\n#else\nvAvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#endif',
    );
  };
  m.customProgramCacheKey = ((key) => () => `${key()}|paper`)(m.customProgramCacheKey);
  return m;
}

interface Paper {
  shape: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Quaternion;
  axis: THREE.Vector3;
  spin: number;
  size: number;
  colour: THREE.Color;
  flutter: number;
  phase: number;
  /** Seconds alive; on the floor from `landed` (null while flying). */
  age: number;
  landed: number | null;
  stay: number;
  floorY: number;
  /** Aimed at the head: follows `target` (its Матия's crown; null once she is gone) and lies on it. */
  head?: { target: () => THREE.Vector3 | null; land: number; from: THREE.Vector3; apex: THREE.Vector3; sit: number; off: number };
}

interface Streamer {
  nodes: THREE.Vector3[];
  prev: THREE.Vector3[];
  colour: THREE.Color;
  age: number;
  twist: number;
  curl: number;
  floorY: number;
  life: number;
}

interface Flash {
  sprite: THREE.Sprite;
  age: number;
  life: number;
  vel: THREE.Vector3;
  kind: 'spark' | 'burst' | 'puff';
  size: number;
  spin: number;
  twinkle: number;
}

/** The aimed bit: when it lands on the head and where the head is. */
export interface HeadAim {
  land: number;
  target: () => THREE.Vector3 | null;
}

const tmpM = new THREE.Matrix4();
const tmpQ = new THREE.Quaternion();
const tmpV = new THREE.Vector3();
const tmpS = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const FLAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

const shared = new WeakMap<THREE.Object3D, PopperFx>();

export class PopperFx {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[];
  /** All the ribbons in one mesh: STREAMER_CAP slots, the live ones written first. */
  readonly ribbons: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  papers: Paper[] = [];
  private streamers: Streamer[] = [];
  private flashes: Flash[] = [];
  private seed = Math.random() * 1000;
  /** When shots were fired (performance.now ms), for the crowd. */
  private shots: number[] = [];
  /** How the bit on her head lies: flat, tipped toward the camera so it reads from above. */
  private readonly sit = new THREE.Quaternion();
  private users = 0;
  private last = -1;
  private disposed = false;

  /** The room's shared one under `root` (made on first use); give it back with release(). */
  static acquire(root: THREE.Object3D): PopperFx {
    let fx = shared.get(root);
    if (!fx || fx.disposed) {
      fx = new PopperFx();
      shared.set(root, fx);
      root.add(fx.group);
    }
    fx.users++;
    return fx;
  }

  /** A Матия is gone: when nobody holds it, what is left runs out on its own and it is taken down. */
  release(): void {
    this.users = Math.max(0, this.users - 1);
    if (this.users > 0) return;
    if (!this.busy) return this.dispose();
    const run = () => {
      if (this.disposed) return;
      if (this.users > 0) return; // someone took it again: they step it
      this.step(this.yaw);
      if (!this.busy) return this.dispose();
      requestAnimationFrame(run);
    };
    requestAnimationFrame(run);
  }

  constructor() {
    this.group.name = 'popper-fx';
    this.meshes = CONFETTI_SHAPES.map((shape) => {
      const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), paperMaterial(shape), PAPER_CAP);
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PAPER_CAP * 3), 3);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    });
    const geo = new THREE.BufferGeometry();
    const verts = STREAMER_CAP * STREAMER_NODES * 2;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(verts * 2), 2).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let r = 0; r < STREAMER_CAP; r++) {
      const o = r * STREAMER_NODES * 2;
      for (let n = 0; n < STREAMER_NODES - 1; n++) idx.push(o + n * 2, o + n * 2 + 1, o + n * 2 + 2, o + n * 2 + 1, o + n * 2 + 3, o + n * 2 + 2);
    }
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.ribbons = new THREE.Mesh(geo, withAmbience(new THREE.MeshBasicMaterial({ map: popperTexture('streamer', 2, true), vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.4 })));
    this.ribbons.frustumCulled = false;
    this.ribbons.name = 'popper-ribbons';
    this.group.add(this.ribbons);
  }

  get busy(): boolean {
    return this.papers.length > 0 || this.streamers.length > 0 || this.flashes.length > 0;
  }

  /** What is alive now (for checks and the e2e). */
  get counts(): { paper: number; ribbons: number; flashes: number } {
    return { paper: this.papers.length, ribbons: this.streamers.length, flashes: this.flashes.length };
  }

  /** The camera's turn last given (for the steps with nobody left). */
  private yaw = 0;

  /** The clock: every holder calls it each frame, the first call of a frame moves it, the rest are skipped. */
  step(cameraYaw: number): void {
    if (this.disposed) return;
    this.yaw = cameraYaw;
    const now = performance.now();
    if (this.last < 0) this.last = now;
    const dt = (now - this.last) / 1000;
    if (dt < 0.003) return;
    this.last = now;
    this.update(dt, cameraYaw);
  }

  /** How big a shot is now: smaller with every shot in the last seconds, and with fewer particles in «Графика». */
  private share(): number {
    const now = performance.now();
    this.shots = this.shots.filter((t) => now - t < CROWD_S * 1000);
    const crowd = 1 / (1 + 0.35 * Math.max(0, this.shots.length - 1));
    this.shots.push(now);
    return Math.max(0.15, crowd) * Math.max(0.25, PARTICLE_SHARE[graphicsPref('particles')]);
  }

  /**
   * One shot from `mouth` along `dir` (world, unit), the floor at `floorY`; `scale` = the Матия's
   * size; `head` = the aimed bit (none: no aimed bit); `palette` = the player's own colours
   * (popperPalette of their @nick).
   */
  shoot(mouth: THREE.Vector3, dir: THREE.Vector3, floorY: number, scale = 1, head?: HeadAim, palette: PopperPalette = GARLAND_PALETTE): void {
    const confetti = palette.confetti;
    const streamers = palette.streamers;
    const share = this.share();
    const paperN = Math.round(PAPER * share);
    const streamerN = Math.max(2, Math.round(STREAMERS * share));
    const sparkN = Math.max(4, Math.round(SPARKS * share));
    const rnd = () => hash((this.seed += 1.37));
    const side = new THREE.Vector3().crossVectors(dir, UP);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize();
    const back = new THREE.Vector3().crossVectors(side, dir).normalize();
    const cone = (spread: number) => {
      const a = rnd() * Math.PI * 2;
      const r = Math.sqrt(rnd()) * spread;
      return dir.clone().multiplyScalar(Math.cos(r)).addScaledVector(side, Math.sin(r) * Math.cos(a)).addScaledVector(back, Math.sin(r) * Math.sin(a)).normalize();
    };
    // Paper. Past the cap the oldest go (they are on the floor by now); the bits on heads stay.
    if (this.papers.length + paperN + 1 > PAPER_CAP) {
      let drop = this.papers.length + paperN + 1 - PAPER_CAP;
      this.papers = this.papers.filter((p) => !!p.head || drop-- <= 0);
    }
    for (let i = 0; i < paperN; i++) {
      const v = cone(0.5).multiplyScalar((3.0 + rnd() * 3.6) * Math.sqrt(scale));
      this.papers.push({
        shape: Math.floor(rnd() * CONFETTI_SHAPES.length),
        pos: mouth.clone().addScaledVector(v, 0.012),
        vel: v,
        rot: new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 6.3, rnd() * 6.3, rnd() * 6.3)),
        axis: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(),
        spin: (5 + rnd() * 9) * (rnd() < 0.5 ? -1 : 1),
        size: (0.07 + rnd() * 0.05) * scale,
        colour: new THREE.Color(confetti[Math.floor(rnd() * confetti.length)]!),
        flutter: 0.25 + rnd() * 0.35,
        phase: rnd() * 6.3,
        age: 0,
        landed: null,
        stay: FLOOR_STAY[0] + rnd() * (FLOOR_STAY[1] - FLOOR_STAY[0]),
        floorY: floorY + 0.002 + rnd() * 0.004,
      });
    }
    if (head) {
      const from = mouth.clone();
      this.papers.push({
        shape: 0,
        pos: from.clone(),
        vel: new THREE.Vector3(),
        rot: new THREE.Quaternion(),
        axis: new THREE.Vector3(0.3, 1, 0.2).normalize(),
        spin: 7,
        size: 0.12 * scale,
        colour: new THREE.Color(confetti[0]),
        flutter: 0,
        phase: rnd() * 6.3,
        age: 0,
        landed: null,
        stay: FLOOR_STAY[1],
        floorY: floorY + 0.003,
        head: { target: head.target, land: head.land, from, apex: from.clone().addScaledVector(dir, 0.5 * scale).add(new THREE.Vector3(0, 1.1 * scale, 0)), sit: 3.6, off: (rnd() - 0.5) * 0.04 },
      });
    }
    // Streamers.
    while (this.streamers.length + streamerN > STREAMER_CAP) this.streamers.shift();
    for (let i = 0; i < streamerN; i++) {
      const v = cone(0.3).multiplyScalar((3.6 + rnd() * 2.2) * Math.sqrt(scale));
      const nodes: THREE.Vector3[] = [];
      const prev: THREE.Vector3[] = [];
      for (let n = 0; n < STREAMER_NODES; n++) {
        const p = mouth.clone().addScaledVector(dir, -0.004 * n);
        nodes.push(p);
        // Verlet: the head node starts moving, the rest are pulled along by the chain.
        prev.push(n === 0 ? p.clone().addScaledVector(v, -1 / 60) : p.clone());
      }
      this.streamers.push({
        nodes,
        prev,
        colour: new THREE.Color(streamers[i % streamers.length]!),
        age: 0,
        twist: rnd() * 6.3,
        curl: 0.9 + rnd() * 0.8,
        floorY: floorY + 0.004,
        life: FLOOR_STAY[0] + 2 + rnd() * 2,
      });
    }
    // The bang, smoke and sparks.
    this.flash('burst', mouth, new THREE.Vector3(), 0.8 * scale, 0.3);
    for (let i = 0; i < 3; i++) this.flash('puff', mouth.clone().addScaledVector(dir, 0.05 * i), cone(0.6).multiplyScalar(0.35 + rnd() * 0.25).add(new THREE.Vector3(0, 0.25, 0)), (0.16 + rnd() * 0.08) * scale, 0.9 + rnd() * 0.4);
    for (let i = 0; i < sparkN; i++) this.flash('spark', mouth.clone(), cone(0.8).multiplyScalar((1.8 + rnd() * 3.4) * Math.sqrt(scale)), (0.2 + rnd() * 0.12) * scale, 0.8 + rnd() * 0.8);
  }

  private flash(kind: Flash['kind'], at: THREE.Vector3, vel: THREE.Vector3, size: number, life: number): void {
    if (this.flashes.length >= FLASH_CAP) {
      const old = this.flashes.shift()!;
      old.sprite.removeFromParent();
      old.sprite.material.dispose();
    }
    const map = popperTexture(kind === 'spark' ? 'spark' : kind === 'burst' ? 'popper-burst' : 'popper-puff', kind === 'burst' ? 2 : 3);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, rotation: Math.random() * 6.3 }));
    sprite.position.copy(at);
    sprite.renderOrder = 10_001;
    sprite.scale.setScalar(0.001);
    this.group.add(sprite);
    this.flashes.push({ sprite, age: 0, life, vel, kind, size, spin: (Math.random() - 0.5) * 4, twinkle: 9 + Math.random() * 12 });
  }

  /** `cameraYaw`: the camera's turn, so ribbons show their flat side to it. */
  update(dt: number, cameraYaw: number): void {
    if (!this.busy) return;
    dt = Math.min(dt, 1 / 20);
    this.sit.setFromEuler(new THREE.Euler(-Math.PI / 2 + 0.55, cameraYaw, 0.25, 'YXZ'));
    this.updatePaper(dt);
    this.updateStreamers(dt, cameraYaw);
    this.updateFlashes(dt);
  }

  private updatePaper(dt: number): void {
    const counts = this.meshes.map(() => 0);
    const keep: Paper[] = [];
    for (const p of this.papers) {
      p.age += dt;
      let scale = p.size;
      if (p.head) {
        this.flyToHead(p, dt);
      } else if (p.landed === null) {
        p.vel.y -= G * dt;
        p.vel.multiplyScalar(Math.exp(-DRAG * dt));
        p.pos.addScaledVector(p.vel, dt);
        // Falling paper sways side to side and slows its tumble a little.
        const falling = Math.min(1, Math.max(0, -p.vel.y / 0.8));
        p.pos.x += Math.cos(p.age * 5.2 + p.phase) * p.flutter * falling * dt;
        p.pos.z += Math.sin(p.age * 4.1 + p.phase) * p.flutter * 0.6 * falling * dt;
        p.rot.multiply(tmpQ.setFromAxisAngle(p.axis, p.spin * dt * (1 - 0.4 * falling)));
        if (p.pos.y <= p.floorY) {
          p.pos.y = p.floorY;
          p.landed = p.age;
          // Lies flat, either side up, turned any way.
          p.rot.copy(FLAT).premultiply(tmpQ.setFromAxisAngle(UP, p.phase)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), p.spin > 0 ? 0 : Math.PI));
        }
      } else {
        const on = p.age - p.landed;
        if (on > p.stay + MELT) continue;
        if (on > p.stay) scale *= 1 - (on - p.stay) / MELT;
      }
      const mesh = this.meshes[p.shape]!;
      const i = counts[p.shape]!++;
      // Strips are long.
      tmpS.set(scale * (p.shape === 2 ? 1.6 : 1), scale * (p.shape === 2 ? 0.55 : 1), 1);
      mesh.setMatrixAt(i, tmpM.compose(p.pos, p.rot, tmpS));
      mesh.setColorAt(i, p.colour);
      keep.push(p);
    }
    this.papers = keep;
    this.meshes.forEach((m, s) => {
      m.count = counts[s]!;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    });
  }

  /**
   * The aimed bit: out with the cloud to above her, then down in a swaying fall onto her head, where
   * it lies (following the head) for a while, then slides off to the floor.
   */
  private flyToHead(p: Paper, dt: number): void {
    const h = p.head!;
    const target = h.target();
    if (p.age < h.land) {
      const up = Math.min(1, p.age / 0.45);
      const ease = 1 - (1 - up) * (1 - up);
      const pos = tmpV.lerpVectors(h.from, h.apex, ease);
      if (p.age > 0.45 && target) {
        // Down from the top of the cloud onto the head, swaying, slowing as it nears.
        const u = (p.age - 0.45) / (h.land - 0.45);
        const s = u * u * (3 - 2 * u);
        const goal = target.clone().add(new THREE.Vector3(h.off, 0.004, 0));
        pos.lerpVectors(h.apex, goal, s);
        pos.x += Math.sin(u * 9 + p.phase) * 0.14 * (1 - u);
      }
      p.pos.copy(pos);
      const settle = Math.max(0, (p.age - (h.land - 0.5)) / 0.5);
      p.rot.multiply(tmpQ.setFromAxisAngle(p.axis, p.spin * dt * (1 - settle)));
      if (settle > 0) p.rot.slerp(this.sit, Math.min(1, settle * 0.5 + dt * 6));
      if (target || p.age < 0.45) return;
    } else {
      const sat = p.age - h.land;
      if (sat < h.sit && target) {
        p.pos.copy(target).add(new THREE.Vector3(h.off, 0.004, 0));
        p.rot.slerp(this.sit, Math.min(1, dt * 10));
        return;
      }
    }
    // Slides off (or she is gone): becomes an ordinary bit of paper, falling.
    p.head = undefined;
    p.vel.set(0.3, 0.2, 0);
    p.flutter = 0.4;
  }

  private updateStreamers(dt: number, yaw: number): void {
    const toCam = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const keep: Streamer[] = [];
    for (const s of this.streamers) {
      s.age += dt;
      if (s.age > s.life + MELT) continue;
      // Verlet with heavy air: the ribbon flies out head first and floats down slower than paper.
      const damp = Math.exp(-2.6 * dt);
      for (let n = 0; n < s.nodes.length; n++) {
        const p = s.nodes[n]!;
        const q = s.prev[n]!;
        if (p.y <= s.floorY + 1e-4 && s.age > 0.3) {
          q.copy(p);
          continue;
        }
        const vx = (p.x - q.x) * damp;
        const vy = (p.y - q.y) * damp;
        const vz = (p.z - q.z) * damp;
        q.copy(p);
        p.x += vx;
        p.y += vy - G * 0.55 * dt * dt;
        p.z += vz;
        if (p.y < s.floorY) p.y = s.floorY;
      }
      for (let it = 0; it < 3; it++) {
        for (let n = 1; n < s.nodes.length; n++) {
          const a = s.nodes[n - 1]!;
          const b = s.nodes[n]!;
          tmpV.subVectors(b, a);
          const d = tmpV.length() || 1e-6;
          const diff = (d - STREAMER_SEG) / d;
          // The head leads in the first moments (it is what was shot); after that both ends give.
          const wa = n === 1 && s.age < 0.25 ? 0 : 0.5;
          a.addScaledVector(tmpV, diff * wa);
          b.addScaledVector(tmpV, -diff * (1 - wa));
        }
      }
      this.writeRibbon(s, keep.length, toCam);
      keep.push(s);
    }
    this.streamers = keep;
    const geo = this.ribbons.geometry;
    geo.setDrawRange(0, keep.length * (STREAMER_NODES - 1) * 6);
    if (keep.length) {
      for (const name of ['position', 'uv', 'color']) {
        const attr = geo.attributes[name] as THREE.BufferAttribute;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, keep.length * STREAMER_NODES * 2 * attr.itemSize);
        attr.needsUpdate = true;
      }
    }
  }

  /** A ribbon into its slot of the shared mesh: flat to the camera, turning edge-on along its length as it curls. */
  private writeRibbon(s: Streamer, slot: number, toCam: THREE.Vector3): void {
    const geo = this.ribbons.geometry;
    const o = slot * STREAMER_NODES * 2;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const col = geo.attributes.color as THREE.BufferAttribute;
    const melt = s.age > s.life ? 1 - (s.age - s.life) / MELT : 1;
    const width = 0.06 * melt;
    const along = new THREE.Vector3();
    const side = new THREE.Vector3();
    const curlOff = new THREE.Vector3();
    for (let n = 0; n < s.nodes.length; n++) {
      const p = s.nodes[n]!;
      const a = s.nodes[Math.max(0, n - 1)]!;
      const b = s.nodes[Math.min(s.nodes.length - 1, n + 1)]!;
      along.subVectors(b, a).normalize();
      side.crossVectors(along, toCam);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      // The curl: the ribbon winds round its own line (a spiral seen from the side).
      const ang = n * s.curl + s.twist + s.age * 2.2;
      const c = Math.cos(ang);
      curlOff.copy(side).multiplyScalar(Math.sin(ang) * 0.04).addScaledVector(toCam, c * 0.015);
      const w = width * (0.35 + 0.65 * Math.abs(c));
      const pale = c < 0 ? 0.25 : 0;
      for (let e = 0; e < 2; e++) {
        const k = e ? 1 : -1;
        pos.setXYZ(o + n * 2 + e, p.x + curlOff.x + side.x * w * k * 0.5, p.y + curlOff.y + side.y * w * k * 0.5, p.z + curlOff.z + side.z * w * k * 0.5);
        uv.setXY(o + n * 2 + e, n * 0.12, e);
        col.setXYZ(o + n * 2 + e, s.colour.r + (1 - s.colour.r) * pale, s.colour.g + (1 - s.colour.g) * pale, s.colour.b + (1 - s.colour.b) * pale);
      }
    }
  }

  private updateFlashes(dt: number): void {
    const keep: Flash[] = [];
    for (const f of this.flashes) {
      f.age += dt;
      const u = f.age / f.life;
      if (u >= 1) {
        f.sprite.removeFromParent();
        f.sprite.material.dispose();
        continue;
      }
      const m = f.sprite.material;
      if (f.kind === 'burst') {
        // Out in two frames, then shrinks a little while it fades.
        const grow = Math.min(1, f.age / 0.05);
        f.sprite.scale.setScalar(f.size * (0.5 + 0.5 * grow) * (1 - 0.25 * u));
        m.opacity = 1 - u * u;
      } else if (f.kind === 'puff') {
        f.vel.multiplyScalar(Math.exp(-2.2 * dt));
        f.sprite.position.addScaledVector(f.vel, dt);
        f.sprite.scale.setScalar(f.size * (0.4 + 0.9 * Math.sqrt(u)));
        m.opacity = 0.75 * (1 - u);
        m.rotation += f.spin * dt * 0.3;
      } else {
        f.vel.y -= 1.2 * dt;
        f.vel.multiplyScalar(Math.exp(-3 * dt));
        f.sprite.position.addScaledVector(f.vel, dt);
        const tw = 0.6 + 0.4 * Math.sin(f.age * f.twinkle);
        f.sprite.scale.setScalar(f.size * tw * (1 - 0.5 * u));
        m.opacity = Math.min(1, (1 - u) * 1.6);
        m.rotation += f.spin * dt;
      }
      keep.push(f);
    }
    this.flashes = keep;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.ribbons.geometry.dispose();
    this.ribbons.material.dispose();
    for (const f of this.flashes) f.sprite.material.dispose();
    for (const m of this.meshes) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    this.papers = [];
    this.streamers = [];
    this.flashes = [];
    this.group.removeFromParent();
  }
}
