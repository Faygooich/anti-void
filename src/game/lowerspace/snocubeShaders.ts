/**
 * The outline of a snocube: chalk that boils (its inside is in snocubeSky.ts).
 */

/**
 * The chalk outline: each of the twelve edges is a ribbon turned to the screen, a little past the
 * corners, its width and wobble redrawn several times a second like a hand drawing it again.
 */
export const EDGE_VERTEX = /* glsl */ `
attribute vec3 aA;
attribute vec3 aB;
attribute float aT;
attribute float aSide;
attribute float aEdge;
uniform vec3 uSize;
uniform float uFrame;
uniform float uSeed;
uniform vec2 uResolution;
uniform float uWidth;
varying float vSide;
varying float vAlong;
varying float vEdge;

float h1(float n) {
  return fract(sin(n * 12.9898 + uSeed * 78.233) * 43758.5453);
}

void main() {
  float seg = floor(aT * 6.0 + 0.5);
  float key = aEdge * 13.0 + seg * 1.7 + uFrame * 5.3;
  // A wobble off the edge, in metres (bigger cubes are drawn with a bigger hand, but not much).
  vec3 wob = (vec3(h1(key), h1(key + 3.1), h1(key + 7.7)) - 0.5) * (0.035 + 0.004 * max(uSize.x, max(uSize.y, uSize.z)));
  vec3 local = mix(aA, aB, aT) + wob / uSize;
  vec4 a = projectionMatrix * modelViewMatrix * vec4(aA, 1.0);
  vec4 b = projectionMatrix * modelViewMatrix * vec4(aB, 1.0);
  vec4 view = modelViewMatrix * vec4(local, 1.0);
  // Drawn a hair in front of the faces it outlines.
  view.xyz *= 0.997;
  vec4 clip = projectionMatrix * view;
  vec2 dir = normalize(b.xy / max(b.w, 1e-4) * uResolution - a.xy / max(a.w, 1e-4) * uResolution + vec2(1e-5));
  vec2 perp = vec2(-dir.y, dir.x);
  // Uneven pressure along the stroke, thinning to nothing at its ends.
  float ends = smoothstep(-0.08, 0.04, aT) * (1.0 - smoothstep(0.96, 1.08, aT));
  float width = uWidth * (0.55 + 0.9 * h1(key + 11.0)) * (0.35 + 0.65 * ends);
  clip.xy += perp * aSide * width / uResolution * clip.w;
  vSide = aSide;
  vAlong = aT * length(aB * uSize - aA * uSize);
  vEdge = aEdge;
  gl_Position = clip;
}`;

export const EDGE_FRAGMENT = /* glsl */ `
uniform float uFrame;
uniform float uAlpha;
uniform float uSeed;
varying float vSide;
varying float vAlong;
varying float vEdge;

float h1(float n) {
  return fract(sin(n * 12.9898 + uSeed * 78.233) * 43758.5453);
}

void main() {
  float across = 1.0 - smoothstep(0.55, 1.0, abs(vSide));
  // Dry chalk: the stroke breaks up in places along its length.
  float grain = h1(floor(vAlong * 9.0) + vEdge * 31.0 + uFrame * 3.0);
  float a = across * (grain < 0.12 ? 0.25 : 0.88) * uAlpha;
  if (a < 0.02) discard;
  gl_FragColor = vec4(0.88, 0.85, 0.79, a);
  #include <colorspace_fragment>
}`;
