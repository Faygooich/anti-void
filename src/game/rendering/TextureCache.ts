import * as THREE from 'three';
import { RENDER } from '../../config/render';
import type { AssetStore } from '../../storage/AssetStore';
import { paddedPixels } from './edgePadding';
import { decodeGifAsync, frameAt, isGif, type DecodedGif } from './gif';
import { paintBlinkie } from './blinkie';
import { paintPlaceholder, paintShadow, type PlaceholderShape } from './placeholders';
import type { UvRect } from './sprite';

type Listener = (texture: THREE.Texture) => void;

/** An animated GIF laid out as an atlas: one UV rectangle and one delay per frame. */
export interface AtlasAnimation {
  frames: UvRect[];
  delays: number[];
  /** Frame index shown at time `t`, seconds (looping). */
  frameAt(t: number): number;
}

interface Entry {
  texture: THREE.Texture;
  anim: AtlasAnimation | null;
  refs: number;
  listeners: Set<Listener>;
  /** The real picture is in (false while an asset still shows its placeholder). */
  ready: boolean;
  /** Pending disposal after the last user let go (see RELEASE_GRACE_MS). */
  disposeTimer: ReturnType<typeof setTimeout> | null;
}

/**
 * A texture handle. `texture` starts as the placeholder shape and switches to the real image
 * once it is available locally (possibly after arriving over the network). For an animated GIF,
 * `anim` describes its frames — the views step through them like a sprite sheet.
 */
export interface SpriteTexture {
  readonly texture: THREE.Texture;
  readonly anim: AtlasAnimation | null;
  /** False while an asset is still loading and `texture` is its placeholder. */
  readonly ready: boolean;
  onChange(listener: Listener): () => void;
  release(): void;
}

/** Atlases stay within this size on either side (and within WebGL limits everywhere). */
const ATLAS_MAX_SIDE = 4096;
const ATLAS_PAD = 2;
/**
 * A texture nobody uses any more is kept this long before it is disposed, so a sprite swapped
 * back and forth (a rule's "change sprite") does not reload — and blink — every time.
 */
const RELEASE_GRACE_MS = 60_000;

/**
 * Shared, reference-counted textures. One GPU texture per (asset, filtering) pair no matter how
 * many sprites use it; textures are disposed when the last user releases them.
 */
export class TextureCache {
  private entries = new Map<string, Entry>();
  private pendingAssets = new Map<string, Set<string>>();
  private shadow: THREE.Texture | null = null;
  private unsubscribe: () => void;

  constructor(
    private readonly assets: AssetStore,
    private readonly anisotropy: number,
  ) {
    // Assets that arrive later (download from the room or the server) upgrade their placeholders in place.
    this.unsubscribe = assets.events.on('added', (id) => {
      const keys = this.pendingAssets.get(id);
      if (!keys) return;
      this.pendingAssets.delete(id);
      for (const key of keys) void this.loadInto(key, id);
    });
  }

  acquire(assetId: string | null, pixelArt: boolean, shape: PlaceholderShape, frameW: number, frameH: number): SpriteTexture {
    const key = assetId ? `a:${assetId}:${pixelArt ? 'n' : 'l'}` : `p:${shape}:${frameW}x${frameH}`;
    return this.handle(
      key,
      () => {
        if (assetId) void this.loadInto(key, assetId); // awaits before touching the entry, which exists by then
        return this.placeholder(shape, frameW, frameH);
      },
      !assetId,
    );
  }

  /** The painted 88×31 button of a Blinkie that has no picture of its own. */
  acquireBlinkie(handle: string): SpriteTexture {
    return this.handle(`b:${handle}`, () => {
      const tex = new THREE.CanvasTexture(paintBlinkie(handle));
      this.configure(tex, true);
      return tex;
    });
  }

