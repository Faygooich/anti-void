import * as THREE from 'three';
import type { AmbienceParticles, ParticleKind, RoomDimensions } from '../../types/subspace';
import { graphicsPref, PARTICLE_SHARE } from '../graphics';
import { AMBIENCE_FRAGMENT_PARS, ambienceUniforms } from './lightingChunk';
import { SOFT_PARTICLE_PARS, softDepth } from './softParticles';
import { shapeOf } from '../../model/roomShape';
import { ROOM_MASK_GLSL, roomMask } from '../room/roomMask';

/** Most particles at full density: a lot less on phones. */
export const PARTICLE_CAP = { desktop: 1500, touch: 500 } as const;
/** Particles per cubic metre of room at full density (before the cap). */
const PER_M3 = 3;

type Shape = 0 | 1 | 2 | 3 | 4; // disc, streak, glow, ring, speck

interface KindLook {
  color: string;
  /** Metres per second, x = wind-free drift, y = up (negative = falls). */
  fall: number;
  /** Sideways wobble, metres. */
  sway: number;
  /** Point size, metres. */
  size: number;
  shape: Shape;
  /** Glows by itself: ignores the room's darkness and adds light. */
  emissive: boolean;
  /** Random drift in every direction, metres per second. */
  wander: number;
  /** Share of the room's particle budget at full density: rain and fireflies read best sparse. */
  amount: number;
  /** How fast an uploaded picture tumbles, radians per second (0 = keeps its turn). */
  spin: number;
  /** Lives per second: a particle fades in, lives and pops (0 = forever). */
  life: number;
  /** Stays below this height, metres (fireflies keep low); null = the whole room. */
  ceiling: number | null;
}

const KINDS: Record<Exclude<ParticleKind, 'none'>, KindLook> = {
  // Dust shows where there is light — in a lamp's pool, not as dirt in the dark.
  dust: { color: '#efe4cf', fall: -0.03, sway: 0.25, size: 0.04, shape: 4, emissive: false, wander: 0.02, amount: 0.6, spin: 0.5, life: 0, ceiling: null },
  snow: { color: '#ffffff', fall: -0.9, sway: 0.35, size: 0.07, shape: 0, emissive: false, wander: 0.01, amount: 1, spin: 1.2, life: 0, ceiling: null },
  rain: { color: '#9fb4d6', fall: -8, sway: 0, size: 0.24, shape: 1, emissive: false, wander: 0, amount: 0.45, spin: 0, life: 0, ceiling: null },
  fireflies: { color: '#d9ff5c', fall: 0, sway: 0.25, size: 0.24, shape: 2, emissive: true, wander: 0.12, amount: 0.12, spin: 0, life: 0, ceiling: 2.2 },
  ash: { color: '#5f5953', fall: -0.25, sway: 0.4, size: 0.05, shape: 0, emissive: false, wander: 0.02, amount: 0.5, spin: 1.5, life: 0, ceiling: null },
  bubbles: { color: '#bfe6ff', fall: 0.45, sway: 0.22, size: 0.17, shape: 3, emissive: false, wander: 0.02, amount: 0.3, spin: 0.3, life: 0.1, ceiling: null },
};

/** An own colour tints; without one, a picture keeps its colours and a shape takes the kind's. */
export function particleColor(p: AmbienceParticles): string {
  return p.color ?? (p.kind === 'none' || p.texture ? '#ffffff' : KINDS[p.kind].color);
}

