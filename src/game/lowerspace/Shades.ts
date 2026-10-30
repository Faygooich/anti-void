import * as THREE from 'three';
import { SHADES } from '../../config/lowerspace';
import type { CharacterData } from '../../types/character';
import { SpriteCharacterRenderer } from '../character/SpriteCharacterRenderer';
import type { TextureCache } from '../rendering/TextureCache';
import { TEXEL } from './SkyDome';
import { SKY_PALETTE_WIDTH, SKY_TILE, skyTextures } from './spaceGenerator';
import { clearOfSnocubes } from '../../model/lowerspace';

const between = (range: readonly [number, number]) => range[0] + Math.random() * (range[1] - range[0]);

/** The patch of space behind a figure, metres: wide, tall, and how far behind it (away from the eye). */
const GLOW_W = 4.6;
const GLOW_H = 5.4;
const GLOW_BACK = 0.6;

const GLOW_VERTEX = /* glsl */ `
varying vec2 vLocal;
void main() {
  vLocal = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/**
 * A patch of space behind a figure, so the black reads against it: a soft nebula in one of the sky's
 * palettes (smoothly blended, not in the sky's big pixels) with a few fine stars, see-through, brightest
 * in the middle and melting away towards the edge.
 */
const GLOW_FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uExtra;
uniform sampler2D uPalette;
uniform float uTime;
uniform float uCell;
uniform float uSeed;
uniform vec2 uHalf;
varying vec2 vLocal;

const float TILE = ${SKY_TILE.toFixed(1)};
const float PAL = ${SKY_PALETTE_WIDTH.toFixed(1)};

// The noise smoothly between its texels (the texture itself is nearest-pixel).
vec4 smoothNoise(vec2 uv) {
  vec2 t = uv * TILE - 0.5;
  vec2 f = fract(t);
  f = f * f * (3.0 - 2.0 * f);
  vec2 b = (floor(t) + 0.5) / TILE;
  float d = 1.0 / TILE;
  vec4 a = mix(texture2D(uNoise, b), texture2D(uNoise, b + vec2(d, 0.0)), f.x);
  vec4 c = mix(texture2D(uNoise, b + vec2(0.0, d)), texture2D(uNoise, b + vec2(d, d)), f.x);
  return mix(a, c, f.y);
}
// The palette smoothly between its colours.
vec3 pal(float lum, float theme) {
  float x = clamp(lum, 0.0, 0.999) * (PAL - 1.0);
  float row = (theme + 0.5) / 4.0;
  vec3 a = texture2D(uPalette, vec2((floor(x) + 0.5) / PAL, row)).rgb;
  vec3 b = texture2D(uPalette, vec2((min(floor(x) + 1.0, PAL - 1.0) + 0.5) / PAL, row)).rgb;
  return mix(a, b, fract(x));
}

void main() {
  vec2 q = vLocal / uHalf;
  float r = length(q);
  // Soft all the way out: full in the middle, nothing at the rim.
  float fall = 1.0 - smoothstep(0.0, 1.0, r);
  if (fall < 0.004) discard;
  vec2 uv = vLocal / (uCell * 3.0 * TILE) + vec2(uSeed * 0.37, uSeed * 0.61) + vec2(uTime * 0.004, uTime * 0.001);
  float theme = floor(fract(uSeed * 0.731) * 4.0);
  vec4 n = smoothNoise(uv);
  float gas = n.r * 0.6 + smoothNoise(uv * 0.5 + 0.3).g * 0.4;
  vec3 col = pal(0.35 + gas * 0.5 + fall * 0.25, theme);
  // A few fine stars, twinkling.
  float star = texture2D(uExtra, uv * 2.3 + 0.11).g;
  col = mix(col, vec3(1.0), star * (0.6 + 0.4 * sin(uTime * 2.0 + uSeed)));
  gl_FragColor = vec4(col, fall * 0.55);
  #include <colorspace_fragment>
}`;

interface Shade {
  figure: SpriteCharacterRenderer;
  glow: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  /** Which way it is turned (0: not yet). */
  facing: 1 | -1 | 0;
}

/**
 * Figures far off in Lowerspace (D52-D56): real players' Матии from the server, filled black to the
 * very edge of their drawings, standing still and always turned to the one who looks. One comes up
 * now and then, sometimes two together, somewhere out of the camera's sight; walk up to one and the
 * camera blinks and it is gone. They are only on this screen.
 */
export class Shades {
  readonly group = new THREE.Group();
  private readonly out: Shade[] = [];
  /** Seconds of the stay, and when the next one comes up. */
  private clock = 0;
  private next = between(SHADES.first);
  private pool = 0;
  /** Seconds of the camera's blink left. */
  private blinkLeft = 0;
  private readonly frustum = new THREE.Frustum();
  private readonly viewProj = new THREE.Matrix4();
  private readonly right = new THREE.Vector3();
  private readonly tmp = new THREE.Vector3();
  private readonly glowGeometry = new THREE.PlaneGeometry(GLOW_W, GLOW_H);
  private time = 0;

  constructor(
    private readonly textures: TextureCache,
    private readonly characters: readonly CharacterData[],
  ) {
    this.pool = Math.floor(Math.random() * Math.max(1, characters.length));
  }