  private handle(key: string, make: () => THREE.Texture, ready = true): SpriteTexture {
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { texture: make(), anim: null, refs: 0, listeners: new Set(), ready, disposeTimer: null };
      this.entries.set(key, entry);
    }
    if (entry.disposeTimer) {
      clearTimeout(entry.disposeTimer);
      entry.disposeTimer = null;
    }
    entry.refs += 1;
    const e = entry;
    let released = false;
    return {
      get texture() {
        return e.texture;
      },
      get anim() {
        return e.anim;
      },
      get ready() {
        return e.ready;
      },
      onChange: (l) => {
        e.listeners.add(l);
        return () => e.listeners.delete(l);
      },
      release: () => {
        if (released) return;
        released = true;
        e.refs -= 1;
        if (e.refs > 0 || e.disposeTimer) return;
        e.disposeTimer = setTimeout(() => {
          e.disposeTimer = null;
          if (e.refs > 0 || this.entries.get(key) !== e) return;
          e.texture.dispose();
          this.entries.delete(key);
        }, RELEASE_GRACE_MS);
      },
    };
  }

  shadowTexture(): THREE.Texture {
    if (!this.shadow) {
      this.shadow = new THREE.CanvasTexture(paintShadow());
      this.shadow.colorSpace = THREE.SRGBColorSpace;
    }
    return this.shadow;
  }

  dispose(): void {
    this.unsubscribe();
    for (const e of this.entries.values()) {
      if (e.disposeTimer) clearTimeout(e.disposeTimer);
      e.texture.dispose();
    }
    this.entries.clear();
    this.shadow?.dispose();
  }

  private placeholder(shape: PlaceholderShape, w: number, h: number): THREE.Texture {
    const tex = smoothTexture(paintPlaceholder(shape, w, h));
    this.configure(tex, false);
    return tex;
  }

  private configure(tex: THREE.Texture, pixelArt: boolean): void {
    tex.colorSpace = THREE.SRGBColorSpace;
    if (pixelArt) {
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
    } else {
      // Painted artwork: smooth filtering with mipmaps so it stays clean when small.
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = THREE.LinearMipmapLinearFilter;
      tex.generateMipmaps = true;
      tex.anisotropy = this.anisotropy;
    }
    tex.needsUpdate = true;
  }

  private async loadInto(key: string, assetId: string): Promise<void> {
    const blob = await this.assets.getBlob(assetId);
    if (!this.entries.has(key)) return;
    if (!blob) {
      let keys = this.pendingAssets.get(assetId);
      if (!keys) this.pendingAssets.set(assetId, (keys = new Set()));
      keys.add(key);
      return;
    }
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const gif = isGif(bytes) ? await decodeGifAsync(bytes) : null;
    if (gif && !this.entries.has(key)) return;
    const pixelArt = key.endsWith(':n');
    let tex: THREE.Texture;
    let anim: AtlasAnimation | null = null;
    if (gif) {
      const atlas = buildAtlas(gif);
      tex = pixelArt ? new THREE.CanvasTexture(atlas.canvas) : smoothTexture(atlas.canvas);
      anim = atlas.anim;
    } else {
      const url = await this.assets.url(assetId);
      if (!url) return;
      const img = new Image();
      img.src = url;
      try {
        await img.decode();
      } catch {
        return; // undecodable: keep the placeholder
      }
      tex = pixelArt ? new THREE.Texture(img) : smoothTexture(img, img.naturalWidth, img.naturalHeight);
    }
    const current = this.entries.get(key);
    if (!current) return;
    this.configure(tex, pixelArt);
    const old = current.texture;
    current.texture = tex;
    current.anim = anim;
    current.ready = true;
    for (const l of current.listeners) l(tex);
    old.dispose();
  }
}

/**
 * A texture for smoothly filtered artwork: its transparent pixels take the colour of the nearest
 * visible ones, so filtering and mipmaps don't blend the white (or black) left there into the
 * edges. Pixel art is sampled nearest and needs none of it.
 */
function smoothTexture(source: HTMLCanvasElement | HTMLImageElement, w = source.width, h = source.height): THREE.Texture {
  const pixels = paddedPixels(source, w, h);
  return pixels ? new THREE.Texture(pixels) : new THREE.CanvasTexture(source);
}

/** Packs the frames of a GIF into a grid on one canvas (scaled down if it would be too big). */
function buildAtlas(gif: DecodedGif): { canvas: HTMLCanvasElement; anim: AtlasAnimation } {
  const n = gif.frames.length;
  const cols = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / cols);
  const scale = Math.min(1, (ATLAS_MAX_SIDE - cols * ATLAS_PAD * 2) / (cols * gif.width), (ATLAS_MAX_SIDE - rows * ATLAS_PAD * 2) / (rows * gif.height));
  const fw = Math.max(1, Math.floor(gif.width * scale));
  const fh = Math.max(1, Math.floor(gif.height * scale));
  const cw = fw + ATLAS_PAD * 2;
  const ch = fh + ATLAS_PAD * 2;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cw;
  canvas.height = rows * ch;
  const ctx = canvas.getContext('2d')!;
  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = gif.width;
  frameCanvas.height = gif.height;
  const fctx = frameCanvas.getContext('2d')!;
  const frames: UvRect[] = [];
  gif.frames.forEach((rgba, i) => {
    const x = (i % cols) * cw + ATLAS_PAD;
    const y = Math.floor(i / cols) * ch + ATLAS_PAD;
    fctx.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, gif.width, gif.height), 0, 0);
    ctx.drawImage(frameCanvas, x, y, fw, fh);
    // Canvas y runs down, texture v runs up (flipY).
    frames.push({ u0: x / canvas.width, u1: (x + fw) / canvas.width, v0: 1 - (y + fh) / canvas.height, v1: 1 - y / canvas.height });
  });
  const delays = gif.delays;
  return { canvas, anim: { frames, delays, frameAt: (t) => frameAt(delays, t) } };
}

export const DEFAULT_ANISOTROPY = RENDER.anisotropy;
