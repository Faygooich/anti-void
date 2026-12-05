import * as THREE from 'three';
import { graphicsPref } from '../graphics';

/**
 * «Тени» → «Реалистичный свет» («Настройки графики», PC only). The room has no three.js lights: it is
 * lit by hand in `withAmbience`. For this mode up to SHADOW_LAMPS lamps nearest the Матия get an
 * invisible three.js point light each (no light of its own, intensity 0) only for its cube of depth
 * pictures (three draws them before every frame); the room's own lighting then dims that lamp's light
 * wherever the cube says something stands in between, with a soft edge. The rest of the light (the
 * room's, other lamps) is untouched, so a shadow is only as dark as the lamp was bright.
 *
 * Everyone and everything casts: the Матии and the things in the room (`castShadow`, with the cut-out
 * of their picture). They are flat pictures turned to the camera, so for each lamp's depth picture they
 * are turned to that lamp instead (`faceLampsInShadow`), or a lamp at their side would see a thin line.
 */

/** How many lamps cast at once. */
export const SHADOW_LAMPS = 4;

/** Side of a cube face's depth picture (px), its near plane (m), and the blur: radius in radians of the lamp's view. */
const SHADOW = { mapSize: 512, near: 0.05, blur: 0.045 } as const;

/** Bias of an ordinary receiver (a wall, the floor, a thing hung or lying): it never shadows itself. */
export const SURFACE_SHADOW_BIAS = 0.05;

const PLACEHOLDER_INFO = () => new THREE.Vector4(0, SHADOW.near, 1, SHADOW.blur);

/**
 * Shared by every lit material of the room's renderer (lightingChunk). `avShadowInfo[i]`: x on, y near,
 * z far (the lamp's reach), w blur, for the lamp in slot i of `ambienceUniforms` (Lamps puts the casting
 * ones first).
 */
export const realShadowUniforms = {
  avShadowMap0: { value: null as THREE.Texture | null },
  avShadowMap1: { value: null as THREE.Texture | null },
  avShadowMap2: { value: null as THREE.Texture | null },
  avShadowMap3: { value: null as THREE.Texture | null },
  avShadowInfo: { value: Array.from({ length: SHADOW_LAMPS }, PLACEHOLDER_INFO) },
};
const MAP_KEYS = ['avShadowMap0', 'avShadowMap1', 'avShadowMap2', 'avShadowMap3'] as const;

/** The renderer the real-shadow shader is built for (one at a time: the room's). Others build the plain one. */
let activeRenderer: THREE.WebGLRenderer | null = null;

export function realShadowsFor(renderer: unknown): boolean {
  return activeRenderer !== null && renderer === activeRenderer;
}

/** Part of every lit material's program key: the shader differs with the mode. */
export function realShadowsKey(): string {
  return activeRenderer ? 'avReal' : 'av';
}

/** Which lamp (by object id) each shadow camera belongs to: a lamp never shadows its own light with its own picture. */
const lampOfCamera = new WeakMap<THREE.Camera, string>();

export const REAL_SHADOW_GLSL = /* glsl */ `
#define AV_SHADOW_TAPS 12
uniform samplerCubeShadow avShadowMap0;
uniform samplerCubeShadow avShadowMap1;
uniform samplerCubeShadow avShadowMap2;
uniform samplerCubeShadow avShadowMap3;
uniform vec4 avShadowInfo[${SHADOW_LAMPS}];
uniform float avShadowBias;
float avIgn(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
// How much of lamp light reaches p (1 = all): a ring of taps over a small cone round the way to the lamp,
// turned per pixel so the soft edge is smooth noise, not rings.
float avShadowSample(samplerCubeShadow map, vec4 info, vec3 lampPos, vec3 p) {
  if (info.x < 0.5) return 1.0;
  vec3 d = p - lampPos;
  float len = length(d);
  if (len < 1e-3) return 1.0;
  vec3 dir = d / len;
  // The receiver is pulled towards the lamp by its bias: a picture never shadows itself.
  vec3 q = dir * max(0.0, len - avShadowBias);
  vec3 a = abs(q);
  float z = max(max(a.x, a.y), a.z);
  if (z >= info.z || z <= info.y) return 1.0;
  float dp = (info.z * (z - info.y)) / (z * (info.z - info.y));
  vec3 t = normalize(cross(dir, abs(dir.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 b = cross(dir, t);
  float phi = avIgn(gl_FragCoord.xy) * 6.2831853;
  float s = 0.0;
  for (int i = 0; i < AV_SHADOW_TAPS; i++) {
    float r = sqrt((float(i) + 0.5) / float(AV_SHADOW_TAPS)) * info.w;
    float an = float(i) * 2.39996323 + phi;
    s += texture(map, vec4(dir + (t * cos(an) + b * sin(an)) * r, dp));
  }
  return s / float(AV_SHADOW_TAPS);
}
`;

