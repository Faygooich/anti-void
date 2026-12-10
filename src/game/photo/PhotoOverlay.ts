import * as THREE from 'three';
import { ambienceUniforms, MAX_LAMPS, syncAmbienceBlock } from '../ambience/lightingChunk';
import { billboardLean } from '../camera/billboardLean';
import { SpriteCharacterRenderer } from '../character/SpriteCharacterRenderer';
import { TextureCache } from '../rendering/TextureCache';
import type { PhotoCamera, PhotoLight } from '../../model/groupPhoto';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';

/** Figures are ordered back to front in these render-order slots (like the game's DRAW_SLOTS). */
const SLOTS = { start: 1, span: 8 };
const MAX_RATIO = 2;

type Snapshot = PhotoLight;

/** The game's light and fog as they are now (to put back after drawing with the photo's own). */
function readLight(): Snapshot {
  const u = ambienceUniforms;
  const lamps: PhotoLight['lamps'] = [];
  for (let i = 0; i < Math.min(MAX_LAMPS, u.avLampCount.value); i++) {
    const p = u.avLampPos.value[i]!;
    const c = u.avLampColor.value[i]!;
    lamps.push({ pos: [p.x, p.y, p.z], color: [c.r, c.g, c.b], radius: Math.max(1e-3, u.avLampRadius.value[i]!) });
  }
  const a = u.avAmbient.value;
  const f = u.avFogColor.value;
  const fc = u.avFogCenter.value;
  return {
    ambient: [a.r, a.g, a.b],
    lamps,
    fog: { mode: u.avFogMode.value, color: [f.r, f.g, f.b], center: [fc.x, fc.y, fc.z], near: u.avFogNear.value, density: u.avFogDensity.value },
    snow: u.avSnow.value,
  };
}

/** The light of the room as it is now in the game (the backdrop's snapshot is taken with this). */
export const photoLightNow = readLight;

function writeLight(l: Snapshot): void {
  const u = ambienceUniforms;
  u.avAmbient.value.setRGB(...l.ambient);
  u.avLampCount.value = Math.min(MAX_LAMPS, l.lamps.length);
  l.lamps.forEach((lamp, i) => {
    if (i >= MAX_LAMPS) return;
    u.avLampPos.value[i]!.set(...lamp.pos);
    u.avLampColor.value[i]!.setRGB(...lamp.color);
    u.avLampRadius.value[i] = lamp.radius;
  });
  u.avFogMode.value = l.fog.mode;
  u.avFogColor.value.setRGB(...l.fog.color);
  u.avFogCenter.value.set(...l.fog.center);
  u.avFogNear.value = l.fog.near;
  u.avFogDensity.value = l.fog.density;
  u.avSnow.value = l.snow;
  syncAmbienceBlock();
}

/**
 * The group photo's light editor view: only the Матии, on a see-through canvas laid over the room
 * drawn once (the backdrop picture), seen through the author's camera, so they stand in its
 * perspective — farther = smaller — with their contact shadow, lit by the room's own light as it was
 * when the backdrop was drawn. No room, no lamps' shadows, no post passes: a phone keeps up.
 */
export class PhotoOverlay {
  readonly camera: THREE.PerspectiveCamera;
  private readonly gl: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly textures: TextureCache;
  private readonly figures = new Set<SpriteCharacterRenderer>();
  private readonly frameFns = new Set<() => void>();
  private raf = 0;
  private disposed = false;
  /** Drawn at all (false while the window is closed). */
  running = true;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    assets: AssetStore,
    view: PhotoCamera,
    private readonly light: PhotoLight,
  ) {
    this.gl = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: false });
    this.gl.outputColorSpace = THREE.SRGBColorSpace;
    this.gl.localClippingEnabled = true;
    this.gl.setClearColor(0x000000, 0);
    this.textures = new TextureCache(assets, this.gl.capabilities.getMaxAnisotropy());
    this.camera = new THREE.PerspectiveCamera(view.fov, 3 / 2, 0.05, 1000);
    this.setView(view);
    this.raf = requestAnimationFrame(this.tick);
  }

  setView(view: PhotoCamera): void {
    const c = this.camera;
    c.position.set(view.pos.x, view.pos.y, view.pos.z);
    c.up.set(0, 1, 0);
    c.lookAt(view.target.x, view.target.y, view.target.z);
    c.fov = view.fov;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    this.yaw = Math.atan2(view.pos.x - view.target.x, view.pos.z - view.target.z);
  }

  /** The angle billboards turn to (like the game's photoYaw). */
  yaw = 0;

  onFrame(fn: () => void): () => void {
    this.frameFns.add(fn);
    return () => this.frameFns.delete(fn);
  }

  addPhotoFigure(character: CharacterData): SpriteCharacterRenderer {
    const r = new SpriteCharacterRenderer(this.textures, character);
    r.setIdleGags(false);
    this.scene.add(r.root);
    this.figures.add(r);
    return r;
  }

  removePhotoFigure(r: SpriteCharacterRenderer): void {
    if (!this.figures.delete(r)) return;
    this.scene.remove(r.root);
    r.dispose();
  }

  private readonly tick = (): void => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.tick);
    if (!this.running || document.hidden) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (w < 2 || h < 2) return;
    const ratio = Math.min(MAX_RATIO, window.devicePixelRatio || 1);
    if (this.gl.getPixelRatio() !== ratio) this.gl.setPixelRatio(ratio);
    const size = this.gl.getSize(new THREE.Vector2());
    if (size.x !== w || size.y !== h) this.gl.setSize(w, h, false);
    // whatever else draws (the home screen's stage) gets its own light and lean back afterwards
    const lean = billboardLean.value;
    const was = readLight();
    billboardLean.value = 0;
    try {
      for (const fn of this.frameFns) fn();
      this.order();
      writeLight(this.light);
      this.gl.render(this.scene, this.camera);
    } finally {
      writeLight(was);
      billboardLean.value = lean;
    }
  };

  /** Back to front, so a nearer Матия is drawn over a farther one. */
  private order(): void {
    const eye = this.camera.position;
    const list = [...this.figures].sort((a, b) => b.root.position.distanceToSquared(eye) - a.root.position.distanceToSquared(eye));
    const width = SLOTS.span / Math.max(1, list.length);
    list.forEach((r, i) => r.setDrawOrder(SLOTS.start + i * width, width));
  }

  private ndc(clientX: number, clientY: number): THREE.Vector2 {
    const rect = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  }

  floorUnder(clientX: number, clientY: number): { x: number; z: number } | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.ndc(clientX, clientY), this.camera);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    return hit ? { x: hit.x, z: hit.z } : null;
  }

  toClient(world: THREE.Vector3): { x: number; y: number; depth: number } {
    const rect = this.canvas.getBoundingClientRect();
    const v = world.clone().project(this.camera);
    return { x: rect.left + ((v.x + 1) / 2) * rect.width, y: rect.top + ((1 - v.y) / 2) * rect.height, depth: world.distanceTo(this.camera.position) };
  }

  onBillboardPlane(clientX: number, clientY: number, through: THREE.Vector3): THREE.Vector3 | null {
    const ray = new THREE.Raycaster();
    ray.setFromCamera(this.ndc(clientX, clientY), this.camera);
    const normal = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
    return ray.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(normal, through), new THREE.Vector3());
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    for (const r of [...this.figures]) this.removePhotoFigure(r);
    this.frameFns.clear();
    this.textures.dispose?.();
    this.gl.dispose();
    this.gl.forceContextLoss();
  }
}
