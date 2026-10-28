import * as THREE from 'three';
import { SKY_PALETTE_WIDTH, SKY_TILE, skyTextures } from './spaceGenerator';

/**
 * Radians of sky per pixel of it at the horizon (about the cubes' pixels from the usual camera);
 * overhead a pixel is twice as big (see skyMap).
 */
export const TEXEL = (Math.PI * 2) / (7 * 256);
/** A shooting star comes this often, s (between the two), and crosses the sky in this long. */
const METEOR_EVERY: readonly [number, number] = [10, 20];
const METEOR_S = 1.1;

const VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

/**
 * Lowerspace's sky, in the pixel style of the snocubes (Not Jam's generator): two nebula noises looked
 * up in the generator's palettes with its Bayer dither, the palettes flowing across the sky in broad
 * patches, veins of light that slowly grow along thin ridges and fade, two layers of pixel stars. The
 * layers drift at their own pace and shift a little as the Матия walks: the near ones more. The sky
 * goes down to the horizon, into the distance, and is gone just under it: the floor stays dark.
 */
const FRAGMENT = /* glsl */ `
uniform sampler2D uNoise;
uniform sampler2D uExtra;
uniform sampler2D uPalette;
uniform float uTime;
uniform vec2 uPlayer;
uniform vec4 uMeteor;
uniform vec2 uMeteorTime;
varying vec3 vDir;

const float TEXEL = ${TEXEL.toFixed(8)};
const float TILE = ${SKY_TILE.toFixed(1)};
const float PAL = ${SKY_PALETTE_WIDTH.toFixed(1)};
// A bit of a shooting star's path glows for about this long after the star flew past it, s; and this
// long after the star is gone the last of its tail is out.
const float TRAIL_S = 0.3;
const float TRAIL_END = 1.0;

float bayer2(vec2 a) {
  a = floor(a);
  return fract(a.x / 2.0 + a.y * a.y * 0.75);
}
float bayer4(vec2 a) {
  return bayer2(0.5 * a) * 0.25 + bayer2(a);
}

vec3 pal(float lum, float theme) {
  float i = floor(clamp(lum, 0.0, 0.999) * PAL);
  return texture2D(uPalette, vec2((i + 0.5) / PAL, (theme + 0.5) / 4.0)).rgb;
}

// The generator's nebula: the noise minus a threshold picks two neighbouring palette colours, the Bayer
// value chooses between them. a is 0 where the noise is under the threshold.
vec4 nebula(float g, float threshold, float theme, float bay) {
  float lum = g - threshold;
  float high = lum + 1.0 / PAL;
  if (high < 0.0) return vec4(0.0);
  vec4 c0 = lum < 0.0 ? vec4(0.0) : vec4(pal(lum, theme), 1.0);
  vec4 c1 = vec4(pal(high, theme), 1.0);
  return lum < bay ? c0 : c1;
}

// How much of its path a shooting star has flown a share of its flight in: fast, a little slower at the end.
float flownAt(float k) {
  return k * (1.4 - 0.4 * k);
}
// The other way round: the share of the flight when it had flown that much of the path.
float flightAt(float s) {
  return (1.4 - sqrt(1.96 - 1.6 * s)) / 0.8;
}
// How bright the star burns a share of its flight in: lights up at once, goes out just before the end.
float burn(float k) {
  return smoothstep(0.0, 0.06, k) * (1.0 - smoothstep(0.82, 1.0, k));
}

// Where a direction lies on the sky's flat map: seen from straight below, the sky laid out round the
// zenith (a stereographic map). No point gathers the pixels in, unlike latitude and longitude, which
// pinch them all into one star overhead; the shapes keep their form everywhere. The horizon is a circle
// of radius 1, and its pixels are as big as before; overhead they are twice as big.
vec2 skyMap(vec3 d) {
  return d.xz / (1.0 + d.y);
}
vec2 skyMapAt(float az, float el) {
  return skyMap(vec3(cos(el) * cos(az), sin(el), cos(el) * sin(az)));
}

void main() {
  vec3 dir = normalize(vDir);
  float el = asin(clamp(dir.y, -1.0, 1.0));
  // The sky's own pixel grid on its map.
  vec2 cell = floor(skyMap(dir) / TEXEL);
  float bay = bayer4(cell);
  vec2 sky = cell / TILE;

  // Which palette where: broad patches, slowly flowing, handing over in steps of the dither.
  float region = texture2D(uExtra, sky * (2.0 / 7.0) + vec2(uTime * 0.0012, uTime * 0.0005)).r;
  float rf = region * 3.0;
  float theme = min(3.0, floor(rf) + (fract(rf) > bay ? 1.0 : 0.0));

  // Far gas, near gas: each drifts and follows the walk at its own depth.
  vec2 far = sky + vec2(uTime * 0.0008, 0.0) + uPlayer / 2400.0;
  vec2 near = sky * (8.0 / 7.0) + vec2(uTime * 0.0022, uTime * 0.0004) + uPlayer / 700.0;
  vec4 nf = texture2D(uNoise, far);
  vec4 nn = texture2D(uNoise, near);

  vec3 col = vec3(0.0);
  vec4 a = nebula(nf.r, 0.32, theme, bay);
  col = mix(col, a.rgb * 0.22, a.a * 0.85);
  vec4 b = nebula(nn.g, 0.5, theme, bay);
  col = mix(col, b.rgb * 0.24, b.a * 0.7);

  // Veins: along the ridges they creep out from where they start, glow, then fade, and grow again elsewhere.
  // Faint, the sky shows through them.
  float grow = fract(uTime / 55.0 + region * 1.7);
  float reach = smoothstep(0.0, 0.75, grow) * (1.0 - smoothstep(0.86, 1.0, grow));
  if (nn.b > 0.82 + (bay - 0.5) * 0.1 && nn.a < reach * 1.05) {
    col = mix(col, pal(0.72 + nn.b * 0.27, theme) * 0.38, 0.4);
  }

  // Stars: a far layer and a near one, the generator's flicker on some.
  float sf = texture2D(uExtra, far * (9.0 / 7.0) + 0.37).g;
  float sn = texture2D(uExtra, near * 0.75 + 0.71).g;
  float flick = 1.0 - 0.16 * (0.5 + 0.5 * sin(6.2831853 * 1.12 * (uTime + region * 2.0)));
  col = mix(col, vec3(0.9), sf * 0.45 * flick);
  col = mix(col, vec3(1.0), sn * 0.7);

  // A shooting star: the star itself one bright white pixel with a small cross round it. The tail is
  // the afterglow of its path: each pixel it flew past lights up and dies out from that moment, so the
  // tail stretches out behind it along the way it falls, thick and white next to it, thin and cold
  // further back, and goes out pixel by pixel in the dither. When the star is gone the rest burns out.
  float elapsed = uTime - uMeteorTime.x;
  float flight = uMeteorTime.y;
  if (elapsed > 0.0 && elapsed < flight + TRAIL_END) {
    // Its path on the sky's map, in sky pixels (short enough to take as straight).
    vec2 from = skyMapAt(uMeteor.x, uMeteor.y) / TEXEL;
    vec2 to = skyMapAt(uMeteor.x + uMeteor.z * flight, uMeteor.y + uMeteor.w * flight) / TEXEL;
    vec2 way = normalize(to - from);
    float pathPx = length(to - from);
    // This pixel's middle from where the star set off, in sky pixels; along its way and off to the side.
    vec2 rel = cell + 0.5 - from;
    float along = dot(rel, way);
    float side = abs(dot(rel, vec2(-way.y, way.x)));
    float k = elapsed / flight;
    float headPx = pathPx * flownAt(min(k, 1.0));
    vec2 h = abs(rel - way * headPx);
    float star = k < 1.0 && max(h.x, h.y) < 0.5 ? 1.0 : k < 1.0 && min(h.x, h.y) < 0.5 && max(h.x, h.y) < 1.5 ? 0.7 : 0.0;
    star *= burn(k);
    float glow = 0.0;
    if (along > 0.0 && along < headPx && side < 1.2) {
      float passed = flightAt(along / pathPx);
      glow = exp(-(elapsed - passed * flight) / TRAIL_S) * burn(passed);
      // Two pixels wide right behind the star, one further back.
      if (side > 0.55 + 0.55 * glow || glow <= bay) glow = 0.0;
    }
    vec3 tail = mix(vec3(0.72, 0.8, 1.0), vec3(1.0), glow) * (0.35 + 0.5 * glow);
    col = glow > 0.0 ? max(col, tail) : col;
    col = mix(col, vec3(1.0), star);
  }

  // It goes down to the horizon, far away, and just under it is gone in a few dither steps: no sky on the floor.
  float shown = smoothstep(-0.09, 0.0, el);
  if (shown <= bay) col = vec3(0.0);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/** Lowerspace's sky round the camera, and its shooting stars. */
export class SkyDome {
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private nextMeteor = 0;
  private readonly forward = new THREE.Vector3();

  constructor() {
    const t = skyTextures();
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(150, 48, 24),
      new THREE.ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: {
          uNoise: { value: t.noise },
          uExtra: { value: t.extra },
          uPalette: { value: t.palette },
          uTime: { value: 0 },
          uPlayer: { value: new THREE.Vector2() },
          uMeteor: { value: new THREE.Vector4() },
          uMeteorTime: { value: new THREE.Vector2(-100, METEOR_S) },
        },
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
      }),
    );
    // Behind everything: drawn first, and it never hides a thing.
    this.mesh.renderOrder = -100;
    this.mesh.frustumCulled = false;
  }

  update(time: number, camera: THREE.Camera, player: { x: number; z: number }): void {
    this.mesh.position.copy(camera.position);
    const u = this.mesh.material.uniforms;
    u.uTime!.value = time;
    (u.uPlayer!.value as THREE.Vector2).set(player.x, player.z);
    if (!this.nextMeteor) this.nextMeteor = time + 3 + Math.random() * 6;
    if (time >= this.nextMeteor) {
      this.nextMeteor = time + METEOR_EVERY[0] + Math.random() * (METEOR_EVERY[1] - METEOR_EVERY[0]);
      this.launch(time, camera);
    }
  }

  /** A shooting star in the part of the sky the camera sees, falling slantwise. */
  private launch(time: number, camera: THREE.Camera): void {
    camera.getWorldDirection(this.forward);
    const yaw = Math.atan2(this.forward.z, this.forward.x);
    const look = Math.asin(THREE.MathUtils.clamp(this.forward.y, -1, 1));
    const lo = Math.max(look - 0.15, -0.45);
    const hi = Math.min(look + 0.25, 0.6);
    const el = lo + Math.random() * Math.max(0.05, hi - lo);
    const az = yaw + (Math.random() - 0.5) * 0.7;
    const side = Math.random() < 0.5 ? -1 : 1;
    const u = this.mesh.material.uniforms;
    (u.uMeteor!.value as THREE.Vector4).set(az, el, side * (0.22 + Math.random() * 0.12), -(0.08 + Math.random() * 0.08));
    (u.uMeteorTime!.value as THREE.Vector2).set(time, METEOR_S);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
