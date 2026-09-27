import * as THREE from 'three';
import { CAMERA, RENDER } from '../config/render';
import { frameInterval } from './frameRate';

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
varying vec2 vUv;
void main() {
  vec2 p = vUv * resolution;
  vec2 centre = resolution * 0.5;
  // Every pixel of a block takes the colour at the block's middle.
  vec2 q = (floor((p - centre) / block) + 0.5) * block + centre;
  q = clamp(q, vec2(0.5), resolution - 0.5);
  vec4 texel = texture2D(tScene, q / resolution);
  vec3 color = texel.rgb;
  vec2 e = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  color *= 1.0 - vignette * smoothstep(0.25, 0.95, length(e) * 1.25);
  color = mix(color, flashColor, flash);
  // A see-through layer keeps its alpha: an opaque pass would paint the page under it black.
  gl_FragColor = vec4(mix(color, washColor, wash), mix(1.0, texel.a, keepAlpha));
  #include <colorspace_fragment>
}`;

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
varying vec2 vUv;
void main() {
  vec3 color = texture2D(tScene, vUv).rgb;
  vec2 uv = (offset + vUv * size) / full;
  vec2 e = (uv - 0.5) * vec2(full.x / full.y, 1.0);
  color *= 1.0 - vignette * smoothstep(0.25, 0.95, length(e) * 1.25);
  color = mix(color, flashColor, flash);
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

/** Side of one screenshot tile, px: small enough for a phone's GPU memory, even multisampled. */
const CAPTURE_TILE = 1024;

interface MosaicPass {
  target: THREE.WebGLRenderTarget;
  scene: THREE.Scene;
  camera: THREE.OrthographicCamera;
  material: THREE.ShaderMaterial;
}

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
  /** The room's darkening towards the screen's edges, and a flash of colour over everything (0..1). */
  vignette = 0;
  flash = 0;
  readonly flashColor = new THREE.Color(1, 1, 1);
  private post: MosaicPass | null = null;
  /** When the post pass was last needed (performance.now, ms); it is kept a while after that. */
  private postUsedAt = 0;
  private readonly bufferSize = new THREE.Vector2();

  /** `transparent`: the page shows through wherever nothing is drawn (a layer over the page). */
  private readonly transparent: boolean;

  constructor(
    readonly canvas: HTMLCanvasElement,
    opts: { transparent?: boolean } = {},
  ) {
    this.transparent = !!opts.transparent;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: !!opts.transparent, powerPreference: 'high-performance' });
    // Матии that dive into the floor are clipped at floor level (see SpriteCharacterRenderer).
    this.renderer.localClippingEnabled = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, RENDER.maxPixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(RENDER.background, opts.transparent ? 0 : 1);
    this.scene.background = opts.transparent ? null : new THREE.Color(RENDER.background);

    this.camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);

    // No lights: the room and every sprite are unlit, so white stays white.

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.resize();
  }

  get maxAnisotropy(): number {
    return Math.min(RENDER.anisotropy, this.renderer.capabilities.getMaxAnisotropy());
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
      const interval = frameInterval();
      if (interval > 0) {
        const since = now - this.pace;
        if (since < interval - RENDER.frameSlackMs) return;
        this.pace = Math.min(now, this.pace + Math.max(1, Math.floor((since + RENDER.frameSlackMs) / interval)) * interval);
      } else this.pace = now;
      // Clamp: after a background tab the first frame must not teleport everything.
      const dt = Math.min(0.1, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      this.time += dt;
      for (const u of this.updaters) u(dt, this.time);
      this.draw();
    };
    this.frame = requestAnimationFrame(loop);
  }

  private draw(): void {
    // A see-through layer stays sharp at mosaic 1: on a phone (pixel ratio 2) the pass would
    // otherwise run every frame for nothing.
    const block = this.transparent && this.mosaic <= 1 ? 1 : Math.max(1, Math.round(this.mosaic * this.renderer.getPixelRatio()));
    const now = performance.now();
    if (block <= 1 && this.wash <= 0 && this.vignette <= 0.001 && this.flash <= 0.001) {
      // Flashes come in bursts: the pass waits a while before it is let go.
      if (this.post && now - this.postUsedAt > RENDER.postKeepMs) this.disposePost();
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.postUsedAt = now;
    const post = (this.post ??= this.createPost());
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    if (post.target.width !== size.x || post.target.height !== size.y) post.target.setSize(size.x, size.y);
    this.renderer.setRenderTarget(post.target);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    const u = post.material.uniforms;
    (u.resolution!.value as THREE.Vector2).copy(size);
    u.block!.value = block;
    u.wash!.value = Math.min(1, this.wash);
    u.vignette!.value = Math.min(1, this.vignette);
    u.flash!.value = Math.min(1, this.flash);
    (u.flashColor!.value as THREE.Color).copy(this.flashColor);
    this.renderer.render(post.scene, post.camera);
  }

  private createPost(): MosaicPass {
    const size = this.renderer.getDrawingBufferSize(this.bufferSize);
    // Multisampled: a vignette may keep this pass on for a whole visit, and edges must stay smooth.
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, samples: 4 });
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
        keepAlpha: { value: this.transparent ? 1 : 0 },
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
    post.target.dispose();
    post.material.dispose();
    post.scene.traverse((o) => o instanceof THREE.Mesh && o.geometry.dispose());
  }

  /**
   * Renders the current frame at `width`×`height` into a 2D canvas, tile by tile (each tile is a
   * slice of the same camera view), so the picture can be far larger than the screen without a
   * huge GPU buffer. The room's vignette and flash are kept; the portal mosaic and wash are not.
   * `into` reuses a canvas (GIF frames).
   */
  capture(width: number, height: number, into?: HTMLCanvasElement): HTMLCanvasElement {
    const out = into ?? document.createElement('canvas');
    if (out.width !== width) out.width = width;
    if (out.height !== height) out.height = height;
    // Read back when a GIF frame is taken from it.
    const ctx = out.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('no 2d context');
    const tile = Math.min(CAPTURE_TILE, this.renderer.capabilities.maxTextureSize);
    const sceneTarget = new THREE.WebGLRenderTarget(tile, tile, { samples: 4, generateMipmaps: false });
    sceneTarget.texture.colorSpace = THREE.SRGBColorSpace;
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
      for (let y = 0; y < height; y += tile) {
        for (let x = 0; x < width; x += tile) {
          const w = Math.min(tile, width - x);
          const h = Math.min(tile, height - y);
          this.camera.setViewOffset(width, height, x, y, w, h);
          sceneTarget.setSize(w, h);
          postTarget.setSize(w, h);
          this.renderer.setRenderTarget(sceneTarget);
          this.renderer.render(this.scene, this.camera);
          (u.offset!.value as THREE.Vector2).set(x, height - y - h);
          (u.size!.value as THREE.Vector2).set(w, h);
          this.renderer.setRenderTarget(postTarget);
          this.renderer.render(postScene, postCamera);
          this.renderer.readRenderTargetPixels(postTarget, 0, 0, w, h, pixels);
          // GL rows go bottom-up; the canvas wants them top-down.
          const image = ctx.createImageData(w, h);
          const row = w * 4;
          for (let r = 0; r < h; r++) image.data.set(pixels.subarray((h - 1 - r) * row, (h - r) * row), r * row);
          ctx.putImageData(image, x, y);
        }
      }
    } finally {
      this.camera.clearViewOffset();
      this.renderer.setRenderTarget(null);
      sceneTarget.dispose();
      postTarget.dispose();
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
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  dispose(): void {
    this.stop();
    this.resizeObserver.disconnect();
    this.disposePost();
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
