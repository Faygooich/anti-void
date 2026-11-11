import * as THREE from 'three';
import { ambienceUniforms, MAX_LAMPS } from './ambience/lightingChunk';
import { REAL_SHADOW_GLSL, realShadowUniforms } from './ambience/realShadows';

/**
 * «Настройки графики» → «Красота», step 6 (PC only): what is laid over the drawn frame from its colour
 * and depth, each part at half the frame's size:
 * - «Затенение в щелях» (SSAO): darker where things stand close to walls, the floor and each other;
 * - «Свечение ламп»: a glow spilling round lit lamps and the brightest spots by them (never round a
 *   white wall far from any lamp), blurred down and up a chain of smaller pictures;
 * - «Лучи от ламп»: in a foggy room the lamps' light shows in the air along each view ray, cut by the
 *   shadows of «Реалистичный свет» when they are on;
 * - and for the screenshot window only, the background and the foreground softly out of focus round
 *   the Матия («Размытие»).
 */

export interface BeautyOptions {
  ssao: boolean;
  bloom: boolean;
  rays: boolean;
  /** Screenshot only: how far out of focus (0 none, 1 most) and the distance in focus (m from the eye). */
  dof?: { amount: number; focus: number };
}

/** How the parts are tuned (strengths are added to the frame in linear light). */
const LOOK = {
  aoRadius: 0.6,
  aoStrength: 1,
  bloomStrength: 0.9,
  /** Brighter than this (luminance, linear) glows near a lamp. */
  bloomFrom: 0.3,
  raysStrength: 1,
  /** How much of the light one metre of the thickest air sends to the eye. */
  raysScatter: 0.06,
  /** The most light the air adds in one channel. */
  raysMax: 0.3,
  raysSteps: 24,
  raysReach: 24,
  /** Most out-of-focus blur, as a share of the picture's height. */
  dofMax: 0.012,
} as const;

