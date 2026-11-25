import type { Engine } from '../../game/Engine';
import { TextureCache } from '../../game/rendering/TextureCache';
import type { AssetStore } from '../../storage/AssetStore';
import type { BodyPartId, CharacterData } from '../../types/character';
import { seasonStore } from '../../app/season';
import { seasonArt } from '../../ui/season/seasonArt';
import { sha256Hex } from '../../utils/hash';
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
  /** Him in the author's New Year колпак instead of the cap (31.12-1.01), when it is drawn. */
  festive?: { character: CharacterData; faces: Partial<Record<Face, CharacterData>> };
}

let loading: Promise<CereteelKit> | null = null;

/** Each look in the колпак → the same look in the cap (the guide frames him by the cap's height). */
const USUAL = new WeakMap<CharacterData, CharacterData>();

/** Him as he usually is: the колпак is taller than the cap, but he should not look smaller in it. */
export function usualLook(c: CharacterData): CharacterData {
  return USUAL.get(c) ?? c;
}

/** Fetches him once, both looks: the same promise for everyone who asks. */
function loadBoth(assets: AssetStore): Promise<CereteelKit> {
  loading ??= (async () => {
    const character = await loadCereteel(assets);
    const faces: Partial<Record<Face, CharacterData>> = await loadFaces(assets, character).catch(() => ({}));
    const hat = await loadKolpak(assets, character).catch(() => null);
    if (!hat) return { character, faces };
    const wear = (c: CharacterData): CharacterData => {
      const worn = { ...c, parts: { ...c.parts, hat } };
      USUAL.set(worn, c);
      return worn;
    };
    const festive = { character: wear(character), faces: Object.fromEntries(Object.entries(faces).map(([k, c]) => [k, wear(c)])) as Partial<Record<Face, CharacterData>> };
    return { character, faces, festive };
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** The look for this moment: in the колпак during the New Year event, else the cap. */
export function cereteelForNow(kit: CereteelKit): CereteelKit {
  return seasonStore.get().event && kit.festive ? { ...kit.festive, festive: kit.festive } : kit;
}

/** Him as he should look right now (asked at each appearance, so the колпак comes and goes on time). */
export function loadCereteelKit(assets: AssetStore): Promise<CereteelKit> {
  return loadBoth(assets).then(cereteelForNow);
}

/**
 * The колпак drawn on the kit's canvas (artifacts/new-year-2027/kit/cereteel): the cap's own canvas
 * with 220 px more on each side, 220 px on top and 120 px below (the fur hangs under the brim line) (tools/kolpak-cut/cut.py), its brim where the cap's was. Its anchor is
 * moved by as much, so it sits exactly where the cap sat.
 */
const KOLPAK_PAD = { side: 220, top: 220, bottom: 120 } as const;
async function loadKolpak(assets: AssetStore, base: CharacterData): Promise<CharacterData['parts']['hat'] | null> {
  const url = seasonArt('cereteel/kolpak');
  const cap = base.parts.hat;
  if (!url || !cap?.enabled) return null;
  const blob = await (await fetch(url)).blob();
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const id = await sha256Hex(bytes);
  await assets.put(id, 'image/png', bytes);
  const bmp = await createImageBitmap(blob);
  const w = bmp.width;
  const h = bmp.height;
  bmp.close();
  const cw = cap.sprite.frameWidth;
  const ch = cap.sprite.frameHeight;
  return {
    ...cap,
    // Anchors count from the bottom-left corner: the cap's old canvas sits at the bottom, centred.
    anchor: { x: (KOLPAK_PAD.side + cap.anchor.x * cw) / w, y: (KOLPAK_PAD.bottom + cap.anchor.y * ch) / h },
    sprite: { ...cap.sprite, assetId: id, frameWidth: w, frameHeight: h, frameCount: 1 },
  };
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
    this.kit = loadBoth(assets)
      .then(async (kit) => {
        const waits: Promise<void>[] = [];
        // Both looks on the GPU, so the колпак at 00:00 31.12 (and the cap back at 2.01) never waits for a picture.
        for (const c of [kit.character, ...Object.values(kit.faces), ...(kit.festive ? [kit.festive.character, ...Object.values(kit.festive.faces)] : [])]) {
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