  /** The figures standing out there now. */
  get figures(): SpriteCharacterRenderer[] {
    return this.out.map((s) => s.figure);
  }

  /** The camera is shut this frame (a figure has just gone). */
  get blinking(): boolean {
    return this.blinkLeft > 0;
  }

  update(dt: number, camera: THREE.PerspectiveCamera, cameraYaw: number, x: number, z: number): void {
    this.clock += dt;
    this.time += dt;
    this.blinkLeft = Math.max(0, this.blinkLeft - dt);
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProj);

    for (let i = this.out.length - 1; i >= 0; i--) {
      const s = this.out[i]!;
      const d = Math.hypot(s.figure.root.position.x - x, s.figure.root.position.z - z);
      if (d < SHADES.vanish) this.blinkLeft = SHADES.blink;
      if (d < SHADES.vanish || d > SHADES.forget) this.remove(i);
    }
    if (this.out.length === 0 && this.clock >= this.next && this.characters.length > 0) {
      this.next = this.clock + between(SHADES.every);
      const first = this.place(x, z);
      if (first && Math.random() < SHADES.pair) {
        const a = Math.random() * Math.PI * 2;
        const gap = between(SHADES.pairGap);
        const px = first.x + Math.cos(a) * gap;
        const pz = first.z + Math.sin(a) * gap;
        // Not so close that it would be gone at once.
        if (Math.hypot(px - x, pz - z) > SHADES.vanish + 15) this.add(px, pz);
      }
    }

    // Still as a picture: the pose never moves; only turned to the camera, and to the one who looks.
    camera.getWorldDirection(this.tmp);
    this.right.set(-this.tmp.z, 0, this.tmp.x).normalize();
    for (const s of this.out) {
      const p = s.figure.root.position;
      const facing: 1 | -1 = (x - p.x) * this.right.x + (z - p.z) * this.right.z >= 0 ? 1 : -1;
      // A turn is played out at once in small steps (one big step leaves it half turned, edge on);
      // otherwise no time passes for it.
      const input = { speed: 0, walkSpeed: 1, motion: 'idle' as const, grounded: true, facing, cameraYaw, lift: 0 };
      if (facing !== s.facing) for (let k = 0; k < 40; k++) s.figure.update(0.05, input);
      else s.figure.update(0, input);
      s.facing = facing;
      // The patch of space hangs behind it, square to the eye, its pixels as big as the sky's out there.
      const away = this.tmp.set(p.x - camera.position.x, 0, p.z - camera.position.z);
      const dist = Math.max(1, away.length());
      away.multiplyScalar(GLOW_BACK / dist);
      s.glow.position.set(p.x + away.x, s.figure.height * 0.55, p.z + away.z);
      s.glow.rotation.set(0, Math.atan2(camera.position.x - s.glow.position.x, camera.position.z - s.glow.position.z), 0);
      const u = s.glow.material.uniforms;
      u.uTime!.value = this.time;
      u.uCell!.value = TEXEL * Math.hypot(dist, camera.position.y - s.glow.position.y);
    }
  }

  /** A spot at the distance, out of the camera's sight (a few tries), with a figure on it. */
  private place(x: number, z: number): THREE.Vector3 | null {
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const d = between(SHADES.distance);
      const px = x + Math.cos(a) * d;
      const pz = z + Math.sin(a) * d;
      if (this.frustum.containsPoint(this.tmp.set(px, 0, pz)) || this.frustum.containsPoint(this.tmp.set(px, 2, pz))) continue;
      this.add(px, pz);
      return this.tmp.set(px, 0, pz).clone();
    }
    return null;
  }

  private add(x: number, z: number): void {
    const character = this.characters[this.pool++ % this.characters.length]!;
    const figure = new SpriteCharacterRenderer(this.textures, character);
    figure.setIdleGags(false);
    // Never inside a snocube: out by its nearest side.
    const spot = clearOfSnocubes(x, z, 1);
    figure.root.position.set(spot.x, 0, spot.z);
    // Black to the very edge of each drawing, nothing inside it shows; no shadow under it.
    figure.root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.MeshBasicMaterial | undefined;
      if (m?.color) m.color.setRGB(0, 0, 0);
    });
    const sky = skyTextures();
    const glow = new THREE.Mesh(
      this.glowGeometry,
      new THREE.ShaderMaterial({
        vertexShader: GLOW_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        uniforms: {
          uNoise: { value: sky.noise },
          uExtra: { value: sky.extra },
          uPalette: { value: sky.palette },
          uTime: { value: 0 },
          uCell: { value: 0.3 },
          uSeed: { value: Math.random() * 100 },
          uHalf: { value: new THREE.Vector2(GLOW_W / 2, GLOW_H / 2) },
        },
        transparent: true,
        depthWrite: false,
      }),
    );
    // Before the figure, so the black always lies over it.
    glow.renderOrder = -50;
    this.group.add(glow, figure.root);
    this.out.push({ figure, glow, facing: 0 });
  }

  private remove(i: number): void {
    const [s] = this.out.splice(i, 1);
    if (!s) return;
    this.group.remove(s.figure.root, s.glow);
    s.figure.dispose();
    s.glow.material.dispose();
  }

  dispose(): void {
    while (this.out.length) this.remove(this.out.length - 1);
    this.glowGeometry.dispose();
  }
}
