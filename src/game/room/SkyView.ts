import * as THREE from 'three';
import { RENDER } from '../../config/render';
import type { AssetStore } from '../../storage/AssetStore';
import type { SkyFace, SkyLook } from '../../types/subspace';
import { loadImageCanvas } from './imageCanvas';

/** A 360° panorama is at most this wide; each cube face at most this big (and never above the GPU's limit). */
const SKY = { panoramaMaxSide: 4096, faceMaxSide: 1024 } as const;
/**
 * Cube slots in the order three.js reads them (+x, -x, +y, -y, +z, -z). A cube background is seen
 * from inside, mirrored along x — so the picture behind the east wall (+x) goes into the -x slot.
 */
const SLOTS: readonly SkyFace[] = ['west', 'east', 'top', 'bottom', 'south', 'north'];
/** Turns a panorama so its middle — where the main view usually is — lies behind the far wall. */
const PANORAMA_TURN = Math.PI / 2;

/**
 * What surrounds the room — seen through windows and where walls are gone: the scene background,
 * a colour, a 360° panorama or a cube of six pictures. Pictures that are still loading (or still
 * on their way from the room) show the colour meanwhile.
 */
export class SkyView {
  private look: SkyLook | null = null;
  private texture: THREE.Texture | null = null;
  /** Bumped on every change, so a picture that finishes loading late never replaces a newer sky. */
  private generation = 0;
  private readonly unsubscribe: () => void;
  private disposed = false;
  /** The sky's own colour, and what the room's light multiplies it by (see `setDim`). */
  private readonly base = new THREE.Color(RENDER.background);
  private readonly dim = new THREE.Color(1, 1, 1);
  private readonly shown = new THREE.Color(RENDER.background);

  constructor(
    private readonly scene: THREE.Scene,
    private readonly assets: AssetStore,
    private readonly maxTextureSize: number,
  ) {
    this.unsubscribe = assets.events.on('added', (id) => {
      const l = this.look;
      if (l && (l.panorama === id || Object.values(l.cube).includes(id))) this.build(l);
    });
  }

  set(look: SkyLook): void {
    if (this.look && JSON.stringify(this.look) === JSON.stringify(look)) return;
    this.look = look;
    this.build(look);
  }

  private build(look: SkyLook): void {
    const gen = ++this.generation;
    const color = new THREE.Color(look.color ?? RENDER.background);
    const show = (tex: THREE.Texture | null) => {
      if (gen !== this.generation || this.disposed) return tex?.dispose();
      this.texture?.dispose();
      this.texture = tex;
      this.base.copy(color);
      this.scene.background = tex ?? this.shown;
      this.applyDim();
      this.scene.backgroundRotation.set(0, tex?.mapping === THREE.EquirectangularReflectionMapping ? PANORAMA_TURN : 0, 0);
    };
    // Whatever is shown stays until the new pictures are ready: never a flash of black.
    if (look.kind === 'panorama' && look.panorama) void this.panorama(look.panorama).then(show);
    else if (look.kind === 'cube' && Object.values(look.cube).some(Boolean)) void this.cube(look, color).then(show);
    else show(null);
  }

  /** The colour a fog takes when it has none of its own. */
  get color(): THREE.Color {
    return new THREE.Color(this.look?.color ?? RENDER.background);
  }

  /** Darkens (and tints) the sky with the room's light: a colour fully, a picture by brightness. */
  setDim(dim: THREE.Color): void {
    if (dim.equals(this.dim)) return;
    this.dim.copy(dim);
    this.applyDim();
  }

  private applyDim(): void {
    this.shown.copy(this.base).multiply(this.dim);
    this.scene.backgroundIntensity = 0.2126 * this.dim.r + 0.7152 * this.dim.g + 0.0722 * this.dim.b;
  }

  private async panorama(id: string): Promise<THREE.Texture | null> {
    const canvas = await loadImageCanvas(this.assets, id, Math.min(SKY.panoramaMaxSide, this.maxTextureSize));
    if (!canvas || canvas === 'missing') return null;
    const tex = new THREE.CanvasTexture(canvas);
    tex.mapping = THREE.EquirectangularReflectionMapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** Six square faces of one size; a face without a picture is the sky colour. */
  private async cube(look: SkyLook, color: THREE.Color): Promise<THREE.CubeTexture> {
    const loaded = await Promise.all(SLOTS.map((f) => (look.cube[f] ? loadImageCanvas(this.assets, look.cube[f]!, SKY.faceMaxSide) : null)));
    const pictures = loaded.map((c) => (c && c !== 'missing' ? c : null));
    const side = Math.min(this.maxTextureSize, Math.max(16, ...pictures.map((c) => (c ? Math.max(c.width, c.height) : 0))));
    const faces = pictures.map((pic) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = side;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = `#${color.getHexString()}`;
      ctx.fillRect(0, 0, side, side);
      if (pic) ctx.drawImage(pic, 0, 0, side, side);
      return canvas;
    });
    const tex = new THREE.CubeTexture(faces);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
    this.texture?.dispose();
    this.texture = null;
  }
}
