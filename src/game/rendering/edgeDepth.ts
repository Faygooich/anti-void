import * as THREE from 'three';

/** Texels at least this opaque keep their depth while the edges let things through. */
const SOLID = 0.95;
/** A texel counts as the edge when a texel this many texels away is (almost) empty. */
const EDGE_REACH = 2.0;
/** Alpha under which a texel is empty (outside the figure). */
const EMPTY = 0.05;

interface EdgeDepthUniforms {
  edThrough: { value: number };
  /** The see-through picture's plane in world space, the camera's side positive. */
  edPlane: { value: THREE.Vector4 };
}

/**
 * Lets a sprite's soft edge leave no depth behind (switched on per material). A Матия standing in
 * water draws before the water so it covers her legs; her blended edge pixels used to keep the
 * water off them and showed as a light rim of the floor under the water. Now only the solid texels
 * hold depth, so the water lies over the rim too.
 *
 * Only the part of her beyond the picture's plane lets it through: the rest of her edge is in front
 * of the picture and keeps its depth. Without that, a soft picture lying a little over the floor
 * (a sky she stands «in») was laid over her whole outline, from the feet to the hair.
 */
/**
 * Whether this texel is the figure's outer edge: an empty texel lies within EDGE_REACH of it. A
 * Матия painted see-through all over (a brush at 80 %) has soft texels everywhere; without this
 * they all lost their depth and whatever drew later showed through her in specks.
 */
const EDGE_FN = `bool edOnEdge() {
#ifdef USE_MAP
  vec2 px = ${EDGE_REACH.toFixed(1)} / vec2(textureSize(map, 0));
  float low = 1.0;
  low = min(low, texture2D(map, vMapUv + vec2(px.x, 0.0)).a);
  low = min(low, texture2D(map, vMapUv - vec2(px.x, 0.0)).a);
  low = min(low, texture2D(map, vMapUv + vec2(0.0, px.y)).a);
  low = min(low, texture2D(map, vMapUv - vec2(0.0, px.y)).a);
  low = min(low, texture2D(map, vMapUv + px).a);
  low = min(low, texture2D(map, vMapUv - px).a);
  low = min(low, texture2D(map, vMapUv + vec2(px.x, -px.y)).a);
  low = min(low, texture2D(map, vMapUv + vec2(-px.x, px.y)).a);
  return low < ${EMPTY.toFixed(2)};
#else
  return true;
#endif
}`;

export function withEdgeDepth<M extends THREE.MeshBasicMaterial>(material: M): M {
  const uniforms: EdgeDepthUniforms = { edThrough: { value: 0 }, edPlane: { value: new THREE.Vector4() } };
  material.userData.edgeDepth = uniforms;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('void main() {', 'varying vec3 vEdWorld;\nvoid main() {')
      .replace('#include <project_vertex>', '#include <project_vertex>\n\tvEdWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', `uniform float edThrough;\nuniform vec4 edPlane;\nvarying vec3 vEdWorld;\n${EDGE_FN}\nvoid main() {`)
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>\n\tgl_FragDepth = (edThrough > 0.5 && diffuseColor.a < ${SOLID.toFixed(2)} && dot(edPlane.xyz, vEdWorld) + edPlane.w < 0.0 && edOnEdge()) ? 1.0 : gl_FragCoord.z;`,
      );
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-edge`;
  return material;
}

/**
 * `plane` (world space, the camera's side positive): the soft edge beyond it keeps no depth, so the
 * see-through picture drawn later shows over it; null: as usual.
 */
export function setEdgeDepth(material: THREE.Material, plane: THREE.Plane | null): void {
  const u = material.userData.edgeDepth as EdgeDepthUniforms | undefined;
  if (!u) return;
  u.edThrough.value = plane ? 1 : 0;
  if (plane) u.edPlane.value.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
}
