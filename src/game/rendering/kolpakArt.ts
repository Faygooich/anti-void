import { KOLPAK_ART } from '../../content/season/kolpak.gen';
import type { AssetStore } from '../../storage/AssetStore';
import kolpakUrl from '../../content/season/kolpak/player.png?url';

/**
 * The players' New Year колпак (model/kolpak.ts) is drawn from the picture bundled with the game:
 * put into the local asset store under its sha256 the first time a Матия wearing it is drawn, so a
 * room never has to send it (and nobody can send another one under its name).
 */
const putting = new WeakMap<AssetStore, Promise<void>>();

export function ensureKolpakArt(assets: AssetStore): Promise<void> {
  let job = putting.get(assets);
  if (!job) {
    job = (async () => {
      if (await assets.has(KOLPAK_ART.assetId)) return;
      const bytes = new Uint8Array(await (await fetch(kolpakUrl)).arrayBuffer());
      await assets.put(KOLPAK_ART.assetId, 'image/png', bytes);
    })().catch(() => {
      putting.delete(assets);
    });
    putting.set(assets, job);
  }
  return job;
}
