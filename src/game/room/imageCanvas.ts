import type { AssetStore } from '../../storage/AssetStore';

/**
 * A stored picture drawn onto a canvas no bigger than `maxSide` on its longer side.
 * `missing`: not here yet (still travelling from the room); null: the file does not decode.
 */
export async function loadImageCanvas(assets: AssetStore, assetId: string, maxSide: number, smooth = true): Promise<HTMLCanvasElement | 'missing' | null> {
  const blob = await assets.getBlob(assetId);
  if (!blob) return 'missing';
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return null;
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = smooth;
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas;
}