const VERTEX = /* glsl */ `
${ROOM_MASK_GLSL}
uniform float uTime;
uniform vec3 uBoxMin;
uniform vec3 uBoxSize;
uniform vec3 uDrift;
uniform float uSway;
uniform float uWander;
uniform float uSize;
uniform float uScale;
uniform float uLifeRate;
attribute vec4 seed;
varying vec3 vAvWorld;
varying float vSeed;
varying float vLife;
void main() {
  vec3 p = position * uBoxSize;
  // Each particle wanders on its own slow loop around its straight path.
  vec3 wobble = vec3(sin(uTime * (0.6 + seed.x) + seed.y * 6.28), sin(uTime * (0.5 + seed.z) + seed.x * 6.28) * 0.5, cos(uTime * (0.55 + seed.y) + seed.z * 6.28));
  vec3 roam = vec3(sin(uTime * (0.13 + 0.1 * seed.z) + seed.x * 6.28), sin(uTime * (0.11 + 0.1 * seed.x) + seed.w * 6.28) * 0.35, cos(uTime * (0.12 + 0.1 * seed.y) + seed.z * 6.28));
  p += uDrift * uTime * (0.8 + 0.4 * seed.w) + wobble * vec3(uSway, uSway * 0.4, uSway) + roam * uWander * 6.0;
  // Out of the box on one side, back in on the other.
  p = uBoxMin + mod(p, uBoxSize);
  vAvWorld = p;
  vSeed = seed.w;
  // A particle with a life (a bubble) grows a touch just before it pops.
  vLife = uLifeRate > 0.0 ? fract(uTime * uLifeRate * (0.7 + 0.6 * seed.y) + seed.z) : 0.5;
  float grow = 1.0 + 0.18 * smoothstep(0.9, 1.0, vLife);
  // Over the cut-out corners of a room drawn from cells there is no room: nothing floats there.
  if (!avOnFloor(p.xz)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.55 + 0.9 * seed.x) * grow * uScale / max(0.1, -mv.z);
}`;

