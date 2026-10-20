import fileUrl from '../../content/tutorial/cereteel.subspace?url';
import { readSubspace } from '../../fileformat/readSubspace';
import type { AssetRepository } from '../../network/assetTransfer';
import type { CharacterData } from '../../types/character';
import { sha256Hex } from '../../utils/hash';

/**
 * Церетэл as the tutorial shows him: the author's own character file (a copy of
 * D:\Скачаные\matia(3).subspace, never edited here), his sprites put into the asset store.
 */
let loading: Promise<CharacterData> | null = null;

export function loadCereteel(assets: AssetRepository): Promise<CharacterData> {
  loading ??= (async () => {
    const res = await fetch(fileUrl);
    if (!res.ok) throw new Error(`cereteel: ${res.status}`);
    const read = await readSubspace(await res.blob(), assets);
    if (!read.character) throw new Error('cereteel: no character in the file');
    return read.character;
  })().catch((e: unknown) => {
    loading = null;
    throw e;
  });
  return loading;
}

/** His faces besides the usual one: the head drawn another way, shown for a moment. */
export type Face = 'wink' | 'winkMirror' | 'squint';

/**
 * The drawn faces in src/content/tutorial/faces/ (wink.png, wink-mirror.png - the other eye, for when
 * his picture is flipped - and squint.png): the same canvas as his
 * head (771×623, the head in the same place). A face not drawn yet is his usual head.
 */
const FACE_URLS = import.meta.glob('../../content/tutorial/faces/*.png', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/** His character with the head swapped for each drawn face (faces not drawn yet are left out). */
export async function loadFaces(assets: AssetRepository, base: CharacterData): Promise<Partial<Record<Face, CharacterData>>> {
  const out: Partial<Record<Face, CharacterData>> = {};
  const files: Record<Face, string> = { wink: 'wink', winkMirror: 'wink-mirror', squint: 'squint' };
  for (const face of ['wink', 'winkMirror', 'squint'] as const) {
    const url = Object.entries(FACE_URLS).find(([path]) => path.endsWith(`/${files[face]}.png`))?.[1];
    if (!url) continue;
    const blob = await (await fetch(url)).blob();
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const id = await sha256Hex(bytes);
    await assets.put(id, 'image/png', bytes);
    const bmp = await createImageBitmap(blob);
    const head = base.parts.head;
    out[face] = { ...base, parts: { ...base.parts, head: { ...head, sprite: { ...head.sprite, assetId: id, frameWidth: bmp.width, frameHeight: bmp.height, frameCount: 1 } } } };
    bmp.close();
  }
  return out;
}

/** A stage direction of the author's that is a face: «(подмигивает)», «(щурится ...)». */
export function faceFor(cue: string): { face: Face; ms: number } | null {
  if (/подмиг|wink/i.test(cue)) return { face: 'wink', ms: 500 };
  if (/щур|squint/i.test(cue)) return { face: 'squint', ms: 1600 };
  return null;
}