const AO_SAMPLES = 12;

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/** Depth back to the eye's space and the world's. */
const DEPTH_GLSL = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 projInv;
uniform mat4 camWorld;
vec3 viewAt(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 v = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return v.xyz / v.w;
}
vec3 worldOf(vec3 view) {
  return (camWorld * vec4(view, 1.0)).xyz;
}
float ign(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
`;

const AO_FRAGMENT = /* glsl */ `
${DEPTH_GLSL}
uniform mat4 proj;
uniform vec2 texel;
uniform vec3 kernel[${AO_SAMPLES}];
uniform float radius;
varying vec2 vUv;
void main() {
  float d = texture2D(tDepth, vUv).x;
  if (d >= 1.0) { gl_FragColor = vec4(1.0); return; }
  vec3 p = viewAt(vUv);
  // The surface's normal from the nearer neighbour on each side (edges of things stay clean).
  vec3 l = viewAt(vUv - vec2(texel.x, 0.0));
  vec3 r = viewAt(vUv + vec2(texel.x, 0.0));
  vec3 b = viewAt(vUv - vec2(0.0, texel.y));
  vec3 t = viewAt(vUv + vec2(0.0, texel.y));
  vec3 dx = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l;
  vec3 dy = abs(t.z - p.z) < abs(p.z - b.z) ? t - p : p - b;
  vec3 n = normalize(cross(dx, dy));
  // The kernel turned one of 16 ways, by the pixel's place in a 4×4 tile: AO_BLUR's 4×4 window holds
  // each turn once, so their average is smooth (a turn by noise left a grain no blur could take off).
  vec2 cell = mod(floor(gl_FragCoord.xy), 4.0);
  float a = (cell.x * 4.0 + cell.y + 0.5) * (6.2831853 / 16.0);
  vec3 rnd = vec3(cos(a), sin(a), 0.0);
  vec3 tg = normalize(rnd - n * dot(rnd, n));
  mat3 tbn = mat3(tg, cross(n, tg), n);
  float occ = 0.0;
  for (int i = 0; i < ${AO_SAMPLES}; i++) {
    vec3 s = p + tbn * kernel[i] * radius;
    vec4 c = proj * vec4(s, 1.0);
    vec2 suv = c.xy / c.w * 0.5 + 0.5;
    if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) continue;
    float sd = texture2D(tDepth, suv).x;
    if (sd >= 1.0) continue;
    float sz = viewAt(suv).z;
    // Only what is close: a flat picture a metre in front of a wall leaves no dark outline on it
    // (the depth picture knows nothing of how thick things are behind their faces).
    float range = 1.0 - smoothstep(radius * 0.5, radius, abs(p.z - sz));
    occ += (sz >= s.z + 0.02 ? 1.0 : 0.0) * range;
  }
  gl_FragColor = vec4(vec3(1.0 - occ / float(${AO_SAMPLES})), 1.0);
}`;

/** Lengths in the eye's space (m) closer than this count as one surface for the blur and the upscale. */
const SAME_SURFACE_GLSL = /* glsl */ `
float sameSurface(float z, float z0) {
  return max(0.0, 1.0 - abs(z - z0) / (0.04 * abs(z0) + 0.03));
}
`;

/** The half-size shade averaged over a 4×4 window of the same surface (see AO_FRAGMENT's tile). */
const AO_BLUR = /* glsl */ `
${DEPTH_GLSL}
${SAME_SURFACE_GLSL}
uniform sampler2D tAo;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  if (texture2D(tDepth, vUv).x >= 1.0) { gl_FragColor = vec4(1.0); return; }
  float z0 = viewAt(vUv).z;
  float s = 0.0;
  float w = 0.0;
  for (int y = -2; y < 2; y++) {
    for (int x = -2; x < 2; x++) {
      vec2 uv = vUv + vec2(float(x), float(y)) * texel;
      float k = texture2D(tDepth, uv).x >= 1.0 ? 0.0 : sameSurface(viewAt(uv).z, z0);
      s += texture2D(tAo, uv).r * k;
      w += k;
    }
  }
  gl_FragColor = vec4(vec3(w > 0.0 ? s / w : 1.0), 1.0);
}`;

const LAMPS_GLSL = /* glsl */ `
#define AV_MAX_LAMPS ${MAX_LAMPS}
uniform int avLampCount;
uniform vec3 avLampPos[AV_MAX_LAMPS];
uniform vec3 avLampColor[AV_MAX_LAMPS];
uniform float avLampRadius[AV_MAX_LAMPS];
`;

/** The frame's colour, whatever its storage: `SCENE_ENCODED` = written already sRGB-encoded (the «Сглаживание» target). */
const SCENE_GLSL = /* glsl */ `
uniform sampler2D tScene;
vec3 sceneLinear(vec2 uv) {
  vec3 c = texture2D(tScene, uv).rgb;
  #ifdef SCENE_ENCODED
  c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
  #endif
  return c;
}
`;

const BLOOM_SOURCE = /* glsl */ `
${DEPTH_GLSL}
${LAMPS_GLSL}
${SCENE_GLSL}
uniform float from;
varying vec2 vUv;
void main() {
  float d = texture2D(tDepth, vUv).x;
  vec3 c = sceneLinear(vUv);
  if (d >= 1.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec3 w = worldOf(viewAt(vUv));
  // Only by a lamp: its own picture (at its middle) and the brightest spots its light falls on.
  float near = 0.0;
  for (int i = 0; i < AV_MAX_LAMPS; i++) {
    if (i >= avLampCount) break;
    float strength = min(1.0, dot(avLampColor[i], vec3(0.3333)));
    float reach = 0.6 + avLampRadius[i] * 0.25;
    float k = clamp(1.0 - distance(w, avLampPos[i]) / reach, 0.0, 1.0);
    near = max(near, k * strength);
  }
  float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
  gl_FragColor = vec4(c * smoothstep(from, from + 0.4, lum) * near, 1.0);
}`;

/** Dual Kawase: a picture half the size from five taps, and back up from eight. */
const DOWN = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += texture2D(tSrc, vUv - texel).rgb;
  s += texture2D(tSrc, vUv + texel).rgb;
  s += texture2D(tSrc, vUv + vec2(texel.x, -texel.y)).rgb;
  s += texture2D(tSrc, vUv - vec2(texel.x, -texel.y)).rgb;
  gl_FragColor = vec4(s / 8.0, 1.0);
}`;

const UP = /* glsl */ `
uniform sampler2D tSrc;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 s = texture2D(tSrc, vUv + vec2(-texel.x * 2.0, 0.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(-texel.x, texel.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(0.0, texel.y * 2.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(texel.x, texel.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(texel.x * 2.0, 0.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(texel.x, -texel.y)).rgb * 2.0;
  s += texture2D(tSrc, vUv + vec2(0.0, -texel.y * 2.0)).rgb;
  s += texture2D(tSrc, vUv + vec2(-texel.x, -texel.y)).rgb * 2.0;
  gl_FragColor = vec4(s / 12.0, 1.0);
}`;

/** The room's own fog (as lightingChunk's avFog): how much of the world at p the fog has hidden. */
const FOG_GLSL = /* glsl */ `
uniform int avFogMode;
uniform float avFogDensity;
uniform vec3 avFogCenter;
uniform float avFogNear;
float fogHides(vec3 p) {
  if (avFogMode == 0) return 0.0;
  float d = max(0.0, distance(p, avFogCenter) - avFogNear);
  if (avFogMode == 1) {
    float span = mix(40.0, 1.5, avFogDensity);
    return smoothstep(0.0, span, d) * min(1.0, avFogDensity * 4.0);
  }
  float k = avFogDensity * avFogDensity * 0.6 * d;
  return 1.0 - exp(-k * k);
}
`;

const RAYS_FRAGMENT = /* glsl */ `
${DEPTH_GLSL}
${LAMPS_GLSL}
${FOG_GLSL}
uniform vec3 camPos;
uniform float reach;
#ifdef REAL_SHADOWS
${REAL_SHADOW_GLSL}
// One tap of a lamp's depth cube: the air needs no soft edge.
float rayShadow(samplerCubeShadow map, vec4 info, vec3 lampPos, vec3 p) {
  if (info.x < 0.5) return 1.0;
  vec3 dd = p - lampPos;
  vec3 a = abs(dd);
  float z = max(max(a.x, a.y), a.z);
  if (z >= info.z || z <= info.y) return 1.0;
  float dp = (info.z * (z - info.y)) / (z * (info.z - info.y));
  return texture(map, vec4(normalize(dd), dp));
}
#endif
varying vec2 vUv;
void main() {
  if (avFogMode == 0 || avFogDensity <= 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); return; }
  float d = texture2D(tDepth, vUv).x;
  vec3 view = viewAt(vUv);
  vec3 end = worldOf(view);
  vec3 dir = normalize(end - camPos);
  float len = d >= 1.0 ? reach : min(reach, distance(end, camPos));
  float stepLen = len / float(${LOOK.raysSteps});
  float t = stepLen * ign(gl_FragCoord.xy);
  vec3 sum = vec3(0.0);
  for (int s = 0; s < ${LOOK.raysSteps}; s++) {
    vec3 p = camPos + dir * t;
    for (int i = 0; i < AV_MAX_LAMPS; i++) {
      if (i >= avLampCount) break;
      float k = clamp(1.0 - distance(p, avLampPos[i]) / avLampRadius[i], 0.0, 1.0);
      if (k <= 0.0) continue;
      float v = 1.0;
      #ifdef REAL_SHADOWS
      if (i == 0) v = rayShadow(avShadowMap0, avShadowInfo[0], avLampPos[0], p);
      else if (i == 1) v = rayShadow(avShadowMap1, avShadowInfo[1], avLampPos[1], p);
      else if (i == 2) v = rayShadow(avShadowMap2, avShadowInfo[2], avLampPos[2], p);
      else if (i == 3) v = rayShadow(avShadowMap3, avShadowInfo[3], avLampPos[3], p);
      #endif
      // Denser near the lamp than its light on the walls: the beam is seen where it is strong. The fifth power keeps the far edge of a big lamp's ball out of the fog. A path
      // through the lit ball adds about R/3 of this, so dividing by R keeps a wide lamp from washing the
      // whole fog; the beam keeps the lamp's colour, and where the room's fog has already hidden the world
      // the light is hidden too.
      float k2 = k * k;
      sum += avLampColor[i] * (k2 * k2 * k * v * (8.0 / max(avLampRadius[i], 2.0)) * (1.0 - fogHides(p)));
    }
    t += stepLen;
  }
  // Thicker fog, brighter air (as the room's fog itself thickens).
  float air = avFogMode == 1 ? min(1.0, avFogDensity * 4.0) : min(1.0, avFogDensity * 1.5);
  // Soft ceiling: many lamps or thick fog never turn the air into a flat coloured wash.
  vec3 glow = sum * stepLen * air * ${LOOK.raysScatter.toFixed(3)};
  // The ceiling is on the brightest channel, so the lamp's hue stays as it is.
  float peak = max(max(glow.r, glow.g), glow.b);
  glow *= ${LOOK.raysMax.toFixed(2)} / (peak + ${LOOK.raysMax.toFixed(2)});
  gl_FragColor = vec4(glow, 1.0);
}`;

const COMPOSITE = /* glsl */ `
${SCENE_GLSL}
${DEPTH_GLSL}
${FOG_GLSL}
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform sampler2D tRays;
uniform vec2 aoTexel;
uniform float aoStrength;
uniform float bloomStrength;
uniform float raysStrength;
uniform float keepAlpha;
${SAME_SURFACE_GLSL}
varying vec2 vUv;
// One of the four half-size texels round this pixel, weighed by how near it is and whether it lies on the same surface.
void aoTap(vec2 cell, vec2 f, float z0, inout float s, inout float w, inout float best, inout float nearest) {
  vec2 uv = (cell + 0.5) * aoTexel;
  float z = viewAt(uv).z;
  float a = texture2D(tAo, uv).r;
  float dz = abs(z - z0);
  float k = f.x * f.y * sameSurface(z, z0);
  s += a * k;
  w += k;
  if (dz < best) { best = dz; nearest = a; }
}
// The half-size shade at full size: blended only between texels of this pixel's own surface, so the
// unshaded edge of a thing never leaks a light rim onto the wall behind it; none of them on it (a
// thin thing a texel wide), the one nearest in depth.
float aoAt(vec2 uv) {
  if (texture2D(tDepth, uv).x >= 1.0) return 1.0;
  float z0 = viewAt(uv).z;
  vec2 pos = uv / aoTexel - 0.5;
  vec2 base = floor(pos);
  vec2 f = pos - base;
  float s = 0.0;
  float w = 0.0;
  float best = 1e9;
  float nearest = 1.0;
  aoTap(base, vec2(1.0 - f.x, 1.0 - f.y), z0, s, w, best, nearest);
  aoTap(base + vec2(1.0, 0.0), vec2(f.x, 1.0 - f.y), z0, s, w, best, nearest);
  aoTap(base + vec2(0.0, 1.0), vec2(1.0 - f.x, f.y), z0, s, w, best, nearest);
  aoTap(base + vec2(1.0, 1.0), vec2(f.x, f.y), z0, s, w, best, nearest);
  float ao = w > 0.001 ? s / w : nearest;
  return ao * ao;
}
void main() {
  float alpha = texture2D(tScene, vUv).a;
  vec3 c = sceneLinear(vUv);
  #ifdef USE_AO
  // Fog is drawn into the frame already: where it has hidden the world, the shade of the crevices goes with it.
  float seen = texture2D(tDepth, vUv).x >= 1.0 ? 1.0 : 1.0 - fogHides(worldOf(viewAt(vUv)));
  c *= mix(1.0, aoAt(vUv), aoStrength * seen);
  #endif
  #ifdef USE_BLOOM
  c += texture2D(tBloom, vUv).rgb * bloomStrength;
  #endif
  #ifdef USE_RAYS
  c += texture2D(tRays, vUv).rgb * raysStrength;
  #endif
  gl_FragColor = vec4(c, mix(1.0, alpha, keepAlpha));
  #include <colorspace_fragment>
  // Half a step of 8-bit noise: a soft shade on a plain white wall shows no bands.
  gl_FragColor.rgb += (ign(gl_FragCoord.xy) - 0.5) / 255.0;
}`;

/** Out of focus by depth: a disc of taps whose size grows with the distance from the focus. */
const DOF_FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform sampler2D tDepth;
uniform mat4 projInv;
uniform float focus;
uniform float amount;
uniform vec2 maxRadius;
varying vec2 vUv;
float distAt(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 v = projInv * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return d >= 1.0 ? 1000.0 : length(v.xyz / v.w);
}
float cocAt(vec2 uv) {
  float z = distAt(uv);
  // In focus a stretch round the Матия; the background goes soft faster than the foreground.
  float off = z > focus ? (z - focus) / (focus * 0.8 + 1.0) : (focus - z) / (focus * 0.4 + 0.5);
  return clamp(off - 0.15, 0.0, 1.0) * amount;
}
void main() {
  float coc = cocAt(vUv);
  vec4 sum = texture2D(tScene, vUv);
  float w = 1.0;
  if (coc > 0.01) {
    for (int i = 0; i < 32; i++) {
      float r = sqrt((float(i) + 0.5) / 32.0);
      float a = float(i) * 2.39996323;
      vec2 uv = vUv + vec2(cos(a), sin(a)) * r * coc * maxRadius;
      // A sharp thing in front is not smeared over by the blurred background behind it.
      float k = min(1.0, cocAt(uv) * 4.0 + 0.1);
      sum += texture2D(tScene, uv) * k;
      w += k;
    }
  }
  gl_FragColor = sum / w;
  #include <colorspace_fragment>
}`;

function aoKernel(): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < AO_SAMPLES; i++) {
    // Spread over the hemisphere (golden angle), more of them near the point.
    const a = i * 2.39996323;
    const z = 0.15 + 0.85 * ((i + 0.5) / AO_SAMPLES);
    const r = Math.sqrt(1 - z * z);
    const s = 0.2 + 0.8 * Math.pow((i + 1) / AO_SAMPLES, 2);
    out.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, z).multiplyScalar(s));
  }
  return out;
}

/** The parts' pictures and passes; one per Engine, made the first time an effect is on. */
export class BeautyPass {
  private readonly quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly targets = new Map<string, THREE.WebGLRenderTarget>();
  private readonly materials = new Map<string, THREE.ShaderMaterial>();
  private readonly colorType: THREE.TextureDataType;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
    this.colorType = renderer.extensions.has('EXT_color_buffer_float') ? THREE.HalfFloatType : THREE.UnsignedByteType;
  }

  private target(key: string, w: number, h: number, colorSpace: THREE.ColorSpace = THREE.NoColorSpace): THREE.WebGLRenderTarget {
    w = Math.max(1, Math.round(w));
    h = Math.max(1, Math.round(h));
    let t = this.targets.get(key);
    if (!t) {
      t = new THREE.WebGLRenderTarget(w, h, { type: colorSpace === THREE.SRGBColorSpace ? THREE.UnsignedByteType : this.colorType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
      t.texture.colorSpace = colorSpace;
      this.targets.set(key, t);
    } else if (t.width !== w || t.height !== h) t.setSize(w, h);
    return t;
  }

  private material(key: string, make: () => THREE.ShaderMaterial): THREE.ShaderMaterial {
    let m = this.materials.get(key);
    if (!m) {
      m = make();
      m.depthTest = false;
      m.depthWrite = false;
      this.materials.set(key, m);
    }
    return m;
  }

  private run(material: THREE.ShaderMaterial, into: THREE.WebGLRenderTarget | null): void {
    this.quad.material = material;
    this.renderer.setRenderTarget(into);
    this.renderer.render(this.scene, this.camera);
  }

  private shader(fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string> = {}): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms, defines });
  }

  /**
   * Lays the parts over the frame `scene` (with its depth picture) drawn by `camera`, into `out`
   * (null: the screen). `encoded`: the frame was written sRGB-encoded into plain storage.
   */
  render(scene: THREE.WebGLRenderTarget, camera: THREE.PerspectiveCamera, opts: BeautyOptions, out: THREE.WebGLRenderTarget | null, encoded: boolean, keepAlpha: boolean): void {
    const depth = scene.depthTexture;
    if (!depth) return;
    const w = scene.width;
    const h = scene.height;
    const hw = w / 2;
    const hh = h / 2;
    const depthUniforms = () => ({ tDepth: { value: depth }, projInv: { value: new THREE.Matrix4() }, camWorld: { value: new THREE.Matrix4() } });
    const setDepth = (m: THREE.ShaderMaterial) => {
      m.uniforms.tDepth!.value = depth;
      (m.uniforms.projInv!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
      (m.uniforms.camWorld!.value as THREE.Matrix4).copy(camera.matrixWorld);
    };
    const enc: Record<string, string> = encoded ? { SCENE_ENCODED: '' } : {};
    const encKey = encoded ? 'e' : 'l';

    let ao: THREE.WebGLRenderTarget | null = null;
    if (opts.ssao) {
      const m = this.material('ao', () => this.shader(AO_FRAGMENT, { ...depthUniforms(), proj: { value: new THREE.Matrix4() }, texel: { value: new THREE.Vector2() }, kernel: { value: aoKernel() }, radius: { value: LOOK.aoRadius } }));
      setDepth(m);
      (m.uniforms.proj!.value as THREE.Matrix4).copy(camera.projectionMatrix);
      const raw = this.target('ao', hw, hh);
      (m.uniforms.texel!.value as THREE.Vector2).set(1 / raw.width, 1 / raw.height);
      this.run(m, raw);
      const blur = this.material('aoBlur', () => this.shader(AO_BLUR, { ...depthUniforms(), tAo: { value: null }, texel: { value: new THREE.Vector2() } }));
      setDepth(blur);
      blur.uniforms.tAo!.value = raw.texture;
      (blur.uniforms.texel!.value as THREE.Vector2).set(1 / raw.width, 1 / raw.height);
      ao = this.target('aoBlur', hw, hh);
      this.run(blur, ao);
    }

    let bloom: THREE.WebGLRenderTarget | null = null;
    if (opts.bloom) {
      const src = this.material(`bloomSrc${encKey}`, () => this.shader(BLOOM_SOURCE, { ...depthUniforms(), tScene: { value: null }, from: { value: LOOK.bloomFrom }, avLampCount: ambienceUniforms.avLampCount, avLampPos: ambienceUniforms.avLampPos, avLampColor: ambienceUniforms.avLampColor, avLampRadius: ambienceUniforms.avLampRadius }, enc));
      setDepth(src);
      src.uniforms.tScene!.value = scene.texture;
      const levels = [this.target('b0', hw, hh), this.target('b1', hw / 2, hh / 2), this.target('b2', hw / 4, hh / 4), this.target('b3', hw / 8, hh / 8), this.target('b4', hw / 16, hh / 16)];
      this.run(src, levels[0]!);
      const down = this.material('down', () => this.shader(DOWN, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } }));
      const up = this.material('up', () => this.shader(UP, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } }));
      for (let i = 1; i < levels.length; i++) {
        const from = levels[i - 1]!;
        down.uniforms.tSrc!.value = from.texture;
        (down.uniforms.texel!.value as THREE.Vector2).set(0.5 / from.width, 0.5 / from.height);
        this.run(down, levels[i]!);
      }
      const ups = [this.target('u3', hw / 8, hh / 8), this.target('u2', hw / 4, hh / 4), this.target('u1', hw / 2, hh / 2), this.target('u0', hw, hh)];
      let from = levels[levels.length - 1]!;
      for (const into of ups) {
        up.uniforms.tSrc!.value = from.texture;
        (up.uniforms.texel!.value as THREE.Vector2).set(0.5 / from.width, 0.5 / from.height);
        this.run(up, into);
        from = into;
      }
      bloom = from;
    }

    let rays: THREE.WebGLRenderTarget | null = null;
    if (opts.rays && ambienceUniforms.avFogMode.value !== 0 && ambienceUniforms.avFogDensity.value > 0) {
      const real = realShadowUniforms.avShadowInfo.value.some((i) => i.x > 0.5);
      const m = this.material(real ? 'raysReal' : 'rays', () =>
        this.shader(
          RAYS_FRAGMENT,
          {
            ...depthUniforms(),
            camPos: { value: new THREE.Vector3() },
            reach: { value: LOOK.raysReach },
            avLampCount: ambienceUniforms.avLampCount,
            avLampPos: ambienceUniforms.avLampPos,
            avLampColor: ambienceUniforms.avLampColor,
            avLampRadius: ambienceUniforms.avLampRadius,
            avFogMode: ambienceUniforms.avFogMode,
            avFogDensity: ambienceUniforms.avFogDensity,
            avFogCenter: ambienceUniforms.avFogCenter,
            avFogNear: ambienceUniforms.avFogNear,
            ...(real ? { ...realShadowUniforms, avShadowBias: { value: 0.05 } } : {}),
          },
          real ? { REAL_SHADOWS: '' } : {},
        ),
      );
      setDepth(m);
      (m.uniforms.camPos!.value as THREE.Vector3).setFromMatrixPosition(camera.matrixWorld);
      rays = this.target('rays', hw, hh);
      this.run(m, rays);
    }

    const defines: Record<string, string> = { ...enc };
    if (ao) defines.USE_AO = '';
    if (bloom) defines.USE_BLOOM = '';
    if (rays) defines.USE_RAYS = '';
    const key = `comp${Object.keys(defines).sort().join('')}`;
    const comp = this.material(key, () =>
      this.shader(
        COMPOSITE,
        {
          tScene: { value: null },
          tDepth: { value: null },
          projInv: { value: new THREE.Matrix4() },
          camWorld: { value: new THREE.Matrix4() },
          avFogMode: ambienceUniforms.avFogMode,
          avFogDensity: ambienceUniforms.avFogDensity,
          avFogCenter: ambienceUniforms.avFogCenter,
          avFogNear: ambienceUniforms.avFogNear,
          tAo: { value: null },
          tBloom: { value: null },
          tRays: { value: null },
          aoTexel: { value: new THREE.Vector2() },
          aoStrength: { value: LOOK.aoStrength },
          bloomStrength: { value: LOOK.bloomStrength },
          raysStrength: { value: LOOK.raysStrength },
          keepAlpha: { value: 0 },
        },
        defines,
      ),
    );
    comp.uniforms.tScene!.value = scene.texture;
    setDepth(comp);
    comp.uniforms.tAo!.value = ao?.texture ?? null;
    comp.uniforms.tBloom!.value = bloom?.texture ?? null;
    comp.uniforms.tRays!.value = rays?.texture ?? null;
    if (ao) (comp.uniforms.aoTexel!.value as THREE.Vector2).set(1 / ao.width, 1 / ao.height);
    comp.uniforms.keepAlpha!.value = keepAlpha ? 1 : 0;

    const dof = opts.dof && opts.dof.amount > 0.001 ? opts.dof : null;
    if (!dof) {
      this.run(comp, out);
      return;
    }
    // Out of focus: the laid-over frame first (linear), then blurred by depth.
    const mid = this.target('dofIn', w, h, THREE.SRGBColorSpace);
    this.run(comp, mid);
    const m = this.material('dof', () => this.shader(DOF_FRAGMENT, { tScene: { value: null }, tDepth: { value: null }, projInv: { value: new THREE.Matrix4() }, focus: { value: 1 }, amount: { value: 0 }, maxRadius: { value: new THREE.Vector2() } }));
    m.uniforms.tScene!.value = mid.texture;
    m.uniforms.tDepth!.value = depth;
    (m.uniforms.projInv!.value as THREE.Matrix4).copy(camera.projectionMatrixInverse);
    m.uniforms.focus!.value = dof.focus;
    m.uniforms.amount!.value = dof.amount;
    // A share of the whole picture's height, whatever the tile.
    const full = camera.view?.enabled ? camera.view.fullHeight : h;
    (m.uniforms.maxRadius!.value as THREE.Vector2).set((LOOK.dofMax * full) / w, (LOOK.dofMax * full) / h);
    this.run(m, out);
  }

  dispose(): void {
    for (const t of this.targets.values()) t.dispose();
    for (const m of this.materials.values()) m.dispose();
    this.targets.clear();
    this.materials.clear();
    this.quad.geometry.dispose();
  }
}
