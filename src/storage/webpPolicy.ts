/** Drawings and pixel art have few colours: lossy encoding would smear exactly what makes them. */
export const FLAT_COLOURS = 256;

/** Whether a picture has at most {@link FLAT_COLOURS} different RGBA values. */
export function isFlat(rgba: Uint8ClampedArray): boolean {
  const seen = new Set<number>();
  for (let i = 0; i < rgba.length; i += 4) {
    seen.add((rgba[i]! << 24) | (rgba[i + 1]! << 16) | (rgba[i + 2]! << 8) | rgba[i + 3]!);
    if (seen.size > FLAT_COLOURS) return false;
  }
  return true;
}

export const FLAT_WEBP = { lossless: 1, exact: 1, quality: 100, method: 4 };
/** Pictures with many colours lose a little in colour; their transparency is kept exactly. */
export const PHOTO_WEBP = { quality: 90, alpha_quality: 100, method: 4 };

/** The check of an encoded picture: every value of a lossless one, the transparency of a lossy one. */
export function sameAfterEncoding(a: ImageData, b: ImageData, flat: boolean): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  const step = flat ? 1 : 4;
  for (let i = flat ? 0 : 3; i < a.data.length; i += step) if (a.data[i] !== b.data[i]) return false;
  return true;
}
