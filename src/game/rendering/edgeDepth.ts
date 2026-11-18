import * as THREE from 'three';

/** Texels at least this opaque keep their depth while the edges let things through. */
const SOLID = 0.95;

interface EdgeDepthUniforms {
  edThrough: { value: number };
}

/**
 * Lets a sprite's soft edge leave no depth behind (switched on per material). A Матия standing in
 * water draws before the water so it covers her legs; her blended edge pixels used to keep the
 * water off them and showed as a light rim of the floor under the water. Now only the solid texels
 * hold depth, so the water lies over the rim too.
 */
export function withEdgeDepth<M extends THREE.MeshBasicMaterial>(material: M): M {
  const uniforms: EdgeDepthUniforms = { edThrough: { value: 0 } };
  material.userData.edgeDepth = uniforms;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('void main() {', 'uniform float edThrough;\nvoid main() {')
      .replace(
        '#include <dithering_fragment>',
        `#include <dithering_fragment>\n\tgl_FragDepth = (edThrough > 0.5 && diffuseColor.a < ${SOLID.toFixed(2)}) ? 1.0 : gl_FragCoord.z;`,
      );
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-edge`;
  return material;
}

/** On: the soft edge keeps no depth (things drawn later show through it); off: as usual. */
export function setEdgeDepth(material: THREE.Material, through: boolean): void {
  const u = material.userData.edgeDepth as EdgeDepthUniforms | undefined;
  if (u) u.edThrough.value = through ? 1 : 0;
}
