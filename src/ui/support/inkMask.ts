import { MASK_N } from '../../model/supportWall';

/** Pixels per mask cell side when the picture is read: enough to catch a thin line. */
const SUB = 4;

/**
 * A sticker's drawn shape for the wall (see supportWall MASK_N): a cell counts as drawn when any of
 * its pixels is not quite see-through. Read from the picture itself, PNG or SVG.
 */
export async function inkMask(src: Blob | string): Promise<string> {
  const side = MASK_N * SUB;
  const url = typeof src === 'string' ? src : URL.createObjectURL(src);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = side;
    canvas.height = side;
    const g = canvas.getContext('2d', { willReadFrequently: true });
    if (!g) return 'f'.repeat((MASK_N * MASK_N) / 4);
    g.drawImage(img, 0, 0, side, side);
    const alpha = g.getImageData(0, 0, side, side).data;
    let hex = '';
    let nibble = 0;
    for (let i = 0; i < MASK_N * MASK_N; i++) {
      const cx = (i % MASK_N) * SUB;
      const cy = Math.floor(i / MASK_N) * SUB;
      let on = 0;
      for (let y = cy; y < cy + SUB && !on; y++) for (let x = cx; x < cx + SUB && !on; x++) if (alpha[(y * side + x) * 4 + 3]! > 12) on = 1;
      nibble = (nibble << 1) | on;
      if ((i & 3) === 3) {
        hex += nibble.toString(16);
        nibble = 0;
      }
    }
    return hex;
  } finally {
    if (typeof src !== 'string') URL.revokeObjectURL(url);
  }
}
