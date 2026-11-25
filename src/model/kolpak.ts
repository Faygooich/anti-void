import { KOLPAK_ART } from '../content/season/kolpak.gen';
import type { BodyPartData, CharacterData } from '../types/character';
import { defaultPart } from './character';
import { photoOpenAt } from './season';
import { SKELETON } from './skeleton';

/**
 * The New Year колпак: the author's drawing, given with the first gift of the 2027 event and worn
 * until 5.01 00:00 Moscow (the gifts' end). It is a part of the Матия (`parts.kolpak`), so every
 * Матия keeps its own fit: shown or hidden, size, shift and tilt. The picture is always the author's:
 * whatever a file says, the part is drawn from KOLPAK_ART, and the room takes it off anyone the
 * server hasn't given it to.
 */

/** The size the player may give it, against the fitted one's picture px. */
export const KOLPAK_SCALE = { min: 0.05, max: 4 } as const;

/** Whether the колпак can be worn at this instant (the gifts' window, 31.12 to 4.01). */
export const kolpakSeasonAt = (ms: number): boolean => photoOpenAt(ms);

/** Whether this Матия has had the колпак fitted (then `enabled` is only shown or hidden). */
export const kolpakFitted = (c: CharacterData): boolean => c.parts.kolpak?.sprite.assetId === KOLPAK_ART.assetId;

/** The колпак part with only what the player may change kept: shown, size, shift, tilt. */
function onlyTheFit(p: BodyPartData): BodyPartData {
  const base = defaultPart('kolpak');
  const n = (v: unknown, min: number, max: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : d);
  return {
    ...base,
    enabled: p.enabled === true,
    sprite: { ...base.sprite, assetId: KOLPAK_ART.assetId, frameWidth: KOLPAK_ART.w, frameHeight: KOLPAK_ART.h, frameCount: 1, pixelArt: false },
    anchor: { ...SKELETON.kolpak.anchor },
    tilt: n(p.tilt, -180, 180, 0),
    offset: { x: n(p.offset?.x, -2000, 2000, 0), y: n(p.offset?.y, -2000, 2000, 0) },
    scale: n(p.scale, KOLPAK_SCALE.min, KOLPAK_SCALE.max, 1),
  };
}

/**
 * The колпак as the room lets it be: the owner's fit on the author's picture, or (for anyone the
 * server hasn't given it to) the empty switched-off slot. The same object back when nothing changes.
 */
export function kolpakAsAllowed(c: CharacterData, owns: boolean): CharacterData {
  const p = c.parts.kolpak;
  const fitted = !!p && p.sprite.assetId !== null;
  if (!owns || !fitted) {
    if (p && !p.enabled && p.sprite.assetId === null) return c;
    return { ...c, parts: { ...c.parts, kolpak: defaultPart('kolpak') } };
  }
  return { ...c, parts: { ...c.parts, kolpak: onlyTheFit(p) } };
}

/** The opaque box of the head's picture (frame 0), source px from the bottom-left; null = no picture. */
export interface HeadBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** How the brim sits on a head: its width against the head's drawn width, how far down from the top. */
const FIT = { width: 0.95, down: 0.22 } as const;

/** The size the player may give it in the editor, against the fit to the head (the author, 2026-11-25). */
export const KOLPAK_SIZE = { min: 0.3, max: 2.5 } as const;

/**
 * Puts the колпак on a Матия that hasn't had it: sized to her drawn head (`box`, from the head's
 * picture) and sat on its crown. Shown. A Матия that has it already is left as she is.
 */
export function fitKolpak(c: CharacterData, box: HeadBox | null): CharacterData {
  if (kolpakFitted(c)) return c;
  return { ...c, parts: { ...c.parts, kolpak: kolpakFit(c, box) } };
}

/** The колпак as it sits on her head when fitted (shown, its size and place from the drawn head, no tilt). */
export function kolpakFit(c: CharacterData, box: HeadBox | null): BodyPartData {
  const head = c.parts.head;
  // Head px → character px: the head's own scale and the head-size slider (the колпак grows with it too).
  const hs = head.scale * c.proportions.headSize;
  const fw = head.sprite.frameWidth;
  const fh = head.sprite.frameHeight;
  const b = box && box.x1 > box.x0 && box.y1 > box.y0 ? box : { x0: 0, y0: 0, x1: fw, y1: fh };
  // The joint hangs at the bone's attach point on the head's frame; the brim's middle goes to a point
  // on the drawn head: its middle, a little under its top. Offsets are source px at the head's scale.
  const target = { x: (b.x0 + b.x1) / 2, y: b.y1 - FIT.down * (b.y1 - b.y0) };
  const attach = { x: SKELETON.kolpak.attach.x * fw, y: SKELETON.kolpak.attach.y * fh };
  const scale = (FIT.width * (b.x1 - b.x0) * head.scale) / KOLPAK_ART.brim;
  return onlyTheFit({
    ...defaultPart('kolpak'),
    enabled: true,
    scale,
    offset: { x: Math.round((target.x - attach.x) * hs), y: Math.round((target.y - attach.y) * hs) },
  });
}

/**
 * The Матия as she is drawn now: the колпак only while the gifts' window is open, and always on the
 * author's picture (a file can't swap it). The same object back when nothing changes.
 */
export function kolpakForNow(c: CharacterData, open: boolean): CharacterData {
  const p = c.parts.kolpak;
  if (!p?.enabled) return c;
  if (!open || p.sprite.assetId === null) return { ...c, parts: { ...c.parts, kolpak: { ...p, enabled: false } } };
  const fit = onlyTheFit(p);
  return p.sprite.assetId === fit.sprite.assetId && p.sprite.frameWidth === fit.sprite.frameWidth && p.sprite.frameHeight === fit.sprite.frameHeight && p.anchor.x === fit.anchor.x && p.anchor.y === fit.anchor.y && !p.pivot && !p.mirrorOf && !p.flipX && p.sprite.frameCount === 1
    ? c
    : { ...c, parts: { ...c.parts, kolpak: fit } };
}
