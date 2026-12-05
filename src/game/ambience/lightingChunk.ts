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
  /** The New Year event's snow lying on the room (seasonSnow.ts): 0 none .. 1 full, eased in and out. */
  avSnow: { value: 0 },
};

/** What a material shows the event's snow as (withAmbience): lying on a floor, a band at a wall's foot, caps on a picture's tops. */
export type SnowKind = 'floor' | 'wall' | 'picture';
const SNOW_KINDS: Record<SnowKind, number> = { floor: 1, wall: 2, picture: 3 };

/**
 * The event's snow on the room (visual-design.md §4), only colour, the geometry stays: soft heaps on
 * the floor drawn like the snow on the buttons (a pencil edge, blue undertones), a drift 17-40 cm high with a
 * smooth uneven top and the same pencil edge along a wall's foot, and on pictures a cap on every top edge of their opaque part (the
 * pixels with see-through space above them get 4-11 texels of snow, one grey line under it). Its
 * amount fades with avSnow. Runs before the room's light, so the snow is lit like the rest.
 */
const SNOW_GLSL = /* glsl */ `
uniform float avSnow;
float avSnowHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float avSnowNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(avSnowHash(i), avSnowHash(i + vec2(1.0, 0.0)), f.x), mix(avSnowHash(i + vec2(0.0, 1.0)), avSnowHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
const vec3 AV_SNOW_WHITE = vec3(1.0);
const vec3 AV_SNOW_SHADE = vec3(0.723, 0.799, 0.880);
const vec3 AV_SNOW_LINE = vec3(0.503);
vec3 avSnowOn(vec3 c, float alpha) {
  if (avSnow < 0.002) return c;
#if AV_SNOW_KIND == 1
  // Drawn like the snow on the buttons (the author, 2026-11-25): soft round heaps, a pencil line
  // along their edge (grey drifting to a cold blue, grainy, a few px wide whatever the distance) and
  // flat blue undertones just inside it and in the hollows.
  vec2 q = vAvWorld.xz;
  float n = avSnowNoise(q * 1.1) * 0.6 + avSnowNoise(q * 3.1 + 7.3) * 0.3 + avSnowNoise(q * 7.0 + 2.1) * 0.1;
  float edge = 1.0 - avSnow * 0.72;
  float w = fwidth(n);
  float d = n - edge;
  if (d < -w * 1.2) return c;
  // the pencil: pressure wanders along the line, its tone between grey and a cold blue, grain cut into it
  float press = 0.55 + 0.45 * avSnowNoise(q * 9.0);
  float grain = step(0.1, avSnowHash(floor(gl_FragCoord.xy)));
  vec3 lead = mix(vec3(0.27, 0.26, 0.25), vec3(0.22, 0.29, 0.38), avSnowNoise(q * 0.7 + 4.0));
  if (abs(d) < w * 1.2 * press) return mix(c, lead, 0.7 * grain);
  if (d < 0.0) return c;
  // undertones: a band inside the edge and a few hollows, flat
  if (d < 0.03 + 0.03 * avSnowNoise(q * 5.0)) return AV_SNOW_SHADE;
  if (avSnowNoise(q * 2.3 + 11.0) > 0.88) return AV_SNOW_SHADE;
  return AV_SNOW_WHITE;
#elif AV_SNOW_KIND == 2
  // A drift along the wall's foot drawn as the floor's snow (the author, 2026-11-25: it was cut into
  // steps): a smooth uneven top, the same pencil line along it and a blue band just under it.
  float t = vAvWorld.x + vAvWorld.z;
  float h = (0.17 + 0.16 * avSnowNoise(vec2(t * 1.3, 0.5)) + 0.07 * avSnowNoise(vec2(t * 4.1, 2.5))) * avSnow;
  float d = h - vAvWorld.y;
  float w = fwidth(d);
  if (d < -w * 1.2) return c;
  float press = 0.55 + 0.45 * avSnowNoise(vec2(t * 9.0, 1.5));
  float grain = step(0.1, avSnowHash(floor(gl_FragCoord.xy)));
  vec3 lead = mix(vec3(0.27, 0.26, 0.25), vec3(0.22, 0.29, 0.38), avSnowNoise(vec2(t * 0.7, 4.0)));
  if (abs(d) < w * 1.2 * press) return mix(c, lead, 0.7 * grain);
  if (d < 0.0) return c;
  if (d < 0.03 + 0.02 * avSnowNoise(vec2(t * 5.0, 6.5))) return AV_SNOW_SHADE;
  return AV_SNOW_WHITE;
#elif AV_SNOW_KIND == 3 && defined(USE_MAP)
  if (alpha < 0.5) return c;
  ivec2 size = textureSize(map, 0);
  ivec2 p = ivec2(vMapUv * vec2(size));
  // how deep this column's snow is: 4..11 texels, steady over a few texels, scaled by avSnow
  float depth = floor((4.0 + 7.0 * avSnowNoise(vec2(float(p.x) / 5.0, 3.7))) * avSnow + 0.5);
  if (depth < 1.0) return c;
  for (int i = 1; i <= 12; i++) {
    if (float(i) > depth + 1.0) break;
    ivec2 a = p + ivec2(0, i);
    float above = a.y >= size.y ? 0.0 : texelFetch(map, a, 0).a;
    if (above < 0.5) return float(i) > depth ? AV_SNOW_LINE * c : (float(i) > depth - 1.0 ? AV_SNOW_SHADE : AV_SNOW_WHITE);
  }
  return c;
#else
  return c;
#endif
}
`;

