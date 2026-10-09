import { useEffect, useState } from 'react';
import { fontRefAsset, type FontRef, type ProfileData } from '../../model/profile';
import type { AssetStore } from '../../storage/AssetStore';

/**
 * Fonts a profile can use. The ready-made ones come with the game (all with Cyrillic, all under
 * the SIL Open Font License 1.1) and load only when shown; the classic ones are the device's own
 * (Arial, Times New Roman…), with a close relative where the device lacks them; a file of your
 * own is an uploaded asset.
 */
export const FONT_GROUPS: readonly { id: 'pixel' | 'hand' | 'serif' | 'display' | 'system'; fonts: readonly { id: string; family: string; stack?: string; load?: () => Promise<unknown> }[] }[] = [
  {
    id: 'pixel',
    fonts: [
      { id: 'press-start-2p', family: 'Press Start 2P', load: () => import('@fontsource/press-start-2p/400.css') },
      { id: 'pixelify-sans', family: 'Pixelify Sans', load: () => import('@fontsource/pixelify-sans/400.css') },
      { id: 'tiny5', family: 'Tiny5', load: () => import('@fontsource/tiny5/400.css') },
      { id: 'handjet', family: 'Handjet', load: () => import('@fontsource/handjet/400.css') },
    ],
  },
  {
    id: 'hand',
    fonts: [
      { id: 'caveat', family: 'Caveat', load: () => import('@fontsource/caveat/400.css') },
      { id: 'marck-script', family: 'Marck Script', load: () => import('@fontsource/marck-script/400.css') },
      { id: 'neucha', family: 'Neucha', load: () => import('@fontsource/neucha/400.css') },
      { id: 'amatic-sc', family: 'Amatic SC', load: () => import('@fontsource/amatic-sc/400.css') },
      { id: 'pacifico', family: 'Pacifico', load: () => import('@fontsource/pacifico/400.css') },
    ],
  },
  {
    id: 'serif',
    fonts: [
      { id: 'lora', family: 'Lora', load: () => import('@fontsource/lora/400.css') },
      { id: 'pt-serif', family: 'PT Serif', load: () => import('@fontsource/pt-serif/400.css') },
      { id: 'playfair-display', family: 'Playfair Display', load: () => import('@fontsource/playfair-display/400.css') },
      { id: 'cormorant-garamond', family: 'Cormorant Garamond', load: () => import('@fontsource/cormorant-garamond/400.css') },
    ],
  },
  {
    id: 'display',
    fonts: [
      { id: 'unbounded', family: 'Unbounded', load: () => import('@fontsource/unbounded/400.css') },
      { id: 'comfortaa', family: 'Comfortaa', load: () => import('@fontsource/comfortaa/400.css') },
      { id: 'rubik', family: 'Rubik', load: () => import('@fontsource/rubik/400.css') },
      { id: 'russo-one', family: 'Russo One', load: () => import('@fontsource/russo-one/400.css') },
      { id: 'rubik-mono-one', family: 'Rubik Mono One', load: () => import('@fontsource/rubik-mono-one/400.css') },
      { id: 'lobster', family: 'Lobster', load: () => import('@fontsource/lobster/400.css') },
      { id: 'montserrat-alternates', family: 'Montserrat Alternates', load: () => import('@fontsource/montserrat-alternates/400.css') },
      { id: 'jetbrains-mono', family: 'JetBrains Mono', load: () => import('@fontsource/jetbrains-mono/400.css') },
    ],
  },
  {
    id: 'system',
    fonts: [
      { id: 'arial', family: 'Arial', stack: 'Arial, "Liberation Sans", Helvetica, sans-serif' },
      { id: 'times', family: 'Times New Roman', stack: '"Times New Roman", "Liberation Serif", Times, serif' },
      { id: 'impact', family: 'Impact', stack: 'Impact, "Anton", "Arial Narrow Bold", sans-serif' },
      { id: 'georgia', family: 'Georgia', stack: 'Georgia, "DejaVu Serif", serif' },
      { id: 'verdana', family: 'Verdana', stack: 'Verdana, "DejaVu Sans", sans-serif' },
      { id: 'tahoma', family: 'Tahoma', stack: 'Tahoma, Verdana, sans-serif' },
      { id: 'courier', family: 'Courier New', stack: '"Courier New", "Liberation Mono", Courier, monospace' },
      { id: 'comic', family: 'Comic Sans MS', stack: '"Comic Sans MS", "Comic Neue", cursive' },
    ],
  },
];

const byId = new Map(FONT_GROUPS.flatMap((g) => g.fonts.map((f) => [f.id, f] as const)));

/** The CSS family a file of your own is registered under. */
export const fileFamily = (asset: string) => `pf-font-${asset.slice(0, 12)}`;

/** The CSS font-family for a reference (null: the game's own font). */
export function fontStack(ref: FontRef): string | null {
  if (ref === 'default') return null;
  const asset = fontRefAsset(ref);
  if (asset) return `"${fileFamily(asset)}", var(--font)`;
  const f = byId.get(ref.slice(2));
  if (!f) return null;
  return f.stack ?? `"${f.family}", var(--font)`;
}

const loaded = new Map<string, Promise<unknown>>();

/** Loads a ready-made font's styles once (its files come only for the letters shown). */
export function loadPreset(id: string): Promise<unknown> {
  const f = byId.get(id);
  if (!f?.load) return Promise.resolve();
  let p = loaded.get(id);
  if (!p) {
    p = f.load().catch(() => undefined);
    loaded.set(id, p);
  }
  return p;
}

const registered = new Map<string, Promise<boolean>>();

/** Registers an uploaded font file with the page; false when it isn't a usable font. */
export function registerFileFont(assets: AssetStore, asset: string): Promise<boolean> {
  let p = registered.get(asset);
  if (!p) {
    p = (async () => {
      await assets.ensure([asset]).catch(() => undefined);
      const blob = await assets.getBlob(asset);
      if (!blob) return false;
      try {
        const face = new FontFace(fileFamily(asset), await blob.arrayBuffer());
        await face.load();
        document.fonts.add(face);
        return true;
      } catch {
        return false;
      }
    })();
    registered.set(asset, p);
    // A failed attempt (not downloaded yet) may be retried later.
    void p.then((ok) => !ok && registered.delete(asset));
  }
  return p;
}

/** Makes every font a profile uses available; re-renders once they are in. */
export function useProfileFonts(profile: ProfileData, assets: AssetStore): void {
  useFonts(Object.values(profile.fonts), assets);
}

/** Makes these fonts available (ready-made ones loaded, files of one's own registered); re-renders once they are in. */
export function useFonts(fonts: readonly FontRef[], assets: AssetStore): void {
  const [, setTick] = useState(0);
  const refs = fonts.join(',');
  useEffect(() => {
    let alive = true;
    const jobs: Promise<unknown>[] = [];
    for (const ref of new Set(refs.split(','))) {
      if (ref.startsWith('p:')) jobs.push(loadPreset(ref.slice(2)));
      const asset = fontRefAsset(ref as FontRef);
      if (asset) jobs.push(registerFileFont(assets, asset));
    }
    void Promise.all(jobs).then(() => alive && setTick((n) => n + 1));
    return () => {
      alive = false;
    };
  }, [refs, assets]);
}

/** Checks a picked file really is a font the browser can use. */
export async function isUsableFont(file: Blob): Promise<boolean> {
  try {
    const face = new FontFace('pf-probe', await file.arrayBuffer());
    await face.load();
    return true;
  } catch {
    return false;
  }
}
