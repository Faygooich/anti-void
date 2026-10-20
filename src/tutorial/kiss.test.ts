import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { stickerPlaceSchema } from '../model/stickers';
import { KISS_CAPTION, KISS_DRAWING, KISS_PLACE } from './kiss';

describe('Церетэл\'s kiss sticker', () => {
  it('is the picture the server lets through', () => {
    const bytes = readFileSync(new URL('../content/tutorial/kiss.png', import.meta.url));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(KISS_DRAWING);
  });

  it('sits where a sticker may', () => {
    expect(stickerPlaceSchema.safeParse(KISS_PLACE).success).toBe(true);
    for (const c of Object.values(KISS_CAPTION)) expect(c.length).toBeLessThanOrEqual(80);
  });
});
