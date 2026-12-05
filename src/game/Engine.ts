import * as THREE from 'three';
import { CAMERA, RENDER } from '../config/render';
import { frameInterval } from './frameRate';
import { ROOM_MASK_GLSL, roomMask } from './room/roomMask';
import { sampleHudTone } from './hudTone';
import { Store } from '../utils/emitter';
import { depthStencilTexture, softDepth } from './ambience/softParticles';
import { syncAmbienceBlock } from './ambience/lightingChunk';
import { BeautyPass, type BeautyOptions } from './beauty';
import { autoQualityScale, COVERED_FPS, FROZEN_FPS, graphics, graphicsPref, roomFps, screenCovered, SHARPNESS, textureLimits } from './graphics';

export type Updater = (dt: number, time: number) => void;

/**
 * Full-screen pass that snaps the rendered picture to a grid of blocks centred on the screen, and
 * lays the room's vignette and one-off flashes over it.
 */
const MOSAIC_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

/**
 * Out in the void: a dense dark fog round the Матия. Each pixel is put back into the world from the depth
 * buffer; near her it is clear, further off the dark closes in (`voidFog`: clear radius and the depth of
 * the fade, metres), and the colour drains. What is inside the room (over its floor plan, see roomMask, and
 * below `voidRoom.y`, its height) keeps its own light (`voidRoomLight` of it), like a lit place far off
 * while it is dark here.
 */
const VOID_GLSL = /* glsl */ `
${ROOM_MASK_GLSL}
uniform sampler2D tDepth;
uniform mat4 voidProjInv;
uniform mat4 voidCamWorld;
uniform float darken;
uniform float saturation;
uniform vec3 voidCentre;
uniform vec2 voidFog;
uniform vec3 voidRoom;
uniform float voidRoomLight;
uniform float voidWarp;
uniform float voidSeed;
uniform vec2 voidBody;
// Only this part of the screen breaks (x0, y0, x1, y1), and with voidSky only where nothing is drawn (the sky).
uniform vec4 voidRect;
uniform float voidSky;
float voidHash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
// «Далёкие земли»: some columns of the picture smear into long vertical streaks, some bands slide sideways;
// voidSeed changes in jerks, so the breakage jumps rather than flows.
vec2 voidBend(vec2 uv) {
  if (voidWarp <= 0.0) return uv;
  float col = floor(uv.x * 48.0);
  if (voidHash(vec2(col, voidSeed)) < voidWarp * 0.55) {
    float steps = max(2.0, mix(24.0, 2.0, voidHash(vec2(col + 7.0, voidSeed)) * voidWarp));
    uv.y = (floor(uv.y * steps) + 0.5) / steps;
  }
  float band = floor(uv.y * 30.0);
  if (voidHash(vec2(band, voidSeed + 3.1)) < voidWarp * 0.35) uv.x += (voidHash(vec2(band, voidSeed + 9.7)) - 0.5) * 0.12 * voidWarp;
  return clamp(uv, 0.0, 1.0);
}
vec3 voidWorld(vec2 uv, float depth) {
  vec4 v = voidProjInv * vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  return (voidCamWorld * vec4(v.xyz / v.w, 1.0)).xyz;
}
// The Матия herself is never torn: what is drawn within her body's reach (voidBody: radius, half height) stays.
bool voidOnBody(vec2 uv) {
  float depth = texture2D(tDepth, uv).x;
  if (depth >= 1.0) return false;
  vec3 w = voidWorld(uv, depth);
  return length(w.xz - voidCentre.xz) < voidBody.x && abs(w.y - voidCentre.y) < voidBody.y;
}
vec3 voidShade(vec3 color, vec2 uv, float depth) {
  if (darken <= 0.0 && saturation >= 1.0) return color;
  float k = 1.0;
  float room = 0.0;
  // The sky (nothing drawn) is the void itself: fully dark.
  if (depth < 1.0) {
    vec3 w = voidWorld(uv, depth);
    k = smoothstep(voidFog.x, voidFog.x + voidFog.y, distance(w, voidCentre));
    // Over the room's floor plan (its walls just inside, 5 cm either way), from the floor to the ceiling.
    bool high = w.y >= -0.05 && w.y <= voidRoom.y + 0.05;
    bool over = false;
    for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) over = over || avOnFloor(w.xz + vec2(float(i), float(j)) * 0.05);
    room = high && over ? voidRoomLight : 0.0;
  }
  color = mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, mix(saturation, 1.0, room));
  // As the eye sees it: 0.5 looks half as bright.
  return color * pow(1.0 - darken * k * (1.0 - room), 2.2);
}`;