/** Lamp light at p with its shadows (replaces avLight's loop while real shadows are on). */
export const REAL_SHADOW_LIGHT = /* glsl */ `
vec3 avLightShadowed(vec3 p) {
  vec3 l = avAmbient;
  for (int i = 0; i < AV_MAX_LAMPS; i++) {
    if (i >= avLampCount) break;
    float k = clamp(1.0 - distance(p, AV_LAMP_POS(i)) / AV_LAMP_RADIUS(i), 0.0, 1.0);
    if (k <= 0.0) continue;
    float v = 1.0;
    if (i == 0) v = avShadowSample(avShadowMap0, avShadowInfo[0], AV_LAMP_POS(0), p);
    else if (i == 1) v = avShadowSample(avShadowMap1, avShadowInfo[1], AV_LAMP_POS(1), p);
    else if (i == 2) v = avShadowSample(avShadowMap2, avShadowInfo[2], AV_LAMP_POS(2), p);
    else if (i == 3) v = avShadowSample(avShadowMap3, avShadowInfo[3], AV_LAMP_POS(3), p);
    l += AV_LAMP_COLOR(i) * (k * k * v);
  }
  return min(l, vec3(1.0));
}
`;

const tmpPivot = new THREE.Vector3();
const tmpTurn = new THREE.Matrix4();
const tmpStep = new THREE.Matrix4();

/**
 * Makes a mesh cast in «Реалистичный свет». `pivot` (optional): the point the picture turns round to
 * face the camera (a Матия's feet, a billboard's foot); then for each lamp's depth picture it is turned
 * to face that lamp instead. The cut-out is the picture's own at half its alpha.
 */
export function castRealShadow(mesh: THREE.Mesh, pivot: THREE.Object3D | null | (() => THREE.Object3D | null) = null): void {
  mesh.castShadow = true;
  // Its own depth material: the cut-out (alphaTest) is set on it for this mesh only.
  mesh.customDistanceMaterial = new THREE.MeshDistanceMaterial();
  // A flat picture: seen from either side by the lamp (three would draw only the back of a one-sided one).
  for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.shadowSide = THREE.DoubleSide;
  const pivotOf = typeof pivot === 'function' ? pivot : () => pivot;
  const saved = new THREE.Matrix4();
  let moved = false;
  const objectId = () => mesh.userData.objectId as string | undefined;
  mesh.onBeforeShadow = (_r, object, _camera, shadowCamera, _geometry, depthMaterial) => {
    (depthMaterial as THREE.Material).alphaTest = 0.5;
    // The lamp's own picture: not in the way of its own light (collapsed for this cube only).
    const own = objectId();
    if (own && lampOfCamera.get(shadowCamera) === own) {
      object.modelViewMatrix.makeScale(0, 0, 0);
      return;
    }
    const at = pivotOf();
    if (at && turnToLamp(mesh, at, shadowCamera.position, saved)) moved = true;
    // A lamp sitting in the picture (a torch on a column, a light inside its own beam): the picture
    // would cut its light in half. It casts nothing for that lamp.
    if (holdsLamp(mesh, shadowCamera.position)) {
      object.modelViewMatrix.makeScale(0, 0, 0);
      return;
    }
    object.modelViewMatrix.multiplyMatrices(shadowCamera.matrixWorldInverse, mesh.matrixWorld);
  };
  mesh.onAfterShadow = () => {
    if (!moved) return;
    moved = false;
    mesh.matrixWorld.copy(saved);
  };
}

/** Turns a billboard's world matrix round `pivot`'s vertical axis to face `lamp`; false if it stays (the lamp right above). */
function turnToLamp(mesh: THREE.Mesh, pivot: THREE.Object3D, lamp: THREE.Vector3, saved: THREE.Matrix4): boolean {
  pivot.getWorldPosition(tmpPivot);
  const e = mesh.matrixWorld.elements;
  const cardYaw = Math.atan2(e[8]!, e[10]!);
  const dx = lamp.x - tmpPivot.x;
  const dz = lamp.z - tmpPivot.z;
  if (dx * dx + dz * dz < 1e-6) return false;
  const turn = tmpTurn
    .makeTranslation(tmpPivot.x, 0, tmpPivot.z)
    .multiply(tmpStep.makeRotationY(Math.atan2(dx, dz) - cardYaw))
    .multiply(tmpStep.makeTranslation(-tmpPivot.x, 0, -tmpPivot.z));
  saved.copy(mesh.matrixWorld);
  mesh.matrixWorld.premultiply(turn);
  return true;
}

/** How near the plane of a picture a lamp counts as sitting in it (m). */
const HOLDS_LAMP = 0.35;
const tmpInverse = new THREE.Matrix4();
const tmpLocal = new THREE.Vector3();
const tmpNormal = new THREE.Vector3();
const tmpOrigin = new THREE.Vector3();

