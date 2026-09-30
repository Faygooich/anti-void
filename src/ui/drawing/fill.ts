/** How far a pixel's colour may be from the clicked one and still be filled (0…255 per channel, alpha counted). */
export const FILL_TOLERANCE = 40;

function differs(data: Uint8ClampedArray, i: number, r: number, g: number, b: number, a: number, tol: number): boolean {
  const da = data[i + 3]!;
  // Two see-through pixels are the same whatever colour they nominally hold.
  if (da === 0 && a === 0) return false;
  return Math.abs(data[i]! - r) > tol || Math.abs(data[i + 1]! - g) > tol || Math.abs(data[i + 2]! - b) > tol || Math.abs(da - a) > tol;
}

/**
 * The area a bucket fills from (x, y): every pixel reachable through left/right/up/down
 * neighbours that looks like the clicked one. 1 in the mask = fill.
 */
export function floodMask(data: Uint8ClampedArray, w: number, h: number, x: number, y: number, tol = FILL_TOLERANCE): Uint8Array {
  const mask = new Uint8Array(w * h);
  x = Math.floor(x);
  y = Math.floor(y);
  if (x < 0 || y < 0 || x >= w || y >= h) return mask;
  const s = (y * w + x) * 4;
  const r = data[s]!;
  const g = data[s + 1]!;
  const b = data[s + 2]!;
  const a = data[s + 3]!;
  const stack = [x, y];
  while (stack.length) {
    const py = stack.pop()!;
    let px = stack.pop()!;
    // Along the row to the left edge of the run, then fill rightwards, queueing rows above and below.
    while (px > 0 && !mask[py * w + px - 1] && !differs(data, (py * w + px - 1) * 4, r, g, b, a, tol)) px--;
    let upOpen = false;
    let downOpen = false;
    for (; px < w; px++) {
      const k = py * w + px;
      if (mask[k] || differs(data, k * 4, r, g, b, a, tol)) break;
      mask[k] = 1;
      if (py > 0) {
        const up = !mask[k - w] && !differs(data, (k - w) * 4, r, g, b, a, tol);
        if (up && !upOpen) stack.push(px, py - 1);
        upOpen = up;
      }
      if (py < h - 1) {
        const down = !mask[k + w] && !differs(data, (k + w) * 4, r, g, b, a, tol);
        if (down && !downOpen) stack.push(px, py + 1);
        downOpen = down;
      }
    }
  }
  return mask;
}

/** The mask grown by one pixel, so the fill tucks under a line's soft edge instead of leaving a halo. */
export function grow(mask: Uint8Array, w: number, h: number): Uint8Array {
  const out = mask.slice();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (mask[y * w + x]) continue;
      if ((x > 0 && mask[y * w + x - 1]) || (x < w - 1 && mask[y * w + x + 1]) || (y > 0 && mask[(y - 1) * w + x]) || (y < h - 1 && mask[(y + 1) * w + x])) out[y * w + x] = 1;
    }
  }
  return out;
}