const MOSAIC_FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 resolution;
uniform float block;
uniform vec3 washColor;
uniform float wash;
uniform float vignette;
uniform vec3 flashColor;
uniform float flash;
uniform float keepAlpha;
uniform vec3 ripple;
${VOID_GLSL}
varying vec2 vUv;
// A ring running out from ripple.xy (0..1 of the screen) as ripple.z goes 0 → 1: under it the picture
// wobbles in and out, in steps of 2 px, weaker as it spreads (into a snocube and out of it).
vec2 rippled(vec2 uv) {
  if (ripple.z < 0.0 || ripple.z >= 1.0) return uv;
  vec2 aspect = vec2(resolution.x / resolution.y, 1.0);
  vec2 d = (uv - ripple.xy) * aspect;
  float r = length(d);
  float front = ripple.z * 1.4;
  float band = 0.09;
  float across = (r - front) / band;
  if (abs(across) > 1.0 || r < 1e-4) return uv;
  float push = sin(across * 3.14159) * (1.0 - abs(across)) * 0.03 * (1.0 - ripple.z);
  vec2 moved = uv + (d / r) * push / aspect;
  return (floor(moved * resolution / 2.0) + 0.5) * 2.0 / resolution;
}
void main() {
  vec2 base = rippled(vUv);
  vec2 bent = voidBend(base);
  if (voidWarp > 0.0 && (voidOnBody(base) || voidOnBody(bent))) bent = base;
  if (voidWarp > 0.0 && (any(lessThan(base, voidRect.xy)) || any(greaterThan(base, voidRect.zw)))) bent = base;
  if (voidWarp > 0.0 && voidSky > 0.5 && (texture2D(tDepth, base).x < 1.0 || texture2D(tDepth, bent).x < 1.0)) bent = base;
  vec2 p = bent * resolution;
  vec2 centre = resolution * 0.5;
  // Every pixel of a block takes the colour at the block's middle.
  vec2 q = (floor((p - centre) / block) + 0.5) * block + centre;
  q = clamp(q, vec2(0.5), resolution - 0.5);
  vec4 texel = texture2D(tScene, q / resolution);
  vec3 color = voidShade(texel.rgb, vUv, texture2D(tDepth, q / resolution).x);
  vec2 e = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  color *= 1.0 - vignette * smoothstep(0.25, 0.95, length(e) * 1.25);
  color = mix(color, flashColor, flash);
  // A see-through layer keeps its alpha: an opaque pass would paint the page under it black.
  gl_FragColor = vec4(mix(color, washColor, wash), mix(1.0, texel.a, keepAlpha));
  #include <colorspace_fragment>
}`;

/**
 * «Сглаживание» with nothing else on the picture: the multisampled frame, already in the screen's
 * colours (see Engine.createSmooth), is copied to the screen as it is (a see-through layer keeping its alpha).
 */
const COPY_FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform float keepAlpha;
varying vec2 vUv;
void main() {
  vec4 texel = texture2D(tScene, vUv);
  gl_FragColor = vec4(texel.rgb, mix(1.0, texel.a, keepAlpha));
}`;

/**
 * «Авто-качество»: frames are counted over each second. Below `slow` of the cap for `lowSeconds`
 * seconds in a row the sharpness drops a `step`; at `fast` of the cap for `waitSeconds` it comes back
 * a step. A step up that brings the slowness back at once doubles the wait (up to `maxWaitSeconds`).
 */
const AUTO = { slow: 0.75, fast: 0.92, lowSeconds: 3, waitSeconds: 10, maxWaitSeconds: 80, step: 0.1, bounceMs: 5000 } as const;

/**
 * The same vignette and flash for one tile of a screenshot: `offset` and `size` place the tile in
 * the whole picture (bottom-up, as GL counts), so the darkening follows the whole frame.
 */