/** Whether `lamp` lies on the picture (within HOLDS_LAMP of its plane, inside its rectangle). */
function holdsLamp(mesh: THREE.Mesh, lamp: THREE.Vector3): boolean {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  const box = g.boundingBox!;
  tmpLocal.copy(lamp).applyMatrix4(tmpInverse.copy(mesh.matrixWorld).invert());
  if (tmpLocal.x < box.min.x || tmpLocal.x > box.max.x || tmpLocal.y < box.min.y || tmpLocal.y > box.max.y) return false;
  tmpOrigin.setFromMatrixPosition(mesh.matrixWorld);
  tmpNormal.setFromMatrixColumn(mesh.matrixWorld, 2).normalize();
  return Math.abs(tmpNormal.dot(tmpLocal.copy(lamp).sub(tmpOrigin))) < HOLDS_LAMP;
}

/** A receiver's bias (m): billboards need about half their width, or they shadow themselves. */
export function setShadowBias(material: THREE.Material, metres: number): void {
  const u = material.userData.avShadowBias as { value: number } | undefined;
  if (u) u.value = metres;
}

export interface ShadowLamp {
  id: string;
  pos: THREE.Vector3;
  radius: number;
}

/** The invisible lights of the room's renderer and their depth cubes; `update` once a frame with the lamps chosen. */
export class RealShadows {
  readonly group = new THREE.Group();
  private readonly lights: THREE.PointLight[] = [];
  private readonly placeholder: THREE.WebGLCubeRenderTarget;
  private on = false;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
  ) {
    this.group.name = 'realShadows';
    renderer.shadowMap.type = THREE.PCFShadowMap;
    for (let i = 0; i < SHADOW_LAMPS; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 1, 2);
      light.castShadow = false;
      light.shadow.mapSize.set(SHADOW.mapSize, SHADOW.mapSize);
      light.shadow.camera.near = SHADOW.near;
      light.shadow.camera.updateProjectionMatrix();
      this.group.add(light);
      this.lights.push(light);
    }
    // A slot without a lamp still needs a cube of depth to point at (an empty one, everything lit).
    this.placeholder = new THREE.WebGLCubeRenderTarget(1);
    const depth = new THREE.CubeDepthTexture(1, THREE.UnsignedIntType);
    depth.format = THREE.DepthFormat;
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.placeholder.depthTexture = depth as unknown as THREE.DepthTexture;
    const before = renderer.getRenderTarget();
    for (let face = 0; face < 6; face++) {
      renderer.setRenderTarget(this.placeholder, face);
      renderer.clear();
    }
    renderer.setRenderTarget(before);
    for (const k of MAP_KEYS) realShadowUniforms[k].value = depth;
  }

  /** Once a frame: the lamps to cast from (already in slots 0.. of the room's lamp uniforms, in this order). */
  update(lamps: readonly ShadowLamp[]): void {
    const on = graphicsPref('shadows') === 'real';
    if (on !== this.on) this.setOn(on);
    for (let i = 0; i < SHADOW_LAMPS; i++) {
      const light = this.lights[i]!;
      const info = realShadowUniforms.avShadowInfo.value[i]!;
      const lamp = on ? lamps[i] : undefined;
      // Always all of them while on: a changing number of casting lights would rebuild every shader.
      light.castShadow = on;
      if (!lamp) {
        // A free slot: its cube is tiny and far below, nothing in it.
        light.position.set(0, -1000, 0);
        light.distance = SHADOW.near * 2;
        info.x = 0;
        continue;
      }
      light.position.copy(lamp.pos);
      // The cube reaches as far as the lamp's light.
      light.distance = lamp.radius;
      lampOfCamera.set(light.shadow.camera, lamp.id);
      info.set(1, SHADOW.near, lamp.radius, SHADOW.blur);
      // Before the first frame draws it, a new light has no cube yet.
      realShadowUniforms[MAP_KEYS[i]!].value = light.shadow.map?.depthTexture ?? this.placeholder.depthTexture;
    }
  }

  private setOn(on: boolean): void {
    this.on = on;
    activeRenderer = on ? this.renderer : null;
    this.renderer.shadowMap.enabled = on;
    if (on && !this.group.parent) this.scene.add(this.group);
    if (!on) this.group.removeFromParent();
    // Every lit material builds its shader again, with or without the shadows.
    this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) if (mat.userData.avUnlit) mat.needsUpdate = true;
    });
  }

  dispose(): void {
    if (activeRenderer === this.renderer) activeRenderer = null;
    for (const light of this.lights) light.dispose();
    this.placeholder.depthTexture?.dispose();
    this.placeholder.dispose();
    for (const k of MAP_KEYS) realShadowUniforms[k].value = null;
    for (const info of realShadowUniforms.avShadowInfo.value) info.x = 0;
    this.renderer.shadowMap.enabled = false;
    this.group.removeFromParent();
  }
}