/**
 * The room's light and fog as one uniform block, shared by every lit material (withAmbience). As plain
 * uniforms they went up again for every object drawn (a picture's material is its own, so the lamps'
 * arrays were sent anew each time): thousands of calls a frame in a room of a few hundred objects. The
 * block is filled once a frame (syncAmbienceBlock) from `ambienceUniforms`, which stay the one place
 * the game writes to. Packed by hand in std140 (three.js lays arrays in a block out wrongly):
 * 8 × (lamp xyz, radius), 8 × (lamp colour, -), (ambient rgb, lamp count), (fog colour, fog mode),
 * (fog centre, near), (density, -, -, -).
 */
const BLOCK_FLOATS = MAX_LAMPS * 8 + 16;
const blockData = new Float32Array(BLOCK_FLOATS);
const ambienceBlock = new THREE.UniformsGroup();
ambienceBlock.setName('AvAmbience');
ambienceBlock.add(new THREE.Uniform(blockData));

/** Copies the room's light and fog into the shared block: once a frame, before the room is drawn. */
export function syncAmbienceBlock(): void {
  const u = ambienceUniforms;
  const d = blockData;
  for (let i = 0; i < MAX_LAMPS; i++) {
    const p = u.avLampPos.value[i]!;
    const c = u.avLampColor.value[i]!;
    d[i * 4] = p.x;
    d[i * 4 + 1] = p.y;
    d[i * 4 + 2] = p.z;
    d[i * 4 + 3] = u.avLampRadius.value[i]!;
    const o = MAX_LAMPS * 4 + i * 4;
    d[o] = c.r;
    d[o + 1] = c.g;
    d[o + 2] = c.b;
  }
  const o = MAX_LAMPS * 8;
  d[o] = u.avAmbient.value.r;
  d[o + 1] = u.avAmbient.value.g;
  d[o + 2] = u.avAmbient.value.b;
  d[o + 3] = u.avLampCount.value;
  d[o + 4] = u.avFogColor.value.r;
  d[o + 5] = u.avFogColor.value.g;
  d[o + 6] = u.avFogColor.value.b;
  d[o + 7] = u.avFogMode.value;
  d[o + 8] = u.avFogCenter.value.x;
  d[o + 9] = u.avFogCenter.value.y;
  d[o + 10] = u.avFogCenter.value.z;
  d[o + 11] = u.avFogNear.value;
  d[o + 12] = u.avFogDensity.value;
}
// Filled from the start: a picture drawn before any room (a Матия's snapshot) is in plain light, not black.
syncAmbienceBlock();

