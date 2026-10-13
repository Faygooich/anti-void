import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { glyphStrokes } from './glyphInk';

describe('glyphInk', () => {
  it('draws by hand every sign the emotes and activities use, and writes only digits', () => {
    const files = ['./emotes.ts', './activity/diva.ts', './activity/funny.ts', './activity/kit.ts', './activity/mime.ts', './activity/energetic.ts', './activity/counter.ts', './activity/grandpa.ts', './activity/sleepy.ts'];
    const src = files.map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
    const texts = new Set<string>();
    for (const m of src.matchAll(/kind: 'glyph', text: '([^']+)'/g)) texts.add(m[1]!);
    for (const m of src.matchAll(/\[('[^\]]+')\]\[n % \d+\]/g)) for (const s of m[1]!.matchAll(/'([^']+)'/g)) texts.add(s[1]!);
    expect(texts.size).toBeGreaterThan(8);
    const written = [...texts].filter((t) => !glyphStrokes(t));
    expect(written.every((t) => /^\d+$/.test(t))).toBe(true);
  });

  it('keeps every stroke inside the 128px canvas', () => {
    for (const t of ['♥', 'z', '!', '?', '✦', '♪', '…', '+', '×', '=', '−']) {
      for (const s of glyphStrokes(t)!) for (const [x, y] of s) expect(x >= 8 && x <= 120 && y >= 8 && y <= 120, `${t} ${x},${y}`).toBe(true);
    }
  });
});
