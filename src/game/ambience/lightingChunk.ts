import * as THREE from 'three';

/** Lamps lighting the room at once; the nearest to the camera win. */
export const MAX_LAMPS = 8;

/**
 * Uniforms shared by every lit material in the room. Nothing here is a three.js light: the room
 * stays unlit and this multiplies its painted colours instead — `avAmbient` darkens and tints, each
 * lamp brightens a sphere around it back up, and a fog measured from the camera's focus (the
 * Матия, not the far-away eye) melts what is far into a colour.
 */
export const ambienceUniforms = {
  avAmbient: { value: new THREE.Color(1, 1, 1) },
  avLampCount: { value: 0 },
  avLampPos: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Vector3()) },
  /** Lamp colour × intensity (× flicker), linear. */
  avLampColor: { value: Array.from({ length: MAX_LAMPS }, () => new THREE.Color(0, 0, 0)) },
  avLampRadius: { value: new Array<number>(MAX_LAMPS).fill(1) },
  /** 0 off, 1 linear, 2 dense. */
  avFogMode: { value: 0 },
  avFogColor: { value: new THREE.Color(1, 1, 1) },
  avFogCenter: { value: new THREE.Vector3() },
  avFogNear: { value: 0 },
  avFogDensity: { value: 0 },
};

/** Declarations and helpers of the fragment side; also used by the particles' own shader. */
export const AMBIENCE_FRAGMENT_PARS = /* glsl */ `
#define AV_MAX_LAMPS ${MAX_LAMPS}
uniform vec3 avAmbient;
uniform int avLampCount;
uniform vec3 avLampPos[AV_MAX_LAMPS];
uniform vec3 avLampColor[AV_MAX_LAMPS];
uniform float avLampRadius[AV_MAX_LAMPS];
uniform int avFogMode;
uniform vec3 avFogColor;
uniform vec3 avFogCenter;
uniform float avFogNear;
uniform float avFogDensity;
varying vec3 vAvWorld;

vec3 avLight(vec3 p) {
  vec3 l = avAmbient;
  for (int i = 0; i < AV_MAX_LAMPS; i++) {
    if (i >= avLampCount) break;
    float k = clamp(1.0 - distance(p, avLampPos[i]) / avLampRadius[i], 0.0, 1.0);
    l += avLampColor[i] * (k * k);
  }
  // Lamps never push the painted white past white.
  return min(l, vec3(1.0));
}

float avFog(vec3 p) {
  if (avFogMode == 0) return 0.0;
  float d = max(0.0, distance(p, avFogCenter) - avFogNear);
  if (avFogMode == 1) {
    // Thin fog reaches far; thick fog closes in within a couple of metres.
    float span = mix(40.0, 1.5, avFogDensity);
    return smoothstep(0.0, span, d) * min(1.0, avFogDensity * 4.0);
  }
  float k = avFogDensity * avFogDensity * 0.6 * d;
  return 1.0 - exp(-k * k);
}
`;

export const AMBIENCE_VERTEX_PARS = /* glsl */ `
varying vec3 vAvWorld;
`;

interface Shader {
  uniforms: Record<string, THREE.IUniform>;
  vertexShader: string;
  fragmentShader: string;
}

/**
 * Makes a `MeshBasicMaterial` take the room's light and fog. `unlit` (per material) keeps its own
 * colour whatever the light — a lamp's shade, a glowing screen — though fog still covers it.
 * `extra` runs first for materials that already patch their shader (window holes).
 */
export function withAmbience<M extends THREE.MeshBasicMaterial>(material: M, extra?: (shader: Shader) => void): M {
  const unlit = { value: 0 };
  material.userData.avUnlit = unlit;
  material.onBeforeCompile = (shader) => {
    extra?.(shader);
    Object.assign(shader.uniforms, ambienceUniforms, { avUnlit: unlit });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${AMBIENCE_VERTEX_PARS}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${AMBIENCE_FRAGMENT_PARS}\nuniform float avUnlit;`)
      .replace(
        '#include <opaque_fragment>',
        'outgoingLight *= mix(avLight(vAvWorld), vec3(1.0), avUnlit);\noutgoingLight = mix(outgoingLight, avFogColor, avFog(vAvWorld));\n#include <opaque_fragment>',
      );
  };
  return material;
}

/** Whether a material keeps its own brightness in the dark (see `withAmbience`). */
export function setUnlit(material: THREE.Material, on: boolean): void {
  const u = material.userData.avUnlit as { value: number } | undefined;
  if (u) u.value = on ? 1 : 0;
}
