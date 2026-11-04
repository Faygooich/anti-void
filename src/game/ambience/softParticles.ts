import * as THREE from 'three';

/**
 * «Мягкие частицы» («Настройки графики», PC only): a flake, a drop or a mote melts away as it
 * nears whatever is behind it (floor, wall, a thing, a Матия) instead of being cut by it with a hard
 * edge. The room's Engine hands over the depth of the picture it drew the frame before (free: the
 * multisampled target resolves it anyway; one frame late is invisible at this softness).
 */
export const softDepth = {
  avSoftDepth: { value: null as THREE.Texture | null },
  /** 1 when `avSoftDepth` holds a picture of this very view; 0 = hard particles as always. */
  avSoftOn: { value: 0 },
  /** The depth picture's size in pixels (gl_FragCoord → its UV). */
  avSoftSize: { value: new THREE.Vector2(1, 1) },
  avSoftNear: { value: 0.1 },
  avSoftFar: { value: 100 },
};

/** Over how many metres in front of the thing behind it a particle fades out. */
const SOFT_REACH = 0.3;

export const SOFT_PARTICLE_PARS = /* glsl */ `
#include <packing>
uniform sampler2D avSoftDepth;
uniform float avSoftOn;
uniform vec2 avSoftSize;
uniform float avSoftNear;
uniform float avSoftFar;
float avSoftFade() {
  if (avSoftOn < 0.5) return 1.0;
  float behind = -perspectiveDepthToViewZ(texture2D(avSoftDepth, gl_FragCoord.xy / avSoftSize).x, avSoftNear, avSoftFar);
  float here = -perspectiveDepthToViewZ(gl_FragCoord.z, avSoftNear, avSoftFar);
  return clamp((behind - here) / ${SOFT_REACH.toFixed(2)}, 0.0, 1.0);
}
`;

/** A depth texture for a target with a stencil (lamp shadows use it): depth and stencil share one buffer. */
export function depthStencilTexture(width: number, height: number): THREE.DepthTexture {
  const t = new THREE.DepthTexture(width, height);
  t.format = THREE.DepthStencilFormat;
  t.type = THREE.UnsignedInt248Type;
  return t;
}
