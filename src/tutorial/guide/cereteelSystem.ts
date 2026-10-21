import type { Engine } from '../../game/Engine';
import { TextureCache } from '../../game/rendering/TextureCache';
import type { AssetStore } from '../../storage/AssetStore';
import type { BodyPartId, CharacterData } from '../../types/character';
import { loadCereteel, loadFaces, type Face } from './cereteel';

/**
 * Церетэл is part of the system, not of one scene: his file and every drawn face are fetched as the
 * app starts (before anything else), and each room warms them onto its GPU before he is ever called,
 * so a visit, a wink's face swap or his first frame never waits for a picture (a texture that is not
 * in yet is drawn white).
 */
export interface CereteelKit {
  character: CharacterData;
  faces: Partial<Record<Face, CharacterData>>;
}

let loading: Promise<CereteelKit> | null = null;

/** Starts fetching him (once); the same promise for everyone who asks. */
export function loadCereteelKit(assets: AssetStore): Promise<CereteelKit> {
  loading ??= (async () => {
    const character = await loadCereteel(assets);
    return { character, faces: await loadFaces(assets, character).catch(() => ({})) };
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

/**
 * His textures held on one room's engine for as long as the room lives: decoded, on the GPU, never
 * released, so every sprite swap of his is a cache hit.
 */
export class CereteelResident {
  readonly textures: TextureCache;
  readonly kit: Promise<CereteelKit | null>;
  private held: { release(): void }[] = [];
  private disposed = false;

  constructor(engine: Engine, assets: AssetStore) {
    this.textures = new TextureCache(assets, engine.maxAnisotropy);
    this.kit = loadCereteelKit(assets)
      .then(async (kit) => {
        const waits: Promise<void>[] = [];
        for (const c of [kit.character, ...Object.values(kit.faces)]) {
          for (const [id, part] of Object.entries(c.parts) as [BodyPartId, CharacterData['parts'][BodyPartId]][]) {
            const sp = part?.enabled ? part.sprite : null;
            if (!sp?.assetId) continue;
            const tex = this.textures.acquire(sp.assetId, sp.pixelArt, id, sp.frameWidth, sp.frameHeight);
            this.held.push(tex);
            waits.push(
              new Promise<void>((done) => {
                if (tex.ready) return done();
                const off = tex.onChange(() => {
                  if (!tex.ready) return;
                  off();
                  done();
                });
              }).then(() => {
                if (!this.disposed) engine.renderer.initTexture(tex.texture);
              }),
            );
          }
        }
        await Promise.all(waits);
        return kit;
      })
      .catch(() => null);
    // A room left before he loaded lets go of what arrived late.
    void this.kit.then(() => {
      if (this.disposed) this.dispose();
    });
  }

  dispose(): void {
    if (this.disposed && this.held.length === 0) return;
    this.disposed = true;
    for (const h of this.held) h.release();
    this.held = [];
    this.textures.dispose();
  }
}
