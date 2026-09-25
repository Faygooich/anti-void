import * as THREE from 'three';
import { CAMERA, RENDER } from '../config/render';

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
varying vec2 vUv;
void main() {
  vec2 p = vUv * resolution;
  vec2 centre = resolution * 0.5;
  // Every pixel of a block takes the colour at the block's middle.
  vec2 q = (floor((p - centre) / block) + 0.5) * block + centre;
  q = clamp(q, vec2(0.5), resolution - 0.5);
  vec3 color = texture2D(tScene, q / resolution).rgb;
  vec2 e = (vUv - 0.5) * vec2(resolution.x / resolution.y, 1.0);
  color *= 1.0 - vignette * smoothstep(0.25, 0.95, length(e) * 1.25);
  color = mix(color, flashColor, flash);
  gl_FragColor = vec4(mix(color, washColor, wash), 1.0);
  #include <colorspace_fragment>
}`;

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
  private readonly bufferSize = new THREE.Vector2();

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    // Матии that dive into the floor are clipped at floor level (see SpriteCharacterRenderer).
    this.renderer.localClippingEnabled = true;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, RENDER.maxPixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(RENDER.background);
    this.scene.background = new THREE.Color(RENDER.background);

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
    this.last = performance.now();
    const loop = (now: number) => {
      if (!this.running) return;
      this.frame = requestAnimationFrame(loop);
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
    const block = Math.max(1, Math.round(this.mosaic * this.renderer.getPixelRatio()));
    if (block <= 1 && this.wash <= 0 && this.vignette <= 0.001 && this.flash <= 0.001) {
      if (this.post) this.disposePost();
      this.renderer.render(this.scene, this.camera);
      return;
    }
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
