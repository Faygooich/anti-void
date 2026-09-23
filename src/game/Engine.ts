import * as THREE from 'three';
import { CAMERA, RENDER } from '../config/render';

export type Updater = (dt: number, time: number) => void;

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
      this.renderer.render(this.scene, this.camera);
    };
    this.frame = requestAnimationFrame(loop);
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
