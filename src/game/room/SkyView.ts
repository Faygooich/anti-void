import * as THREE from 'three';
import { RENDER } from '../../config/render';
import type { AssetStore } from '../../storage/AssetStore';
import type { SkyFace, SkyLook } from '../../types/subspace';
import { decodeGifAsync, frameAt, isGif, type DecodedGif } from '../rendering/gif';
import { graphicsPref, textureLimits } from '../graphics';
import { loadImageCanvas } from './imageCanvas';

/** A 360° panorama is at most this wide; each cube face at most this big (and never above the GPU's limit). */
const SKY = { panoramaMaxSide: 4096, faceMaxSide: 1024 } as const;
/** A GIF whose frames would take more memory than this (RGBA bytes) shows only its first picture. */
const GIF_BUDGET_BYTES = 256 * 1024 * 1024;
/** A moving panorama is turned into a cube of this side each time its picture changes. */
const GIF_CUBE_SIDE = 1024;
/**
 * Cube slots in the order three.js reads them (+x, -x, +y, -y, +z, -z). A cube background is seen
 * from inside, mirrored along x — so the picture behind the east wall (+x) goes into the -x slot.
 */
const SLOTS: readonly SkyFace[] = ['west', 'east', 'top', 'bottom', 'south', 'north'];
/** Turns a panorama so its middle — where the main view usually is — lies behind the far wall. */
const PANORAMA_TURN = Math.PI / 2;

/** A GIF playing on a sky canvas: draws the frame that is due. */
interface SkyAnimation {
  delays: readonly number[];
  frame: number;
  draw(frame: number): void;
}

/** A picture of the sky ready to show, with the GIFs that keep it moving. */
interface SkyPicture {
  texture: THREE.Texture;
  animations: SkyAnimation[];
  /** A panorama is turned to face the far wall; a cube is not. */
  turn?: boolean;
  /** Tells the GPU the picture changed (the default: the texture's own upload). */
  refresh?(): void;
  /** Frees what the texture does not own. */
  release?(): void;
}

/** A stored picture as a canvas; a GIF also brings the animation that repaints the canvas. */
interface SkySource {
  canvas: HTMLCanvasElement;
  animation?: SkyAnimation;
}

/**
 * What surrounds the room — seen through windows and where walls are gone: the scene background,
 * a colour, a 360° panorama or a cube of six pictures — GIFs among them play. Pictures that are
 * still loading (or still on their way from the room) show the colour meanwhile.
 */
