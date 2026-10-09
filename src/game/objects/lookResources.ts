import { fontRefAsset, type FontRef } from '../../model/profile';
import type { AssetStore } from '../../storage/AssetStore';
import { fontStack, loadPreset, registerFileFont } from '../../ui/profile/fonts';

/** Letters fetched ahead for a font (its files come per alphabet). */
const SAMPLE = 'АБВабвЁё ABCabc 0123';

/**
 * The pictures and fonts looks are painted with on canvases (signs, boards): loaded on first ask,
 * null or the fallback face until then; `version` grows whenever one comes in, so a canvas keyed
 * on it is drawn again.
 */
export class LookResources {
  version = 0;
  private readonly images = new Map<string, HTMLImageElement | 'loading' | 'failed'>();
  private readonly fonts = new Map<string, 'loading' | 'ready'>();

  constructor(private readonly assets: AssetStore) {}

  image(id: string): HTMLImageElement | null {
    const got = this.images.get(id);
    if (got instanceof HTMLImageElement) return got;
    if (!got) {
      this.images.set(id, 'loading');
      void (async () => {
        await this.assets.ensure([id]).catch(() => undefined);
        const url = await this.assets.url(id);
        if (!url) return this.failed(id);
        const img = new Image();
        img.src = url;
        try {
          await img.decode();
          this.images.set(id, img);
          this.version++;
        } catch {
          this.failed(id);
        }
      })();
    }
    return null;
  }

  /** Not there yet (still on its way from the room): asked again a little later. */
  private failed(id: string): void {
    this.images.set(id, 'failed');
    setTimeout(() => this.images.delete(id), 5000);
  }

  /** The canvas font-family for a reference; `fallback` is the thing's own face (and stands in while one loads). */
  family(ref: FontRef, fallback: string): string {
    const stack = fontStack(ref);
    if (!stack) return fallback;
    const family = stack.replace('var(--font)', fallback);
    if (!this.fonts.has(ref)) {
      this.fonts.set(ref, 'loading');
      void (async () => {
        const asset = fontRefAsset(ref);
        if (asset) await registerFileFont(this.assets, asset);
        else await loadPreset(ref.slice(2));
        await document.fonts?.load(`32px ${family}`, SAMPLE).catch(() => undefined);
        this.fonts.set(ref, 'ready');
        this.version++;
      })();
    }
    return family;
  }
}