/** The functions of light and fog; they read lamps through AV_LAMP_POS/COLOR/RADIUS (plain or block). */
const AMBIENCE_FUNCTIONS = /* glsl */ `
vec3 avLight(vec3 p) {
  vec3 l = avAmbient;
  for (int i = 0; i < AV_MAX_LAMPS; i++) {
    if (i >= avLampCount) break;
    float k = clamp(1.0 - distance(p, AV_LAMP_POS(i)) / AV_LAMP_RADIUS(i), 0.0, 1.0);
    l += AV_LAMP_COLOR(i) * (k * k);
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

/** Declarations and helpers of the fragment side as plain uniforms: the particles' own shader. */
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
#define AV_LAMP_POS(i) avLampPos[i]
#define AV_LAMP_COLOR(i) avLampColor[i]
#define AV_LAMP_RADIUS(i) avLampRadius[i]
${AMBIENCE_FUNCTIONS}`;

/** The same from the shared block (see ambienceBlock): every withAmbience material. */
const AMBIENCE_BLOCK_PARS = /* glsl */ `
#define AV_MAX_LAMPS ${MAX_LAMPS}
layout(std140) uniform AvAmbience {
  vec4 avBlockLamp[AV_MAX_LAMPS];
  vec4 avBlockLampColor[AV_MAX_LAMPS];
  vec4 avBlockAmbient;
  vec4 avBlockFogColor;
  vec4 avBlockFogCenter;
  vec4 avBlockFogDensity;
};
#define avAmbient (avBlockAmbient.rgb)
#define avLampCount int(avBlockAmbient.w + 0.5)
#define avFogColor (avBlockFogColor.rgb)
#define avFogMode int(avBlockFogColor.w + 0.5)
#define avFogCenter (avBlockFogCenter.xyz)
#define avFogNear (avBlockFogCenter.w)
#define avFogDensity (avBlockFogDensity.x)
varying vec3 vAvWorld;
#define AV_LAMP_POS(i) (avBlockLamp[i].xyz)
#define AV_LAMP_COLOR(i) (avBlockLampColor[i].rgb)
#define AV_LAMP_RADIUS(i) (avBlockLamp[i].w)
${AMBIENCE_FUNCTIONS}`;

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
export function withAmbience<M extends THREE.MeshBasicMaterial>(material: M, extra?: (shader: Shader) => void, snow?: SnowKind): M {
  const snowKind = snow ? SNOW_KINDS[snow] : 0;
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
  material.customProgramCacheKey = () => `${realShadowsKey()}|snow${snowKind}|block`;
  // The room's light and fog come from the shared block; only the snow stays a uniform of its own.
  (material as THREE.Material & { uniformsGroups?: THREE.UniformsGroup[] }).uniformsGroups = [ambienceBlock];
  material.onBeforeCompile = (shader, renderer) => {
    extra?.(shader);
    Object.assign(shader.uniforms, { avSnow: ambienceUniforms.avSnow, avUnlit: unlit, avPx: px, avPxRepeat: pxRepeat });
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
      .replace('#include <common>', `#include <common>\n${AMBIENCE_BLOCK_PARS}\nuniform float avUnlit;${real ? `\n${REAL_SHADOW_GLSL}\n${REAL_SHADOW_LIGHT}` : ''}`)
      .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n#define AV_SNOW_KIND ${snowKind}\n${SNOW_GLSL}`)
      .replace(
        '#include <opaque_fragment>',
        `outgoingLight = avSnowOn(outgoingLight, diffuseColor.a);\noutgoingLight *= mix(${real ? 'avLightShadowed' : 'avLight'}(vAvWorld), vec3(1.0), avUnlit);\noutgoingLight = mix(outgoingLight, avFogColor, avFog(vAvWorld));\n#include <opaque_fragment>`,
      );
  };
  return material;
}

/** Whether a material keeps its own brightness in the dark (see `withAmbience`). */
export function setUnlit(material: THREE.Material, on: boolean): void {
  const u = material.userData.avUnlit as { value: number } | undefined;
  if (u) u.value = on ? 1 : 0;
}
