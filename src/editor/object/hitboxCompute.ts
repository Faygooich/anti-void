import { decodeGif, isGif, type DecodedGif } from '../../game/rendering/gif';
import { frameRect } from '../../game/rendering/sprite';
import { alphaGrid, fitRects } from '../../model/hitbox';
import type { AssetStore } from '../../storage/AssetStore';
import type { SpriteSheet } from '../../types/assets';
import type { HitRect } from '../../types/subspace';

/** Decoded GIFs by asset id: the "is it animated?" check and AUTO share one decode. */
const decoded = new Map<string, Promise<DecodedGif | null>>();
const CACHE_SIZE = 4;

function decodeAsset(assets: AssetStore, id: string): Promise<DecodedGif | null> {
  let job = decoded.get(id);
  if (!job) {
    job = (async () => {
      const blob = await assets.getBlob(id);
      if (!blob) return null;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      return isGif(bytes) ? decodeGif(bytes) : null;
    })().catch(() => null);
    decoded.set(id, job);
    // Frames of big GIFs are large: keep only the last few.
    while (decoded.size > CACHE_SIZE) decoded.delete(decoded.keys().next().value!);
  }
  return job;
}

/** Whether an asset is an animated GIF (it then animates by itself, frame count 1). */
export async function isAnimatedGif(assets: AssetStore, id: string): Promise<boolean> {
  return (await decodeAsset(assets, id)) !== null;
}

/**
 * AUTO hitbox: reads the artwork's alpha channel (every frame of a sheet or a GIF, so the box
 * covers the whole animation) and fits a few rectangles around the opaque pixels. Never throws:
 * artwork it can't read gets no rectangles (= the whole sprite).
 */
export async function computeAutoRects(assets: AssetStore, sprite: SpriteSheet): Promise<HitRect[]> {
  if (!sprite.assetId) return [];
  try {
    const gif = await decodeAsset(assets, sprite.assetId);
    if (gif) {
      const { grid, gw, gh } = alphaGrid(
        gif.frames.map((data) => ({ data, width: gif.width, height: gif.height })),
        gif.width,
        gif.height,
      );
      return fitRects(grid, gw, gh);
    }
    const blob = await assets.getBlob(sprite.assetId);
    if (!blob) return [];
    const bmp = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width;
    canvas.height = bmp.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(bmp, 0, 0);
    bmp.close();
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const count = Math.max(1, sprite.frameCount);
    const frames = Array.from({ length: count }, (_, i) => {
      const r = frameRect(sprite.vertical, i, count, canvas.width, canvas.height);
      return { data, width: Math.floor(r.w), height: Math.floor(r.h), x0: Math.floor(r.x), y0: Math.floor(r.y), stride: canvas.width };
    });
    const { grid, gw, gh } = alphaGrid(frames, frames[0]!.width, frames[0]!.height);
    return fitRects(grid, gw, gh);
  } catch {
    return [];
  }
}
