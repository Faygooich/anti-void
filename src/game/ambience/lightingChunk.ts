import * as THREE from 'three';
import { graphicsPref } from '../graphics';
import { REAL_SHADOW_GLSL, REAL_SHADOW_LIGHT, realShadowsFor, realShadowsKey, realShadowUniforms, SURFACE_SHADOW_BIAS } from './realShadows';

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
 * «Сглаживание» for pixel art (a picture sampled Nearest): each of its pixels stays a crisp square,
 * but the seam between two of them, and the picture's cut-out edge, is blended over one screen pixel
 * (the "fat pixel" filter), so a tilted or moving picture has no staircase and no shimmer. Sampled
 * by hand from the Nearest texture (no texture changes), weighted by alpha so see-through pixels
 * leave no dark fringe. Where the picture's pixels are smaller than the screen's (far away) the
 * usual sample with its mipmaps is kept.
 */
const PIXEL_AA_PARS = /* glsl */ `
uniform float avPx;
uniform float avPxRepeat;
vec4 avTexel(ivec2 p, ivec2 size) {
  p = avPxRepeat > 0.5 ? ((p % size) + size) % size : clamp(p, ivec2(0), size - 1);
  return texelFetch(map, p, 0);
}
vec4 avMapSample(vec2 uv) {
  // Derivatives first, in uniform control flow.
  vec2 size = vec2(textureSize(map, 0));
  vec2 pix = uv * size;
  vec2 dudv = fwidth(pix);
  vec2 gx = dFdx(uv);
  vec2 gy = dFdy(uv);
  if (avPx < 0.5 || max(dudv.x, dudv.y) > 1.0) return textureGrad(map, uv, gx, gy);
  vec2 seam = floor(pix + 0.5);
  pix = seam + clamp((pix - seam) / max(dudv, vec2(1e-4)), -0.5, 0.5);
  vec2 p = pix - 0.5;
  ivec2 i = ivec2(floor(p));
  vec2 f = fract(p);
  ivec2 s = ivec2(size);
  vec4 t00 = avTexel(i, s);
  vec4 t10 = avTexel(i + ivec2(1, 0), s);
  vec4 t01 = avTexel(i + ivec2(0, 1), s);
  vec4 t11 = avTexel(i + ivec2(1, 1), s);
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y) * vec4(t00.a, t10.a, t01.a, t11.a);
  float a = w.x + w.y + w.z + w.w;
  vec3 rgb = (t00.rgb * w.x + t10.rgb * w.y + t01.rgb * w.z + t11.rgb * w.w) / max(a, 1e-5);
  return vec4(rgb, a);
}
`;

/** Pixel art = a picture magnified Nearest (TextureCache, RoomView). */
const isPixelArt = (map: THREE.Texture | null | undefined) => !!map && map.magFilter === THREE.NearestFilter;

/**
 * Makes a `MeshBasicMaterial` take the room's light and fog. `unlit` (per material) keeps its own
 * colour whatever the light — a lamp's shade, a glowing screen — though fog still covers it.
 * `extra` runs first for materials that already patch their shader (window holes).
 */
export function withAmbience<M extends THREE.MeshBasicMaterial>(material: M, extra?: (shader: Shader) => void): M {
  const unlit = { value: 0 };
  material.userData.avUnlit = unlit;
  // Read at every draw: the picture can change (a new sprite, an animation frame) and so can the setting.
  const px = {
    get value() {
      return graphicsPref('antialias') && isPixelArt(material.map) ? 1 : 0;
    },
  };
  const pxRepeat = {
    get value() {
      return material.map?.wrapS === THREE.RepeatWrapping ? 1 : 0;
    },
  };
  // «Реалистичный свет»: how far in front of itself this picture ignores shadow (see setShadowBias).
  const shadowBias = { value: SURFACE_SHADOW_BIAS };
  material.userData.avShadowBias = shadowBias;
  material.customProgramCacheKey = () => realShadowsKey();
  material.onBeforeCompile = (shader, renderer) => {
    extra?.(shader);
    Object.assign(shader.uniforms, ambienceUniforms, { avUnlit: unlit, avPx: px, avPxRepeat: pxRepeat });
    const real = realShadowsFor(renderer);
    if (real) Object.assign(shader.uniforms, realShadowUniforms, { avShadowBias: shadowBias });
    if (material.map) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n#ifdef USE_MAP\n${PIXEL_AA_PARS}\n#endif`)
        .replace('#include <map_fragment>', (THREE.ShaderChunk.map_fragment as string).replace('texture2D( map, vMapUv )', 'avMapSample( vMapUv )'));
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${AMBIENCE_VERTEX_PARS}`)
      .replace('#include <project_vertex>', '#include <project_vertex>\nvAvWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${AMBIENCE_FRAGMENT_PARS}\nuniform float avUnlit;${real ? `\n${REAL_SHADOW_GLSL}\n${REAL_SHADOW_LIGHT}` : ''}`)
      .replace(
        '#include <opaque_fragment>',
        `outgoingLight *= mix(${real ? 'avLightShadowed' : 'avLight'}(vAvWorld), vec3(1.0), avUnlit);\noutgoingLight = mix(outgoingLight, avFogColor, avFog(vAvWorld));\n#include <opaque_fragment>`,
      );
  };
  return material;
}

/** Whether a material keeps its own brightness in the dark (see `withAmbience`). */
export function setUnlit(material: THREE.Material, on: boolean): void {
  const u = material.userData.avUnlit as { value: number } | undefined;
  if (u) u.value = on ? 1 : 0;
}
