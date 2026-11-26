import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE, MAX_SHEET_FRAMES } from '../config/character';
import { imageSize } from '../storage/AssetStore';

export type ImageCheck =
  | { ok: true; width: number; height: number; frames: number }
  | { ok: false; reason: 'unreadable' | 'tooBig' | 'tooLarge' }
  | { ok: false; reason: 'wrongSize' | 'tooManyFrames'; width: number; height: number };

const ACCEPTED = /^image\/(png|webp|jpeg|gif|svg\+xml)$/;

/**
 * A picture with a side above `limit` is shrunk (proportionally) so its longer side is `limit`.
 * Anything else (small enough, a GIF that a canvas would flatten, unreadable) comes back as is.
 */
export async function shrinkToLimit(file: File, limit: number): Promise<File> {
  if (file.type === 'image/gif' || file.type === 'image/svg+xml' || file.size > MAX_IMAGE_BYTES) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const longest = Math.max(bitmap.width, bitmap.height);
    if (longest <= limit) {
      bitmap.close();
      return file;
    }
    const k = limit / longest;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * k));
    canvas.height = Math.max(1, Math.round(bitmap.height * k));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      bitmap.close();
      return file;
    }
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.png', { type: 'image/png' });
  } catch {
    return file;
  }
}

/** Decodes the file and checks it can be used at all (type, bytes, pixel dimensions). */
export async function inspectImage(file: File): Promise<{ ok: true; width: number; height: number } | { ok: false; reason: 'unreadable' | 'tooBig' | 'tooLarge' }> {
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, reason: 'tooBig' };
  if (file.type && !ACCEPTED.test(file.type)) return { ok: false, reason: 'unreadable' };
  try {
    const { width, height } = await imageSize(file);
    if (!width || !height) return { ok: false, reason: 'unreadable' };
    if (width > MAX_IMAGE_SIDE || height > MAX_IMAGE_SIDE) return { ok: false, reason: 'tooLarge' };
    return { ok: true, width, height };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
}

/**
 * A body-part image must be exactly one frame (`frameW × frameH`) or a horizontal sheet of
 * whole frames (`N·frameW × frameH`).
 */
export function checkSheet(width: number, height: number, frameW: number, frameH: number, vertical = false): ImageCheck {
  const [along, across, frameAlong, frameAcross] = vertical ? [height, width, frameH, frameW] : [width, height, frameW, frameH];
  if (across !== frameAcross || along % frameAlong !== 0) return { ok: false, reason: 'wrongSize', width, height };
  const frames = along / frameAlong;
  if (frames > MAX_SHEET_FRAMES) return { ok: false, reason: 'tooManyFrames', width, height };
  return { ok: true, width, height, frames };
}

/** Objects are freer: any image, optionally split into `frames` equal columns (or rows). */
export function checkObjectSheet(width: number, height: number, frames: number, vertical = false): ImageCheck {
  if (frames < 1 || frames > MAX_SHEET_FRAMES) return { ok: false, reason: 'tooManyFrames', width, height };
  if ((vertical ? height : width) % frames !== 0) return { ok: false, reason: 'wrongSize', width, height };
  return { ok: true, width, height, frames };
}