export class SkyView {
  private look: SkyLook | null = null;
  private texture: THREE.Texture | null = null;
  private picture: SkyPicture | null = null;
  /** GIFs of the shown sky, advanced by `update`. */
  private animations: SkyAnimation[] = [];
  private readonly startedAt = performance.now();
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
    private readonly renderer: THREE.WebGLRenderer,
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
    const show = (picture: SkyPicture | null) => {
      const tex = picture?.texture ?? null;
      if (gen !== this.generation || this.disposed) {
        tex?.dispose();
        picture?.release?.();
        return;
      }
      this.free();
      this.texture = tex;
      this.picture = picture;
      this.animations = picture?.animations ?? [];
      this.base.copy(color);
      this.scene.background = tex ?? this.shown;
      this.applyDim();
      this.scene.backgroundRotation.set(0, picture?.turn ? PANORAMA_TURN : 0, 0);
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

  /** Moves the GIFs of the sky on to the frame that is due. Costs nothing when none is playing or no frame changes. */
  update(): void {
    if (!this.texture || this.animations.length === 0) return;
    // «Анимировать пространство вокруг» off: the sky holds its picture (no repaint, no upload).
    if (!graphicsPref('animSky')) return;
    const t = (performance.now() - this.startedAt) / 1000;
    let changed = false;
    for (const a of this.animations) {
      const frame = frameAt(a.delays, t);
      if (frame === a.frame) continue;
      a.frame = frame;
      a.draw(frame);
      changed = true;
    }
    if (!changed) return;
    if (this.picture?.refresh) this.picture.refresh();
    else this.texture.needsUpdate = true;
  }

  /** A stored picture as a canvas no bigger than `maxSide`; a GIF too heavy to keep whole is drawn as its first frame. */
  private async source(id: string, maxSide: number): Promise<SkySource | 'missing' | null> {
    const blob = await this.assets.getBlob(id);
    if (!blob) return 'missing';
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const gif = isGif(bytes) ? await decodeGifAsync(bytes) : null;
    if (gif && gif.width * gif.height * 4 * gif.frames.length <= GIF_BUDGET_BYTES) return gifCanvas(gif, maxSide);
    const canvas = await loadImageCanvas(this.assets, id, maxSide);
    return canvas === 'missing' || !canvas ? canvas : { canvas };
  }

  private async panorama(id: string): Promise<SkyPicture | null> {
    const src = await this.source(id, Math.min(SKY.panoramaMaxSide, textureLimits().panorama, this.maxTextureSize));
    if (!src || src === 'missing') return null;
    const texture = new THREE.CanvasTexture(src.canvas);
    texture.mapping = THREE.EquirectangularReflectionMapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    if (!src.animation) return { texture, animations: [], turn: true };
    // three converts a panorama to a cube once and never looks again, so a moving one is
    // converted here, on every new frame, into a cube of its own that is shown instead.
    const target = new THREE.WebGLCubeRenderTarget(Math.min(src.canvas.height, GIF_CUBE_SIDE));
    const convert = () => target.fromEquirectangularTexture(this.renderer, texture);
    convert();
    return {
      texture: target.texture,
      animations: [src.animation],
      turn: true,
      refresh: () => {
        texture.needsUpdate = true;
        convert();
      },
      release: () => {
        texture.dispose();
        target.dispose();
      },
    };
  }

  /** Six square faces of one size; a face without a picture is the sky colour. */
  private async cube(look: SkyLook, color: THREE.Color): Promise<SkyPicture> {
    const loaded = await Promise.all(SLOTS.map((f) => (look.cube[f] ? this.source(look.cube[f]!, SKY.faceMaxSide) : null)));
    const pictures = loaded.map((s) => (s && s !== 'missing' ? s : null));
    const side = Math.min(this.maxTextureSize, Math.max(16, ...pictures.map((s) => (s ? Math.max(s.canvas.width, s.canvas.height) : 0))));
    const animations: SkyAnimation[] = [];
    const faces = pictures.map((pic) => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = side;
      const ctx = canvas.getContext('2d')!;
      const paint = () => {
        ctx.fillStyle = `#${color.getHexString()}`;
        ctx.fillRect(0, 0, side, side);
        if (pic) ctx.drawImage(pic.canvas, 0, 0, side, side);
      };
      paint();
      const a = pic?.animation;
      if (a) {
        animations.push({
          delays: a.delays,
          frame: a.frame,
          draw: (frame) => {
            a.draw(frame);
            paint();
          },
        });
      }
      return canvas;
    });
    const texture = new THREE.CubeTexture(faces);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.needsUpdate = true;
    return { texture, animations };
  }

  dispose(): void {
    this.disposed = true;
    this.unsubscribe();
    this.free();
    this.texture = null;
    this.picture = null;
    this.animations = [];
  }

  /** Lets go of the shown sky's GPU memory. */
  private free(): void {
    this.texture?.dispose();
    this.picture?.release?.();
  }
}

/** The canvas of a decoded GIF, scaled to fit `maxSide` and showing frame 0, with the animation that repaints it. */
function gifCanvas(gif: DecodedGif, maxSide: number): SkySource & { animation: SkyAnimation } {
  const scale = Math.min(1, maxSide / Math.max(gif.width, gif.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(gif.width * scale));
  canvas.height = Math.max(1, Math.round(gif.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  // A frame that has to shrink goes onto a full-size canvas first.
  const full = scale < 1 ? document.createElement('canvas') : null;
  if (full) {
    full.width = gif.width;
    full.height = gif.height;
  }
  const fullCtx = full?.getContext('2d') ?? null;
  const draw = (frame: number) => {
    const image = new ImageData(new Uint8ClampedArray(gif.frames[frame]!), gif.width, gif.height);
    if (full && fullCtx) {
      fullCtx.putImageData(image, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(full, 0, 0, canvas.width, canvas.height);
    } else {
      ctx.putImageData(image, 0, 0);
    }
  };
  draw(0);
  return { canvas, animation: { delays: gif.delays, frame: 0, draw } };
}
