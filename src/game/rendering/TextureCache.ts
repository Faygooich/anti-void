import * as THREE from 'three';
import { RENDER } from '../../config/render';
import type { AssetStore } from '../../storage/AssetStore';
import { paintPlaceholder, paintShadow, type PlaceholderShape } from './placeholders';

type Listener = (texture: THREE.Texture) => void;

interface Entry {
  texture: THREE.Texture;
  refs: number;
  listeners: Set<Listener>;
}

/**
 * A texture handle. `texture` starts as the placeholder shape and switches to the real image
 * once it is available locally (possibly after arriving over the network).
 */
export interface SpriteTexture {
  readonly texture: THREE.Texture;
  onChange(listener: Listener): () => void;
  release(): void;
}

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
    // Assets that arrive later (P2P / server download) upgrade their placeholders in place.
    this.unsubscribe = assets.events.on('added', (id) => {
      const keys = this.pendingAssets.get(id);
      if (!keys) return;
      this.pendingAssets.delete(id);
      for (const key of keys) void this.loadInto(key, id);
    });
  }

  acquire(assetId: string | null, pixelArt: boolean, shape: PlaceholderShape, frameW: number, frameH: number): SpriteTexture {
    const key = assetId ? `a:${assetId}:${pixelArt ? 'n' : 'l'}` : `p:${shape}:${frameW}x${frameH}`;
    let entry = this.entries.get(key);
    if (!entry) {
      entry = { texture: this.placeholder(shape, frameW, frameH), refs: 0, listeners: new Set() };
      this.entries.set(key, entry);
      if (assetId) void this.loadInto(key, assetId);
    }
    entry.refs += 1;
    const e = entry;
    let released = false;
    return {
      get texture() {
        return e.texture;
      },
      onChange: (l) => {
        e.listeners.add(l);
        return () => e.listeners.delete(l);
      },
      release: () => {
        if (released) return;
        released = true;
        e.refs -= 1;
        if (e.refs <= 0) {
          e.texture.dispose();
          this.entries.delete(key);
        }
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
    for (const e of this.entries.values()) e.texture.dispose();
    this.entries.clear();
    this.shadow?.dispose();
  }

  private placeholder(shape: PlaceholderShape, w: number, h: number): THREE.Texture {
    const tex = new THREE.CanvasTexture(paintPlaceholder(shape, w, h));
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
    const url = await this.assets.url(assetId);
    const entry = this.entries.get(key);
    if (!entry) return;
    if (!url) {
      let keys = this.pendingAssets.get(assetId);
      if (!keys) this.pendingAssets.set(assetId, (keys = new Set()));
      keys.add(key);
      return;
    }
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      return; // undecodable: keep the placeholder
    }
    const current = this.entries.get(key);
    if (!current) return;
    const tex = new THREE.Texture(img);
    this.configure(tex, key.endsWith(':n'));
    const old = current.texture;
    current.texture = tex;
    for (const l of current.listeners) l(tex);
    old.dispose();
  }
}

export const DEFAULT_ANISOTROPY = RENDER.anisotropy;