const CAPTURE_FRAGMENT = /* glsl */ `
uniform sampler2D tScene;
uniform vec2 full;
uniform vec2 offset;
uniform vec2 size;
uniform float vignette;
uniform vec3 flashColor;
uniform float flash;
${VOID_GLSL}
varying vec2 vUv;
void main() {
  vec2 uv = (offset + vUv * size) / full;
  // Each tile has its own slice of the camera, so the world is put back from the tile's own corner.
  vec3 color = voidShade(texture2D(tScene, vUv).rgb, vUv, texture2D(tDepth, vUv).x);
  vec2 e = (uv - 0.5) * vec2(full.x / full.y, 1.0);
  color *= 1.0 - vignette * smoothstep(0.25, 0.95, length(e) * 1.25);
  color = mix(color, flashColor, flash);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

/** Side of one screenshot tile, px: small enough for a phone's GPU memory, even multisampled. */
const CAPTURE_TILE = 1024;
/** Drawn round each tile when effects reach over its edges (glow, shade, blur), then cut away (px). */
const CAPTURE_MARGIN = 96;

/** The void's uniforms (VOID_GLSL) at rest; the depth texture is added by each pass. */
const voidUniforms = () => ({
  ...roomMask,
  darken: { value: 0 },
  saturation: { value: 1 },
  voidCentre: { value: new THREE.Vector3() },
  voidFog: { value: new THREE.Vector2(0, 1) },
  voidRoom: { value: new THREE.Vector3() },
  voidRoomLight: { value: 1 },
  voidWarp: { value: 0 },
  voidSeed: { value: 0 },
  voidBody: { value: new THREE.Vector2() },
  voidRect: { value: new THREE.Vector4(0, 0, 1, 1) },
  voidSky: { value: 0 },
  voidProjInv: { value: new THREE.Matrix4() },
  voidCamWorld: { value: new THREE.Matrix4() },
});

interface MosaicPass {
  target: THREE.WebGLRenderTarget;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  material: THREE.ShaderMaterial;
}

/** «Сглаживание» with nothing else on the picture (see Engine.createSmooth). */
type SmoothPass = MosaicPass;

/**
 * Owns the WebGL renderer, the scene, the camera and the requestAnimationFrame loop. Everything
 * else plugs in as an updater; nothing else calls requestAnimationFrame.
 */
export class Engine {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  private updaters: Updater[] = [];
  private frame = 0;
  private last = 0;
  /** The frame-rate cap's clock: when the last capped frame was due, ms. */
  private pace = 0;
  private time = 0;
  private running = false;
  private resizeObserver: ResizeObserver;
  /** Mosaic block size in CSS pixels (1 = sharp) and how far the picture melts into the background. */
  mosaic = 1;
  wash = 0;
  /**
   * The room's darkening towards the screen's edges, and a flash of colour over everything (0..1).
   * The vignette is not drawn here but by a layer over the canvas (`vignetteShown`, the game's
   * VignetteOverlay): the same look without a second full-screen pass for the whole visit. Only a
   * screenshot (capture) still draws it itself.
   */
  vignette = 0;
  /** The vignette the overlay should show now, rounded so it changes seldom. */
  readonly vignetteShown = new Store<number>(0);
  flash = 0;
  /**
   * Out in the void (see VOID_GLSL): how dark it gets as the eye sees it (0..1), how much colour is left,
   * where the Матия is (the fog's middle), the fog's clear radius and fade (m), the room's box (half width,
   * height, half depth), how much of its own light the room keeps, how broken the picture is (warp, with
   * the seed of its current jerk) and the reach of the Матия's body that the breakage leaves whole (radius, half height);
   * the breakage may be kept to a piece of the screen (rect: x0, y0, x1, y1 of 0..1, bottom-up) and to the sky alone.
   */
  readonly voidFx = { dark: 0, saturation: 1, centre: new THREE.Vector3(), clear: 0, soft: 1, room: new THREE.Vector3(), roomLight: 1, warp: 0, seed: 0, body: new THREE.Vector2(), rect: new THREE.Vector4(0, 0, 1, 1), sky: false };
  readonly flashColor = new THREE.Color(1, 1, 1);
  private post: MosaicPass | null = null;
  private smooth: SmoothPass | null = null;
  /** When the post pass was last needed (performance.now, ms); it is kept a while after that. */
  private postUsedAt = 0;
  private readonly bufferSize = new THREE.Vector2();
  /** «Авто-качество»'s count: its share of the sharpness now, frames this second, slow/good seconds in a row. */
  private readonly auto = { scale: 1, frames: 0, since: 0, slow: 0, good: 0, wait: AUTO.waitSeconds as number, raisedAt: -Infinity };
  private readonly unsubscribeGraphics: () => void;
  /** «Показывать FPS»: frames drawn since `since` (ms), handed to `roomFps` twice a second. Only the room's Engine counts. */
  private readonly fpsCount: { frames: number; since: number } | null;

  /** `transparent`: the page shows through wherever nothing is drawn (a layer over the page). */
  private readonly transparent: boolean;
  /** «Мягкие частицы» can work here (see the constructor). */
  private readonly canSoft: boolean;
  /** The target whose depth the next frame's particles may read, and the size it was drawn at. */
  private softFrom: THREE.WebGLRenderTarget | null = null;
  private readonly softSize = new THREE.Vector2();
  /** «Затенение в щелях», «Свечение ламп», «Лучи от ламп» (and the screenshot's «Размытие»): made when first on. */
  private beauty: BeautyPass | null = null;

  constructor(
    readonly canvas: HTMLCanvasElement,
    opts: { transparent?: boolean; countFps?: boolean } = {},
  ) {
    this.transparent = !!opts.transparent;
    this.fpsCount = opts.countFps ? { frames: 0, since: performance.now() } : null;
    // No antialias of the canvas itself: «Сглаживание» multisamples in the post pass instead, so it
    // can be turned on and off without making a new WebGL context.
    // A stencil: «Тени от ламп» mark where a shadow is drawn so overlapping parts do not darken twice.
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: !!opts.transparent, stencil: true, powerPreference: 'high-performance' });
    // «Мягкие частицы» read the depth of a multisampled target while drawing into it; where the
    // browser multisamples straight into the texture that would be a feedback loop, so not there.
    this.canSoft = !this.transparent && !this.renderer.extensions.has('WEBGL_multisampled_render_to_texture');
    // Матии that dive into the floor are clipped at floor level (see SpriteCharacterRenderer).
    this.renderer.localClippingEnabled = true;
    this.renderer.setPixelRatio(this.pixelRatio());
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(RENDER.background, opts.transparent ? 0 : 1);
    this.scene.background = opts.transparent ? null : new THREE.Color(RENDER.background);

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);

    // No lights: the room and every sprite are unlit, so white stays white.

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.resize();
    // «Чёткость» and «Авто-качество» change the buffer at once; «Сглаживание» is read every frame.
    this.unsubscribeGraphics = graphics.subscribe(() => {
      // Off: back to the chosen sharpness. A lower sharpness chosen: what auto took off never goes below the least.
      if (!graphicsPref('autoQuality')) this.setAutoScale(1);
      else this.setAutoScale(Math.max(this.auto.scale, this.autoFloor()));
      this.resize();
    });
  }

  /** The screen's own pixel ratio (capped), times «Чёткость», times what «Авто-качество» took off. */
  private pixelRatio(): number {
    return Math.min(window.devicePixelRatio || 1, RENDER.maxPixelRatio) * graphicsPref('sharpness') * this.auto.scale;
  }

  private setAutoScale(scale: number): void {
    if (scale === this.auto.scale) return;
    this.auto.scale = scale;
    autoQualityScale.set(scale);
    this.resize();
  }

  /** Once per frame of the loop: a frame held on screen (a lag) is not a frame drawn. */
  private countFps(now: number): void {
    const c = this.fpsCount;
    if (!c) return;
    if (!this.hold) c.frames++;
    const span = now - c.since;
    if (span < 500) return;
    roomFps.set(Math.round((c.frames * 1000) / span));
    c.frames = 0;
    c.since = now;
  }

  /** The least share «Авто-качество» may leave of the chosen sharpness: never below «Чёткость»'s minimum. */
  private autoFloor(): number {
    return Math.min(1, SHARPNESS.min / graphicsPref('sharpness'));
  }

  /** «Авто-качество», once per drawn frame: see AUTO. */
  private tuneAuto(now: number): void {
    const a = this.auto;
    if (!graphicsPref('autoQuality')) return;
    a.frames++;
    const span = now - a.since;
    if (span < 1000) return;
    const fps = (a.frames * 1000) / span;
    a.frames = 0;
    a.since = now;
    // A second much longer than a second: the tab was hidden or the loop held, not a slow device.
    // Under a window the room is held at COVERED_FPS on purpose: that is not slowness.
    if (span > 1500 || screenCovered.get() > 0) {
      a.slow = a.good = 0;
      return;
    }
    const interval = frameInterval();
    const cap = interval > 0 ? 1000 / interval : 60;
    if (fps < cap * AUTO.slow) {
      a.good = 0;
      if (++a.slow < AUTO.lowSeconds) return;
      a.slow = 0;
      const floor = this.autoFloor();
      if (a.scale <= floor) return;
      if (now - a.raisedAt < AUTO.bounceMs) a.wait = Math.min(AUTO.maxWaitSeconds, a.wait * 2);
      this.setAutoScale(Math.max(floor, Number((a.scale - AUTO.step).toFixed(2))));
    } else {
      a.slow = 0;
      if (a.scale >= 1 || fps < cap * AUTO.fast || ++a.good < a.wait) return;
      a.good = 0;
      a.raisedAt = now;
      this.setAutoScale(Math.min(1, Number((a.scale + AUTO.step).toFixed(2))));
    }
  }

  get maxAnisotropy(): number {
    // «Качество текстур» (read when a room's pictures are made: from the next room).
    return Math.min(RENDER.anisotropy, textureLimits().anisotropy, this.renderer.capabilities.getMaxAnisotropy());
  }

  add(updater: Updater): () => void {
    this.updaters.push(updater);
    return () => {
      this.updaters = this.updaters.filter((u) => u !== updater);
    };
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = this.pace = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.frame = requestAnimationFrame(loop);
      // Under a cap, skip animation frames until the next one is due; the clock advances in whole
      // intervals (never past now), so 144 Hz averages out to the cap and 60 Hz under 60 draws every frame.
      // A window over the picture: drawn seldom (the battery), at full rate once it is closed. Frozen: seldomer still.
      let interval = screenCovered.get() > 0 ? Math.max(frameInterval(), 1000 / COVERED_FPS) : frameInterval();
      if (this.frozen) interval = Math.max(interval, 1000 / FROZEN_FPS);
      if (interval > 0) {
        const since = now - this.pace;
        if (since < interval - RENDER.frameSlackMs) return;
        this.pace = Math.min(now, this.pace + Math.max(1, Math.floor((since + RENDER.frameSlackMs) / interval)) * interval);
      } else this.pace = now;
      // Clamp: after a background tab the first frame must not teleport everything.
      // Frozen, time stands: everything keeps its pose, only the picture is drawn again.
      const dt = this.frozen ? 0 : Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.time += dt;
      for (const u of this.updaters) u(dt, this.time);
      this.draw();
      if (!this.transparent) sampleHudTone(this.renderer.domElement, this.vignette, this.renderer);
      this.tuneAuto(now);
      this.countFps(now);
    };
    this.frame = requestAnimationFrame(loop);
  }

  /** The picture hangs: nothing is drawn, the last frame stays on screen while the world goes on (a lag). */
  hold = false;

  /**
   * Time stands still: updaters get dt 0 (nothing moves) and the picture is drawn only FROZEN_FPS
   * times a second, so pictures still loading show up («Живая Матия на главной» off).
   */
  frozen = false;

  /** A ring of ripple over the picture: where it starts (0..1 of the screen, from the bottom), when (ms) and for how long. */
  private readonly rippleAt = new THREE.Vector2(0.5, 0.5);
  private rippleStart = -Infinity;
  private rippleMs = 600;

  /** Sends a ring of ripple over the picture from (x, y), 0..1 of the screen counted from its bottom left. */
  startRipple(x: number, y: number, seconds: number): void {
    this.rippleAt.set(x, y);
    this.rippleStart = performance.now();
    this.rippleMs = seconds * 1000;
  }

  private draw(): void {
    if (this.hold) return;
    syncAmbienceBlock();
    // A see-through layer stays sharp at mosaic 1: on a phone (pixel ratio 2) the pass would
    // otherwise run every frame for nothing.
    const block = this.transparent && this.mosaic <= 1 ? 1 : Math.max(1, Math.round(this.mosaic * this.renderer.getPixelRatio()));
    const now = performance.now();
    const ripple = (now - this.rippleStart) / this.rippleMs;
    const rippling = ripple >= 0 && ripple < 1;
    const shown = Math.round(Math.min(1, Math.max(0, this.vignette)) * 200) / 200;
    if (shown !== this.vignetteShown.get()) this.vignetteShown.set(shown);
    const effects = rippling || block > 1 || this.wash > 0 || this.flash > 0.001 || this.voidFx.dark > 0.001 || this.voidFx.saturation < 0.999 || this.voidFx.warp > 0;
    const soft = this.canSoft && graphicsPref('softParticles');
    const beauty = this.beautyNow();
    if (!effects) {
      // Flashes come in bursts: the pass waits a while before it is let go.
      if (this.post && now - this.postUsedAt > RENDER.postKeepMs) this.disposePost();
      if (!graphicsPref('antialias') && !soft && !beauty) {
        if (this.smooth) this.disposeSmooth();
        this.softDepthFrom(null);
        this.renderer.render(this.scene, this.camera);
        return;
      }
      // «Сглаживание»: drawn multisampled, then copied to the screen as it is. «Мягкие частицы» need
      // the same target (with a depth picture) even without it.
      // The effects of «Красота» read the frame's depth too.
      const withDepth = soft || !!beauty;
      if (this.smooth && !!this.smooth.target.depthTexture !== withDepth) this.disposeSmooth();
      const pass = (this.smooth ??= this.createSmooth(withDepth));
      const size = this.renderer.getDrawingBufferSize(this.bufferSize);
      if (pass.target.width !== size.x || pass.target.height !== size.y) pass.target.setSize(size.x, size.y);
      this.softDepthFrom(soft ? pass.target : null);
      this.renderer.setRenderTarget(pass.target);
      this.renderer.render(this.scene, this.camera);
      if (beauty) {
        (this.beauty ??= new BeautyPass(this.renderer)).render(pass.target, this.camera, beauty, null, true, this.transparent);
        this.renderer.setRenderTarget(null);
        return;
      }
      this.renderer.setRenderTarget(null);
      this.renderer.render(pass.scene, pass.camera);
      return;
    }
    this.postUsedAt = now;
    const post = (this.post ??= this.createPost());
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    if (post.target.width !== size.x || post.target.height !== size.y) post.target.setSize(size.x, size.y);
    this.softDepthFrom(soft ? post.target : null);
    this.renderer.setRenderTarget(post.target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    const u = post.material.uniforms;
    (u.resolution!.value as THREE.Vector2).copy(size);
    u.block!.value = block;
    u.wash!.value = Math.min(1, this.wash);
    // The overlay draws the vignette (see `vignette`).
    u.vignette!.value = 0;
    u.flash!.value = Math.min(1, this.flash);
    this.applyVoid(u);
    (u.ripple!.value as THREE.Vector3).set(this.rippleAt.x, this.rippleAt.y, rippling ? ripple : -1);
    (u.flashColor!.value as THREE.Color).copy(this.flashColor);
    this.renderer.render(post.scene, post.camera);
  }

  /** The effects of «Красота» on now (null: none). The room's own picture only, never a see-through layer. */
  private beautyNow(): BeautyOptions | null {
    if (this.transparent) return null;
    const o = { ssao: graphicsPref('ssao'), bloom: graphicsPref('bloom'), rays: graphicsPref('rays') };
    return o.ssao || o.bloom || o.rays ? o : null;
  }

  /**
   * «Мягкие частицы»: the particles of the frame about to be drawn into `target` read the depth it
   * was left with by the frame before, when that frame was drawn there at this size (else hard, once).
   * null: hard particles (drawn straight to the screen, no depth to read).
   */
  private softDepthFrom(target: THREE.WebGLRenderTarget | null): void {
    const u = softDepth;
    const ready = !!target?.depthTexture && this.softFrom === target && this.softSize.x === target.width && this.softSize.y === target.height;
    u.avSoftOn.value = ready ? 1 : 0;
    if (target) {
      u.avSoftDepth.value = target.depthTexture;
      u.avSoftSize.value.set(target.width, target.height);
      u.avSoftNear.value = this.camera.near;
      u.avSoftFar.value = this.camera.far;
      this.softSize.set(target.width, target.height);
    }
    this.softFrom = target;
  }

  private createPost(): MosaicPass {
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    // Multisampled: a vignette may keep this pass on for a whole visit, and edges must stay smooth.
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, samples: 4, stencilBuffer: true, depthTexture: depthStencilTexture(size.x, size.y) });
    // The stencil is only for drawing (lamp shadows); copying it out is slow on some systems.
    target.resolveStencilBuffer = false;
    // sRGB storage keeps the 8-bit picture free of banding; sampling decodes it back to linear.
    target.texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.ShaderMaterial({
      vertexShader: MOSAIC_VERTEX,
      fragmentShader: MOSAIC_FRAGMENT,
      uniforms: {
        tScene: { value: target.texture },
        resolution: { value: new THREE.Vector2(size.x, size.y) },
        block: { value: 1 },
        washColor: { value: new THREE.Color(RENDER.background) },
        wash: { value: 0 },
        vignette: { value: 0 },
        flashColor: { value: new THREE.Color(1, 1, 1) },
        flash: { value: 0 },
        tDepth: { value: target.depthTexture },
        ...voidUniforms(),
        keepAlpha: { value: this.transparent ? 1 : 0 },
        ripple: { value: new THREE.Vector3(0.5, 0.5, -1) },
      },
      depthTest: false,
      depthWrite: false,
    });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    return { target, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), material };
  }

  private disposePost(): void {
    const post = this.post;
    if (!post) return;
    this.post = null;
    if (this.softFrom === post.target) this.softFrom = null;
    post.target.depthTexture?.dispose();
    post.target.dispose();
    post.material.dispose();
    post.scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  }

  /**
   * The «Сглаживание» target. It must look exactly like drawing straight to the screen did (the
   * canvas's own antialias), see-through edges included: so the colour is written already sRGB-encoded
   * into plain 8-bit storage and blended there, as on the screen, not blended in linear light as in an
   * sRGB target. three.js does just that for an XR target (shader encodes, storage RGBA8), hence the flag.
   */
  private createSmooth(withDepth: boolean): SmoothPass {
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, samples: 4, stencilBuffer: true, depthTexture: withDepth ? depthStencilTexture(size.x, size.y) : null });
    target.resolveStencilBuffer = false;
    target.texture.colorSpace = THREE.SRGBColorSpace;
    target.texture.internalFormat = 'RGBA8';
    (target as THREE.WebGLRenderTarget & { isXRRenderTarget: boolean }).isXRRenderTarget = true;
    const material = new THREE.ShaderMaterial({
      vertexShader: MOSAIC_VERTEX,
      fragmentShader: COPY_FRAGMENT,
      uniforms: { tScene: { value: target.texture }, keepAlpha: { value: this.transparent ? 1 : 0 } },
      depthTest: false,
      depthWrite: false,
    });
    const scene = new THREE.Scene();
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    return { target, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), material };
  }

  private disposeSmooth(): void {
    const pass = this.smooth;
    if (!pass) return;
    this.smooth = null;
    if (this.softFrom === pass.target) this.softFrom = null;
    pass.target.depthTexture?.dispose();
    pass.target.dispose();
    pass.material.dispose();
    pass.scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  }

  /** Hands the void's numbers and the camera this frame was drawn with to a pass's uniforms. */
  private applyVoid(u: Record<string, THREE.IUniform>): void {
    const v = this.voidFx;
    u.darken!.value = Math.min(1, Math.max(0, v.dark));
    u.saturation!.value = Math.min(1, Math.max(0, v.saturation));
    (u.voidCentre!.value as THREE.Vector3).copy(v.centre);
    (u.voidFog!.value as THREE.Vector2).set(v.clear, Math.max(0.01, v.soft));
    (u.voidRoom!.value as THREE.Vector3).copy(v.room);
    u.voidRoomLight!.value = v.roomLight;
    // A screenshot is taken tile by tile, and a tile cannot reach into its neighbours: it shows the space unbroken.
    if (u.voidWarp) u.voidWarp.value = u.block ? v.warp : 0;
    if (u.voidSeed) u.voidSeed.value = v.seed;
    if (u.voidBody) (u.voidBody.value as THREE.Vector2).copy(v.body);
    if (u.voidRect) (u.voidRect.value as THREE.Vector4).copy(v.rect);
    if (u.voidSky) u.voidSky.value = v.sky ? 1 : 0;
    (u.voidProjInv!.value as THREE.Matrix4).copy(this.camera.projectionMatrixInverse);
    (u.voidCamWorld!.value as THREE.Matrix4).copy(this.camera.matrixWorld);
  }

  /**
   * Renders the current frame at `width`×`height` into a 2D canvas, tile by tile (each tile is a
   * slice of the same camera view), so the picture can be far larger than the screen without a
   * huge GPU buffer. The room's vignette and flash are kept; the portal mosaic and wash are not.
   * `into` reuses a canvas (GIF frames).
   */
  capture(width: number, height: number, into?: HTMLCanvasElement, dof?: BeautyOptions['dof']): HTMLCanvasElement {
    const out = into ?? document.createElement('canvas');
    syncAmbienceBlock();
    if (out.width !== width) out.width = width;
    if (out.height !== height) out.height = height;
    // Read back when a GIF frame is taken from it.
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d context');
    const tile = Math.min(CAPTURE_TILE, this.renderer.capabilities.maxTextureSize);
    // «Красота» and «Размытие» reach over a tile's edge: each tile is drawn with a margin round it, then cut.
    const live = this.beautyNow();
    const effects: BeautyOptions | null = live || (dof && dof.amount > 0.001) ? { ssao: false, bloom: false, rays: false, ...live, dof } : null;
    const margin = effects ? CAPTURE_MARGIN : 0;
    const inner = tile - margin * 2;
    const beautyOut = effects ? new THREE.WebGLRenderTarget(tile, tile, { generateMipmaps: false }) : null;
    if (beautyOut) beautyOut.texture.colorSpace = THREE.SRGBColorSpace;
    const sceneTarget = new THREE.WebGLRenderTarget(tile, tile, { samples: 4, generateMipmaps: false, stencilBuffer: true, depthTexture: depthStencilTexture(tile, tile) });
    sceneTarget.resolveStencilBuffer = false;
    sceneTarget.texture.colorSpace = THREE.SRGBColorSpace;
    // «Мягкие частицы»: each tile is drawn twice, the second time with the first one's depth.
    const soft = this.canSoft && graphicsPref('softParticles');
    const postTarget = new THREE.WebGLRenderTarget(tile, tile, { generateMipmaps: false });
    postTarget.texture.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.ShaderMaterial({
      vertexShader: MOSAIC_VERTEX,
      fragmentShader: CAPTURE_FRAGMENT,
      uniforms: {
        tScene: { value: sceneTarget.texture },
        full: { value: new THREE.Vector2(width, height) },
        offset: { value: new THREE.Vector2() },
        size: { value: new THREE.Vector2() },
        vignette: { value: Math.min(1, this.vignette) },
        flashColor: { value: this.flashColor.clone() },
        flash: { value: Math.min(1, this.flash) },
        tDepth: { value: sceneTarget.depthTexture },
        ...voidUniforms(),
      },
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
    const postScene = new THREE.Scene().add(quad);
    const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const pixels = new Uint8Array(tile * tile * 4);
    const u = material.uniforms;
    try {
      for (let y = 0; y < height; y += inner) {
        for (let x = 0; x < width; x += inner) {
          const cw = Math.min(inner, width - x);
          const ch = Math.min(inner, height - y);
          // The tile drawn: the piece kept plus the margin on every side.
          const w = cw + margin * 2;
          const h = ch + margin * 2;
          this.camera.setViewOffset(width, height, x - margin, y - margin, w, h);
          sceneTarget.setSize(w, h);
          postTarget.setSize(w, h);
          this.softDepthFrom(null);
          this.renderer.setRenderTarget(sceneTarget);
          this.renderer.render(this.scene, this.camera);
          if (soft) {
            // The same tile again, its particles reading the depth the first drawing left.
            this.softFrom = sceneTarget;
            this.softSize.set(sceneTarget.width, sceneTarget.height);
            this.softDepthFrom(sceneTarget);
            this.renderer.setRenderTarget(sceneTarget);
            this.renderer.render(this.scene, this.camera);
          }
          if (effects && beautyOut) {
            beautyOut.setSize(w, h);
            (this.beauty ??= new BeautyPass(this.renderer)).render(sceneTarget, this.camera, effects, beautyOut, false, false);
            u.tScene!.value = beautyOut.texture;
          }
          (u.offset!.value as THREE.Vector2).set(x - margin, height - y - ch - margin);
          (u.size!.value as THREE.Vector2).set(w, h);
          this.applyVoid(u);
          this.renderer.setRenderTarget(postTarget);
          this.renderer.render(postScene, postCamera);
          this.renderer.readRenderTargetPixels(postTarget, margin, margin, cw, ch, pixels);
          // GL rows go bottom-up; the canvas wants them top-down.
          const image = ctx.createImageData(cw, ch);
          const row = cw * 4;
          for (let r = 0; r < ch; r++) image.data.set(pixels.subarray((ch - 1 - r) * row, (ch - r) * row), r * row);
          ctx.putImageData(image, x, y);
        }
      }
    } finally {
      this.camera.clearViewOffset();
      this.renderer.setRenderTarget(null);
      // The live picture's depth is not the tile's: the next frame's particles start hard.
      this.softDepthFrom(null);
      sceneTarget.depthTexture?.dispose();
      sceneTarget.dispose();
      postTarget.dispose();
      beautyOut?.dispose();
      material.dispose();
      quad.geometry.dispose();
    }
    return out;
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  resize(): void {
    const el = this.canvas.parentElement ?? this.canvas;
    const w = Math.max(1, el.clientWidth);
    const h = Math.max(1, el.clientHeight);
    // Also picks up a new device pixel ratio (browser zoom, another monitor).
    const ratio = this.pixelRatio();
    if (ratio !== this.renderer.getPixelRatio()) this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.stop();
    this.resizeObserver.disconnect();
    this.unsubscribeGraphics();
    if (this.auto.scale !== 1) autoQualityScale.set(1);
    if (this.fpsCount) roomFps.set(null);
    this.disposePost();
    this.disposeSmooth();
    this.beauty?.dispose();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
    this.renderer.dispose();
  }
}