const FRAGMENT = /* glsl */ `
${AMBIENCE_FRAGMENT_PARS}
${SOFT_PARTICLE_PARS}
uniform vec3 uColor;
uniform float uOpacity;
uniform int uShape;
uniform float uEmissive;
uniform float uTime;
uniform float uSpin;
uniform float uLifeRate;
uniform sampler2D uMap;
uniform float uHasMap;
varying float vSeed;
varying float vLife;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

void main() {
  vec2 q = gl_PointCoord * 2.0 - 1.0;
  q.y = -q.y;
  float r = length(q);
  vec3 light = avLight(vAvWorld);
  float a = 0.0;
  vec3 c = uColor;

  if (uHasMap > 0.5) {
    // An uploaded picture, each particle turned its own way (and slowly turning, for the kinds that tumble).
    float ang = vSeed * 6.2832 + uTime * uSpin * (vSeed - 0.5) * 2.0;
    vec2 t = mat2(cos(ang), -sin(ang), sin(ang), cos(ang)) * q;
    if (abs(t.x) > 1.0 || abs(t.y) > 1.0) discard;
    vec4 tex = texture2D(uMap, t * 0.5 + 0.5);
    c *= tex.rgb;
    a = tex.a;
    if (uEmissive < 0.5) c *= light;
  } else if (uShape == 1) {
    // A rain streak: a thin vertical line.
    a = 0.6 * (1.0 - smoothstep(0.03, 0.08, abs(q.x))) * (1.0 - smoothstep(0.6, 1.0, abs(q.y)));
    c *= light;
  } else if (uShape == 2) {
    // A firefly: long dark spells, then a glow that swells and fades, each on its own rhythm.
    float phase = fract(uTime * (0.11 + 0.09 * vSeed) + vSeed * 7.3);
    float g = smoothstep(0.0, 0.12, phase) * (1.0 - smoothstep(0.3, 0.55, phase));
    g = max(g, 0.06);
    float halo = exp(-r * r * 7.0) * g;
    float core = 1.0 - smoothstep(0.07, 0.15, r);
    vec3 glow = mix(c, vec3(1.0, 1.0, 0.86), core * 0.7);
    float aGlow = clamp(max(halo * 0.9, core * g * 1.2), 0.0, 1.0);
    // By day the glow is lost in the light: the little body itself shows instead.
    float day = smoothstep(0.35, 0.85, luma(avAmbient));
    float aBody = core * day * 0.85 * (1.0 - g);
    vec3 body = vec3(0.22, 0.18, 0.1) * light;
    a = aGlow + aBody * (1.0 - aGlow);
    c = (glow * aGlow + body * aBody * (1.0 - aGlow)) / max(a, 1e-3);
  } else if (uShape == 3) {
    // A soap bubble: all but clear, a thin rim that shimmers through the rainbow, a glint of light.
    if (r > 1.0) discard;
    float rim = smoothstep(0.72, 0.92, r) * (1.0 - smoothstep(0.93, 1.0, r));
    float hue = atan(q.y, q.x) / 6.2832 + uTime * 0.07 + vSeed + r * 0.8;
    vec3 rainbow = 0.55 + 0.45 * cos(6.2832 * (hue + vec3(0.0, 0.33, 0.67)));
    vec3 film = mix(c, rainbow, 0.55) * max(light, vec3(0.35));
    float glint = 1.0 - smoothstep(0.08, 0.2, length(q - vec2(-0.38, 0.4)));
    float glint2 = (1.0 - smoothstep(0.03, 0.1, length(q - vec2(0.42, -0.3)))) * 0.6;
    float body = 0.07 * smoothstep(0.2, 0.9, r);
    float aFilm = max(rim * 0.6, body);
    float aGlint = max(glint, glint2) * 0.9;
    a = aFilm + aGlint * (1.0 - aFilm);
    c = (film * aFilm + vec3(1.0) * max(light, vec3(0.7)) * aGlint * (1.0 - aFilm)) / max(a, 1e-3);
  } else if (uShape == 4) {
    // Dust shows where there is light — in a lamp's pool, not as dirt in the dark.
    a = (1.0 - smoothstep(0.2, 1.0, r)) * 0.7 * smoothstep(0.15, 0.8, luma(light));
    c *= light;
  } else {
    a = 1.0 - smoothstep(0.3, 1.0, r);
    // A faint grey edge keeps white flakes readable on white walls.
    c *= mix(1.0, 0.9, smoothstep(0.3, 0.9, r)) * light;
  }

  // A life: fade in, then pop.
  if (uLifeRate > 0.0) a *= smoothstep(0.0, 0.08, vLife) * (1.0 - smoothstep(0.96, 1.0, vLife));
  // «Мягкие частицы»: melts into what is right behind it.
  a *= avSoftFade();
  if (a < 0.01) discard;
  c = mix(c, avFogColor, avFog(vAvWorld) * (1.0 - 0.6 * uEmissive));
  gl_FragColor = vec4(c, a * uOpacity);
  #include <colorspace_fragment>
}`;

/** One kind of particle drifting through the room, moved entirely on the GPU. */
export class ParticleField {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly kind: Exclude<ParticleKind, 'none'>;
  /** Current and wanted fade, 0..1. */
  opacity = 0;
  target = 1;
  private fadeSpeed = 1;
  private density = 0;
  /** The uploaded picture this field wants (the view loads it and hands it over). */
  textureId: string | null = null;
  private readonly capacity: number;

