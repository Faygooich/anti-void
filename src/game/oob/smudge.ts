import * as THREE from 'three';

/**
 * One part of a Матия broken by the void, in the part's own picture (0..1 across and up): a finger-tool
 * stroke that drags the picture from `cx, cy` along `dx, dy` and smears it into streaks (`amount` 0..1,
 * `radius` of the soft blob it grabs), and horizontal slices sliding sideways like broken data (`slices`).
 */
export interface Smudge {
  cx: number;
  cy: number;
  dx: number;
  dy: number;
  amount: number;
  radius: number;
  slices: number;
  /** Which slices slide: changes in jerks. */
  seed: number;
}

interface SmudgeUniforms {
  smRect: { value: THREE.Vector4 };
  smStroke: { value: THREE.Vector4 };
  smShape: { value: THREE.Vector3 };
  smSeed: { value: number };
}

const SMUDGE_PARS = /* glsl */ `
#ifdef USE_MAP
uniform vec4 smRect;
uniform vec4 smStroke;
uniform vec3 smShape;
uniform float smSeed;
float smHash(float n) {
  return fract(sin(n * 12.9898 + smSeed * 78.233) * 43758.5453);
}
// One return at the end: Direct3D's compiler (Windows) warns "potentially uninitialized" on an early one.
vec4 smSample(vec2 uv) {
  vec4 picture = texture2D(map, uv);
  if (smShape.x > 0.0 || smShape.z > 0.0) {
    vec2 lo = min(smRect.xy, smRect.zw);
    vec2 span = max(max(smRect.xy, smRect.zw) - lo, vec2(1e-5));
    vec2 local = (uv - lo) / span;
    // Broken data: horizontal slices of the part slide sideways.
    float slice = floor(local.y * 14.0);
    if (smHash(slice) < smShape.z) local.x += (smHash(slice + 17.0) - 0.5) * smShape.z * 0.6;
    // The finger tool: inside a soft blob the picture is dragged along the stroke and smeared into streaks.
    float f = smShape.x * (1.0 - smoothstep(0.0, smShape.y, distance(local, smStroke.xy)));
    vec4 acc = vec4(0.0);
    for (int i = 0; i < 7; i++) {
      vec2 l = local - smStroke.zw * f * (float(i) / 6.0);
      acc += (l.x < 0.0 || l.y < 0.0 || l.x > 1.0 || l.y > 1.0) ? vec4(0.0) : texture2D(map, lo + l * span);
    }
    picture = acc / 7.0;
  }
  return picture;
}
#endif
`;

const SMUDGE_MAP = /* glsl */ `
#ifdef USE_MAP
  diffuseColor *= smSample(vMapUv);
#endif
`;

/** Lets a part's material be smudged (see `setSmudge`); untouched it draws exactly as before. */
export function withSmudge<M extends THREE.MeshBasicMaterial>(material: M): M {
  const uniforms: SmudgeUniforms = {
    smRect: { value: new THREE.Vector4(0, 0, 1, 1) },
    smStroke: { value: new THREE.Vector4() },
    smShape: { value: new THREE.Vector3() },
    smSeed: { value: 0 },
  };
  material.userData.smudge = uniforms;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${SMUDGE_PARS}`).replace('#include <map_fragment>', SMUDGE_MAP);
  };
  // Its own program: the plain sprites built from the same code must not share it (and the lighting's
  // own variants, «Реалистичный свет», stay part of the key).
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-smudge`;
  return material;
}

/** Breaks the part `mesh` shows (null mends it); the picture's rectangle is read from its corners. */
export function setSmudge(mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>, s: Smudge | null): void {
  const u = mesh.material.userData.smudge as SmudgeUniforms | undefined;
  if (!u) return;
  if (!s || (s.amount <= 0.001 && s.slices <= 0.001)) {
    u.smShape.value.set(0, 1, 0);
    return;
  }
  const uv = mesh.geometry.attributes.uv as THREE.BufferAttribute;
  let u0 = Infinity;
  let v0 = Infinity;
  let u1 = -Infinity;
  let v1 = -Infinity;
  for (let i = 0; i < uv.count; i++) {
    u0 = Math.min(u0, uv.getX(i));
    u1 = Math.max(u1, uv.getX(i));
    v0 = Math.min(v0, uv.getY(i));
    v1 = Math.max(v1, uv.getY(i));
  }
  u.smRect.value.set(u0, v0, u1, v1);
  u.smStroke.value.set(s.cx, s.cy, s.dx, s.dy);
  u.smShape.value.set(s.amount, Math.max(0.05, s.radius), s.slices);
  u.smSeed.value = s.seed;
}
