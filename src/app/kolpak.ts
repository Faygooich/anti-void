import { fitKolpak, kolpakFitted, type HeadBox } from '../model/kolpak';
import type { AssetStore } from '../storage/AssetStore';
import type { CharacterData } from '../types/character';
import { Store } from '../utils/emitter';

/**
 * Whether this account wears the New Year колпак (model/kolpak.ts), as the server said on sign-in
 * (/api/me `kolpak`) or when the first gift gave it. Only decides what its own Матии are given; a
 * room takes it off anyone the server hasn't given it to.
 */
export const ownsKolpak = new Store<boolean>(false);

/** Puts the колпак on the player's Матии now (AppController.wearKolpak); the gift's scene calls it as the hat lands. */
let wearer: (() => Promise<void>) | null = null;
export function setKolpakWearer(fn: (() => Promise<void>) | null): void {
  wearer = fn;
}
export function wearKolpakNow(): Promise<void> {
  return wearer ? wearer() : Promise.resolve();
}

/** The opaque box of a head's first frame, source px from the bottom-left; null without a picture. */
export async function headBox(assets: AssetStore, c: CharacterData): Promise<HeadBox | null> {
  const sp = c.parts.head.sprite;
  if (!sp.assetId) return null;
  const blob = await assets.getBlob(sp.assetId).catch(() => null);
  if (!blob) return null;
  const bmp = await createImageBitmap(blob).catch(() => null);
  if (!bmp) return null;
  const w = sp.frameWidth;
  const h = sp.frameHeight;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return null;
  // The first frame is the sheet's top-left one (frames run across, or down when `vertical`).
  g.drawImage(bmp, 0, 0, w, h, 0, 0, w, h);
  bmp.close();
  const data = g.getImageData(0, 0, w, h).data;
  let x0 = w;
  let x1 = -1;
  let y0 = h;
  let y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (data[(y * w + x) * 4 + 3]! > 40) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (x1 < 0) return null;
  // Rows count from the top in the picture, from the bottom in the part.
  return { x0, x1: x1 + 1, y0: h - (y1 + 1), y1: h - y0 };
}

/** The Матии that haven't had the колпак, fitted to their heads; the rest as they were. */
export async function fitAll(assets: AssetStore, list: readonly CharacterData[]): Promise<{ list: CharacterData[]; changed: CharacterData[] }> {
  const changed: CharacterData[] = [];
  const out: CharacterData[] = [];
  for (const c of list) {
    if (kolpakFitted(c)) {
      out.push(c);
      continue;
    }
    const fitted = fitKolpak(c, await headBox(assets, c));
    changed.push(fitted);
    out.push(fitted);
  }
  return { list: out, changed };
}