  constructor(settings: AmbienceParticles & { kind: Exclude<ParticleKind, 'none'> }, capacity: number) {
    this.kind = settings.kind;
    this.capacity = capacity;
    const positions = new Float32Array(capacity * 3);
    const seeds = new Float32Array(capacity * 4);
    for (let i = 0; i < capacity; i++) {
      positions.set([Math.random(), Math.random(), Math.random()], i * 3);
      seeds.set([Math.random(), Math.random(), Math.random(), Math.random()], i * 4);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('seed', new THREE.BufferAttribute(seeds, 4));
    const look = KINDS[this.kind];
    const material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        ...ambienceUniforms,
        ...softDepth,
        ...roomMask,
        uTime: { value: 0 },
        uBoxMin: { value: new THREE.Vector3() },
        uBoxSize: { value: new THREE.Vector3(1, 1, 1) },
        uDrift: { value: new THREE.Vector3() },
        uSway: { value: look.sway },
        uWander: { value: look.wander },
        uSize: { value: look.size },
        uScale: { value: 1 },
        uColor: { value: new THREE.Color() },
        uOpacity: { value: 0 },
        uShape: { value: look.shape },
        uEmissive: { value: look.emissive ? 1 : 0 },
        uSpin: { value: look.spin },
        uLifeRate: { value: look.life },
        uMap: { value: null },
        uHasMap: { value: 0 },
      },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, material);
    // The box moves in the shader; three.js cannot know where the points end up.
    this.points.frustumCulled = false;
    this.points.renderOrder = 15;
    this.apply(settings);
  }

  /** Density, colour, speed and wind (the kind itself never changes: a new kind is a new field). */
  apply(p: AmbienceParticles): void {
    const look = KINDS[this.kind];
    const u = this.points.material.uniforms;
    (u.uColor!.value as THREE.Color).set(particleColor(p));
    const wind = p.wind * 1.6;
    (u.uDrift!.value as THREE.Vector3).set(wind, look.fall * p.speed, wind * 0.3);
    u.uSway!.value = look.sway * Math.min(1.5, p.speed);
    u.uSize!.value = look.size * p.size;
    u.uLifeRate!.value = look.life * p.speed;
    this.density = p.density;
    this.textureId = p.texture;
  }

  /** The uploaded picture to draw instead of the kind's shape; null = the shape. Not owned here. */
  setMap(map: THREE.Texture | null): void {
    const u = this.points.material.uniforms;
    u.uMap!.value = map;
    u.uHasMap!.value = map ? 1 : 0;
  }

  /** Seconds a fade in or out takes. */
  fadeOver(seconds: number): void {
    this.fadeSpeed = 1 / Math.max(0.4, seconds);
  }

  /** The room (the particles live inside it); `pixelScale` turns metres into pixels at 1 m. */
  update(dt: number, time: number, room: RoomDimensions, pixelScale: number): void {
    const step = this.fadeSpeed * dt;
    this.opacity = this.target > this.opacity ? Math.min(this.target, this.opacity + step) : Math.max(this.target, this.opacity - step);
    const u = this.points.material.uniforms;
    u.uTime!.value = time;
    // Rain and snow need room above to fall from: the box is the whole room, or its lower part for those that keep low.
    const ceiling = KINDS[this.kind].ceiling;
    const floor = ceiling === null ? 0 : 0.15;
    const top = ceiling === null ? room.height : Math.min(room.height, ceiling);
    const box = shapeOf(room).box;
    (u.uBoxMin!.value as THREE.Vector3).set(box.minX, floor, box.minZ);
    (u.uBoxSize!.value as THREE.Vector3).set(box.maxX - box.minX, top - floor, box.maxZ - box.minZ);
    u.uScale!.value = pixelScale;
    u.uOpacity!.value = this.opacity;
    // The whole box: those over cut-out corners are drawn too, only hidden, so the room keeps its thickness of them.
    const volume = (box.maxX - box.minX) * (top - floor) * (box.maxZ - box.minZ);
    // «Частицы» in «Настройки графики» draws only a share of them.
    const n = Math.round(this.density * KINDS[this.kind].amount * Math.min(this.capacity, volume * PER_M3) * PARTICLE_SHARE[graphicsPref('particles')]);
    this.points.geometry.setDrawRange(0, n);
    this.points.visible = this.opacity > 0.001 && n > 0;
  }

  /** Resizes the points for a picture of another height (a screenshot); the next update puts it back. */
  setPixelScale(pixelScale: number): void {
    this.points.material.uniforms.uScale!.value = pixelScale;
  }

  dispose(): void {
    this.points.geometry.dispose();
    this.points.material.dispose();
    this.points.removeFromParent();
  }
}
