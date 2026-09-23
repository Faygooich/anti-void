import { frameRect } from '../../game/rendering/sprite';
import { spriteSourcePart } from '../../model/character';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';

/** Square side of the stored portrait, in pixels. */
const SIDE = 128;

/**
 * A small transparent PNG of a Матия's head — the portrait next to a guestbook entry, the same
 * face the "Мои Матии" list shows. Takes the head's first idle frame from its sprite sheet.
 */
export async function renderPortrait(character: CharacterData, assets: AssetStore): Promise<Blob | null> {
  const head = spriteSourcePart(character, 'head');
  const { assetId, frameCount, pixelArt, vertical } = head.sprite;
  if (!assetId) return null; // no head image: the entry shows the name's first letter
  await assets.ensure([assetId]);
  const blob = await assets.getBlob(assetId);
  if (!blob) return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  const frame = Math.min(Math.max(0, head.frames.idle[0] ?? 0), Math.max(0, frameCount - 1));
  const src = frameRect(vertical, frame, frameCount, bitmap.width, bitmap.height);
  const fw = src.w;
  const fh = src.h;
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = !pixelArt;
  const k = Math.min(SIDE / fw, SIDE / fh);
  const w = fw * k;
  const h = fh * k;
  ctx.translate(SIDE / 2, SIDE / 2);
  if (head.flipX) ctx.scale(-1, 1);
  ctx.drawImage(bitmap, src.x, src.y, fw, fh, -w / 2, -h / 2, w, h);
  bitmap.close();
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
}
