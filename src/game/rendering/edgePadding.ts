/** Texels this transparent (of 255) have no colour worth keeping: reading a canvas back rounds it away. */
const CLEAR_ALPHA = 8;

interface Level {
  /** RGB, and in A how much of the texel the visible picture covers (255 = all of it). */
  c: Uint8ClampedArray;
  w: number;
  h: number;
}

/**
 * Gives every fully transparent texel the colour of the visible texels nearest to it, alpha left as
 * it is. Editors and browsers leave white or black in transparent pixels; smooth filtering and
 * mipmaps blend that into the edge, which then shows as a light rim against anything dark (or a
 * dark one against anything light). Pull-push: a pyramid of coverage-weighted mean colours is
 * built down to one texel, then each level fills its gaps from the coarser one above it.
 * Returns false when there was nothing to fill (no transparent texels, or nothing visible).
 */
export function padTransparent(data: Uint8ClampedArray, w: number, h: number): boolean {
  let clear = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i]! < CLEAR_ALPHA) {
      clear = true;
      break;
    }
  }
  if (!clear) return false;

  // Pull. Level 0 is the picture itself; its weights are its alpha, minus the clear texels.
  const levels: Level[] = [{ c: data, w, h }];
  while (levels.at(-1)!.w > 1 || levels.at(-1)!.h > 1) {
    const src = levels.at(-1)!;
    const first = levels.length === 1;
    const pw = Math.ceil(src.w / 2);
    const ph = Math.ceil(src.h / 2);
    const c = new Uint8ClampedArray(pw * ph * 4);
    for (let y = 0; y < ph; y++) {
      for (let x = 0; x < pw; x++) {
        let r = 0;
        let g = 0;
        let b = 0;
        let wt = 0;
        for (let dy = 0; dy < 2; dy++) {
          const sy = y * 2 + dy;
          if (sy >= src.h) break;
          for (let dx = 0; dx < 2; dx++) {
            const sx = x * 2 + dx;
            if (sx >= src.w) break;
            const i = (sy * src.w + sx) * 4;
            const a = src.c[i + 3]!;
            const k = first && a < CLEAR_ALPHA ? 0 : a;
            r += src.c[i]! * k;
            g += src.c[i + 1]! * k;
            b += src.c[i + 2]! * k;
            wt += k;
          }
        }
        if (!wt) continue;
        const o = (y * pw + x) * 4;
        c[o] = r / wt;
        c[o + 1] = g / wt;
        c[o + 2] = b / wt;
        c[o + 3] = wt;
      }
    }
    levels.push({ c, w: pw, h: ph });
  }
  if (!levels.at(-1)!.c[3]) return false; // nothing visible at all

  // Push, coarse to fine: a texel only partly covered takes the rest of its colour from above.
  for (let l = levels.length - 2; l >= 0; l--) {
    const { c, w: lw, h: lh } = levels[l]!;
    const up = levels[l + 1]!;
    for (let y = 0; y < lh; y++) {
      for (let x = 0; x < lw; x++) {
        const i = (y * lw + x) * 4;
        const a = c[i + 3]!;
        const p = ((y >> 1) * up.w + (x >> 1)) * 4;
        if (l === 0) {
          // The picture itself: only the clear texels change, and only their colour.
          if (a >= CLEAR_ALPHA) continue;
          c[i] = up.c[p]!;
          c[i + 1] = up.c[p + 1]!;
          c[i + 2] = up.c[p + 2]!;
          continue;
        }
        if (a === 255) continue;
        const k = a / 255;
        c[i] = c[i]! * k + up.c[p]! * (1 - k);
        c[i + 1] = c[i + 1]! * k + up.c[p + 1]! * (1 - k);
        c[i + 2] = c[i + 2]! * k + up.c[p + 2]! * (1 - k);
        c[i + 3] = 255;
      }
    }
  }
  return true;
}

/**
 * The pixels of `source` with the colour under their transparent parts filled in (see
 * padTransparent), ready to be a texture's image. Null if the picture can't be read.
 */
export function paddedPixels(source: CanvasImageSource, w: number, h: number): ImageData | null {
  if (!w || !h) return null;
  try {
    const cv = document.createElement('canvas');
    cv.width = w;
    cv.height = h;
    const g = cv.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(source, 0, 0, w, h);
    const pixels = g.getImageData(0, 0, w, h);
    padTransparent(pixels.data, w, h);
    return pixels;
  } catch {
    return null; // unreadable (cross-origin, or too big for a canvas)
  }
}
