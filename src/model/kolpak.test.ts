import { describe, expect, it } from 'vitest';
import { KOLPAK_ART } from '../content/season/kolpak.gen';
import { createDefaultCharacter } from './character';
import { fitKolpak, kolpakAsAllowed, kolpakFitted, kolpakForNow } from './kolpak';
import { characterSchema } from './schemas';

const fitted = () => fitKolpak(createDefaultCharacter('М'), { x0: 28, y0: 20, x1: 228, y1: 220 });

describe('the New Year колпак', () => {
  it('is an empty switched-off slot on a new Матия and on files from before it', () => {
    const c = createDefaultCharacter('М');
    expect(c.parts.kolpak.enabled).toBe(false);
    expect(kolpakFitted(c)).toBe(false);
    const old = structuredClone(c) as unknown as { parts: Record<string, unknown> };
    delete old.parts.kolpak;
    const parsed = characterSchema.parse(old);
    expect(parsed.parts.kolpak.enabled).toBe(false);
    expect(parsed.parts.kolpak.sprite.assetId).toBeNull();
  });

  it('is fitted to the drawn head: brim 0.95 of its width, shown', () => {
    const c = fitted();
    const k = c.parts.kolpak;
    expect(kolpakFitted(c)).toBe(true);
    expect(k.enabled).toBe(true);
    expect(k.scale * KOLPAK_ART.brim).toBeCloseTo(0.95 * 200, 5);
    // the brim's middle over the head's middle, a little under its top (220 - 0.22·200 = 176)
    expect(k.offset.x).toBe(Math.round(128 - 0.5 * 256));
    expect(k.offset.y).toBe(Math.round(176 - 0.88 * 240));
    // fitted once: the owner's fit stays
    const moved = { ...c, parts: { ...c.parts, kolpak: { ...k, scale: 2 } } };
    expect(fitKolpak(moved, null)).toBe(moved);
  });

  it('comes off in a room for anyone the server has not given it to', () => {
    const c = fitted();
    expect(kolpakAsAllowed(c, false).parts.kolpak.enabled).toBe(false);
    expect(kolpakAsAllowed(c, false).parts.kolpak.sprite.assetId).toBeNull();
    expect(kolpakAsAllowed(createDefaultCharacter('М'), false).parts.kolpak.enabled).toBe(false);
  });

  it('keeps only the fit for its owner: the picture is always the author’s', () => {
    const c = fitted();
    const k = c.parts.kolpak;
    const forged = { ...c, parts: { ...c.parts, kolpak: { ...k, enabled: false, tilt: 30, scale: 99, flipX: true, mirrorOf: 'hat' as const, pivot: { x: 0, y: 0 }, sprite: { ...k.sprite, assetId: 'a'.repeat(64), frameWidth: 4000, frameCount: 9 }, anchor: { x: 0, y: 0 } } } };
    const out = kolpakAsAllowed(forged, true).parts.kolpak;
    expect(out.enabled).toBe(false);
    expect(out.tilt).toBe(30);
    expect(out.scale).toBe(4);
    expect(out.sprite.assetId).toBe(KOLPAK_ART.assetId);
    expect(out.sprite.frameWidth).toBe(KOLPAK_ART.w);
    expect(out.sprite.frameCount).toBe(1);
    expect(out.flipX).toBe(false);
    expect(out.mirrorOf).toBeNull();
    expect(out.pivot).toBeUndefined();
    expect(out.anchor).toEqual({ x: KOLPAK_ART.anchor.x, y: KOLPAK_ART.anchor.y });
  });

  it('is drawn only in the gifts’ window', () => {
    const c = fitted();
    expect(kolpakForNow(c, true)).toBe(c);
    expect(kolpakForNow(c, false).parts.kolpak.enabled).toBe(false);
    const hidden = { ...c, parts: { ...c.parts, kolpak: { ...c.parts.kolpak, enabled: false } } };
    expect(kolpakForNow(hidden, true)).toBe(hidden);
  });
});
