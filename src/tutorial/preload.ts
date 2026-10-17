import type { AssetRepository } from '../network/assetTransfer';
import type { CharacterData } from '../types/character';
import { loadCereteel, loadFaces, type Face } from './guide/cereteel';

export interface TutorialKit {
  character: CharacterData;
  faces: Partial<Record<Face, CharacterData>>;
}

/**
 * Everything the tutorial's scenes need, fetched before the first one starts, so nothing loads
 * (and nothing stutters) while it plays: Церетэл's file and drawn faces, the fonts his bubbles use.
 * `progress` gets 0…1 as the parts arrive (the GPU warm-up of his textures is the caller's last part).
 */
export async function preloadTutorial(assets: AssetRepository, progress: (p: number) => void): Promise<TutorialKit> {
  let done = 0;
  const step = (w: number) => progress((done += w));
  const fonts = Promise.all([
    document.fonts.load('20px "Buccaneer Cyr"', 'Анти-пустота'),
    document.fonts.load('400 14px "Inter Variable"', 'Церетэл'),
    document.fonts.load('650 14px "Inter Variable"', 'Церетэл'),
  ]).catch(() => undefined);
  void fonts.then(() => step(0.1));
  const character = await loadCereteel(assets);
  step(0.45);
  const faces = await loadFaces(assets, character);
  step(0.15);
  await fonts;
  return { character, faces };
}
