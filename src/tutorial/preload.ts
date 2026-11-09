import type { AssetStore } from '../storage/AssetStore';
import type { CharacterData } from '../types/character';
import type { Face } from './guide/cereteel';
import { loadCereteelKit } from './guide/cereteelSystem';
import kissUrl from '../content/tutorial/kiss.png?url';

export interface TutorialKit {
  character: CharacterData;
  faces: Partial<Record<Face, CharacterData>>;
  /** His kiss sticker's picture, in this browser's assets (its id), or null when it would not load. */
  kiss: string | null;
}

/**
 * Everything the tutorial's scenes need, fetched before the first one starts, so nothing loads
 * (and nothing stutters) while it plays: Церетэл's file and drawn faces, the fonts his bubbles use.
 * `progress` gets 0…1 as the parts arrive (the GPU warm-up of his textures is the caller's last part).
 */
export async function preloadTutorial(assets: AssetStore, progress: (p: number) => void): Promise<TutorialKit> {
  let done = 0;
  const step = (w: number) => progress((done += w));
  const fonts = Promise.all([
    document.fonts.load('20px "Buccaneer Cyr"', 'Анти-пустота'),
    document.fonts.load('400 14px "Inter Variable"', 'Церетэл'),
    document.fonts.load('650 14px "Inter Variable"', 'Церетэл'),
  ]).catch(() => undefined);
  void fonts.then(() => step(0.1));
  // Usually already in (the app fetches him as it starts).
  const { character, faces } = await loadCereteelKit(assets);
  step(0.6);
  const kiss = await loadKiss(assets);
  await fonts;
  return { character, faces, kiss };
}

/** The kiss sticker's picture, put into the local assets (it is uploaded from there when he sticks it). */
async function loadKiss(assets: AssetStore): Promise<string | null> {
  try {
    const blob = await (await fetch(kissUrl)).blob();
    return (await assets.importFile(blob, 'kiss.png', 'image', true)).id;
  } catch {
    return null;
  }
}
