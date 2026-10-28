import * as THREE from 'three';
import { SKY_TILE, type SkyAtlas } from './spaceGenerator';

/** Screen pixels per pixel of the sky that fills a Матия inside a snocube. */
const FILL_PX = 3;
/** The chalk round her, screen pixels. */
const CHALK_PX = 1.6;

interface SkyFillUniforms {
  skOn: { value: number };
  skAtlas: { value: THREE.Texture | null };
  skLayers: { value: number };
  skBase: { value: THREE.Color };
  skOffset: { value: THREE.Vector2 };
  skDrift: { value: THREE.Vector2 };
}

const PARS = /* glsl */ `
#ifdef USE_MAP
uniform float skOn;
uniform sampler2D skAtlas;
uniform float skLayers;
uniform vec3 skBase;
uniform vec2 skOffset;
uniform vec2 skDrift;
#endif
`;

// Inside a snocube her picture is the cube's sky (its layers sliding past as she is carried), and where
// the picture ends within a pixel or two, a line of chalk like the cube's own edges.
const FILL = /* glsl */ `
#ifdef USE_MAP
if (skOn > 0.5 && diffuseColor.a > 0.02) {
  vec2 sp = floor(gl_FragCoord.xy / ${FILL_PX.toFixed(1)});
  vec3 sky = skBase;
  for (int i = 0; i < 6; i++) {
    if (float(i) >= skLayers) break;
    vec2 t = fract(sp / ${SKY_TILE.toFixed(1)} + skOffset + float(i) * 0.37 + skDrift * (0.4 + float(i) * 0.35));
    vec4 c = texture2D(skAtlas, vec2(t.x, (float(i) + t.y) / skLayers));
    sky = mix(sky, c.rgb, c.a);
  }
  vec2 dx = dFdx(vMapUv) * ${CHALK_PX.toFixed(1)};
  vec2 dy = dFdy(vMapUv) * ${CHALK_PX.toFixed(1)};
  float rim = min(min(texture2D(map, vMapUv + dx).a, texture2D(map, vMapUv - dx).a), min(texture2D(map, vMapUv + dy).a, texture2D(map, vMapUv - dy).a));
  diffuseColor.rgb = rim < 0.35 ? vec3(0.88, 0.85, 0.79) : sky;
}
#endif
#include <alphatest_fragment>
`;

/** Lets a Матия part be filled with a snocube's sky (see `setSkyFill`); untouched it draws as before. */
export function withSkyFill<M extends THREE.MeshBasicMaterial>(material: M): M {
  const uniforms: SkyFillUniforms = {
    skOn: { value: 0 },
    skAtlas: { value: null },
    skLayers: { value: 1 },
    skBase: { value: new THREE.Color() },
    skOffset: { value: new THREE.Vector2() },
    skDrift: { value: new THREE.Vector2() },
  };
  material.userData.skyFill = uniforms;
  const before = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${PARS}`).replace('#include <alphatest_fragment>', FILL);
  };
  const key = material.customProgramCacheKey.bind(material);
  material.customProgramCacheKey = () => `${key()}-sky`;
  return material;
}

/** Fills the part with `sky` (a snocube's), drifting by `drift`; null gives it its own picture back. */
export function setSkyFill(material: THREE.MeshBasicMaterial, sky: SkyAtlas | null, offset: number, drift: THREE.Vector2): void {
  const u = material.userData.skyFill as SkyFillUniforms | undefined;
  if (!u) return;
  u.skOn.value = sky ? 1 : 0;
  if (!sky) return;
  u.skAtlas.value = sky.texture;
  u.skLayers.value = sky.layers;
  u.skBase.value.copy(sky.base);
  u.skOffset.value.set(offset, (offset * 7.31) % 1);
  u.skDrift.value.copy(drift);
}
