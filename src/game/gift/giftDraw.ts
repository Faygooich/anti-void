import { seasonArt } from '../../ui/season/seasonArt';
import { svgUrl } from '../../ui/season/pencil';
import { BOW_AT, EYES_MID_Y, GIFT_PART_NAMES, GIFT_PARTS, LID_OPEN, PX_PER_UNIT, type GiftPartName } from './giftParts';
import { giftPartSvg, giftStickerSvg, type ColorwayId } from './giftPencil';
import { BACK_ROW_SCALE, BOX_H, GiftRig, type LegGeo } from './giftRig';
import { segLength } from './giftParts';

/**
 * Draws the gift on a 2D canvas from its parts: the author's PNG where there is one
 * (src/content/season/gift/<name>.png), else the pencil placeholder. One drawer for every place
 * the gift shows up: the home screen draws straight onto its canvas, the room onto a billboard's.
 */

/** Every part's picture; `own` = the parts that are the author's drawings. */
export type GiftArt = Map<GiftPartName, HTMLImageElement> & { own?: Set<GiftPartName> };

const cache = new Map<string, GiftArt>();

/**
 * The author's drawing of a part: for one of the three gifts `gift/<gift>/<name>.png` (its own
 * colours), else `gift/<name>.png` shared by all three, else none.
 */
function ownArt(name: GiftPartName, colorway: ColorwayId): string | null {
  return seasonArt(`gift/${colorway}/${name}`) ?? seasonArt(`gift/${name}`);
}

/** Whether a part is the author's drawing (for the kit's checks and the demo's labels). */
export function isOwnArt(name: GiftPartName, colorway: ColorwayId = 'gift1'): boolean {
  return !!ownArt(name, colorway);
}

/** The URL a part is drawn from. */
export function giftPartUrl(name: GiftPartName, colorway: ColorwayId = 'gift1'): string {
  return ownArt(name, colorway) ?? svgUrl(giftPartSvg(name, colorway));
}

/**
 * The sticker on «Сёрфинг Сабспейсов» for a gift waiting in the subspaces: the author's
 * `gift/<gift>/sticker.png`, else `gift/sticker.png`, else the pencil placeholder.
 */
export function giftStickerUrl(colorway: ColorwayId = 'gift1'): string {
  return seasonArt(`gift/${colorway}/sticker`) ?? seasonArt('gift/sticker') ?? svgUrl(giftStickerSvg(colorway));
}

/** Every part's picture, loading; shared by all gifts of one colourway. */
export function giftArt(colorway: ColorwayId = 'gift1'): GiftArt {
  let art = cache.get(colorway);
  if (art) return art;
  art = new Map() as GiftArt;
  art.own = new Set(GIFT_PART_NAMES.filter((n) => !!ownArt(n, colorway)));
  for (const name of GIFT_PART_NAMES) {
    const img = new Image();
    img.decoding = 'async';
    img.src = giftPartUrl(name, colorway);
    art.set(name, img);
  }
  cache.set(colorway, art);
  return art;
}

/** Resolves once every part has loaded (or failed: a failed part is simply not drawn). */
export function giftArtReady(art: GiftArt): Promise<void> {
  const one = (img: HTMLImageElement) =>
    img.complete
      ? Promise.resolve()
      : new Promise<void>((res) => {
          img.addEventListener('load', () => res(), { once: true });
          img.addEventListener('error', () => res(), { once: true });
        });
  return Promise.all([...art.values()].map(one)).then(() => undefined);
}

const mips = new WeakMap<HTMLImageElement, CanvasImageSource[]>();

/** The picture halved step by step while it still stays at least as big as it is drawn (`on` = screen px per source px). */
function mip(img: HTMLImageElement, on: number): CanvasImageSource {
  if (on >= 0.5) return img;
  let levels = mips.get(img);
  if (!levels) mips.set(img, (levels = [img]));
  let level = 0;
  while (on * 2 ** (level + 1) <= 1 && level < 6) level++;
  for (let i = levels.length; i <= level; i++) {
    const prev = levels[i - 1]!;
    const w = Math.max(1, Math.round(img.naturalWidth / 2 ** i));
    const h = Math.max(1, Math.round(img.naturalHeight / 2 ** i));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d')!;
    x.imageSmoothingQuality = 'high';
    x.drawImage(prev, 0, 0, w, h);
    levels[i] = c;
  }
  return levels[level]!;
}

/** Draws one part hung by its pivot at the current origin; `sx`, `sy` scale it (1 = its rig size). */
function part(ctx: CanvasRenderingContext2D, art: GiftArt, name: GiftPartName, sx = 1, sy = 1): void {
  const img = art.get(name);
  if (!img || !img.complete || !img.naturalWidth) return;
  const p = GIFT_PARTS[name];
  const k = 1 / PX_PER_UNIT;
  ctx.save();
  ctx.scale(sx * k, sy * k);
  // The drawings are big (1280 px sheets): one jump down to a 60 px box makes the pencil line grainy.
  // So it is halved step by step first (a mipmap), as far as the screen needs.
  const m = ctx.getTransform();
  const on = Math.hypot(m.a, m.b) || 1;
  ctx.drawImage(mip(img, on), -p.pivot[0], -p.pivot[1], p.w, p.h);
  ctx.restore();
}

function legSeg(ctx: CanvasRenderingContext2D, art: GiftArt, name: GiftPartName, from: { x: number; y: number }, to: { x: number; y: number }, rowScale: number, upward: boolean, mirror: boolean): void {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const len = Math.hypot(dx, dy);
  const full = segLength(name as 'leg-front-upper');
  ctx.save();
  ctx.translate(from.x, from.y);
  // A thigh's picture points up from its pivot (the hip), a shin's down from its (the knee).
  ctx.rotate(upward ? Math.atan2(dx, -dy) : Math.atan2(-dx, dy));
  // The author drew a left leg (knee bending left); a knee bending right draws it mirrored. The cut
  // (tools/gift-cut) keeps the thigh as drawn but the shin comes out flipped across its axis
  // once this rotation puts it back, so the shin flips the other way round.
  part(ctx, art, name, rowScale * (mirror === upward ? -1 : 1), len / full);
  ctx.restore();
}

function drawLeg(ctx: CanvasRenderingContext2D, art: GiftArt, g: LegGeo): void {
  const back = g.def.row === 'back';
  const s = back ? BACK_ROW_SCALE : 1;
  const mirror = g.knee.x > (g.hip.x + g.tip.x) / 2;
  legSeg(ctx, art, back ? 'leg-back-upper' : 'leg-front-upper', g.hip, g.knee, s, true, mirror);
  legSeg(ctx, art, back ? 'leg-back-lower' : 'leg-front-lower', g.knee, g.tip, s, false, mirror);
  // the author's leg halves meet on their own: no knee to hide the joint
  if (art.own?.has('leg-front-upper')) return;
  ctx.save();
  ctx.translate(g.knee.x, g.knee.y);
  part(ctx, art, 'knee', s, s);
  ctx.restore();
}


const GAP = '#2b2926';

/**
 * Draws the rig with its feet on the floor point (`ox`, `oy`) in canvas px, `scale` px per rig unit.
 */
export function drawGift(ctx: CanvasRenderingContext2D, rig: GiftRig, art: GiftArt, ox: number, oy: number, scale: number): void {
  const p = rig.pose;
  if (p.alpha <= 0.002) return;
  ctx.save();
  ctx.globalAlpha *= p.alpha;
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  // Legs are drawn relative to the rig's own x/y: shift so the rig's position is the origin.
  ctx.translate(-p.x, -p.y);
  const legs = p.legSpread < 0.04 ? [] : rig.legs();
  for (const g of legs) if (g.def.row === 'back') drawLeg(ctx, art, g);

  const base = rig.boxBase();
  ctx.save();
  ctx.translate(base.x, base.y);
  ctx.rotate(p.lean + rig.rock);
  const sx = (0.45 + 0.55 * Math.abs(p.turn)) * Math.sign(p.turn || 1) * (2 - p.squash);
  const sy = p.squash;
  ctx.scale(sx, sy);
  // The lid's opening on its hinge (peeks, breathing, panting). The dark inside is drawn first,
  // with room to spare: it reaches up under the lid and down behind the box's top edge (both drawn
  // over it), so the uneven pencil edges never leave a sliver of white at any opening.
  const open = p.lid * LID_OPEN + p.pant * (0.5 + 0.5 * Math.sin(rig.time * 14)) * 4;
  // The author's slot: a black strip with the star eyes, standing on the box's top edge behind
  // it; the lid (drawn over) hides what is not opened yet, so the eyes come out as it lifts.
  const ownSlot = !!art.own?.has('slot');
  if (ownSlot && open > 0.3 && p.flat < 0.5) part(ctx, art, 'slot');
  if (!ownSlot && open > 0.3 && p.flat < 0.5) {
    const top = -BOX_H;
    ctx.fillStyle = GAP;
    ctx.beginPath();
    ctx.moveTo(-27.5, top + 4);
    ctx.lineTo(27.5, top + 4);
    ctx.lineTo(29 + p.lidTilt * 4, top - open - 3);
    ctx.lineTo(-29, top - open * (1 - p.lidTilt * 0.6) - 3);
    ctx.closePath();
    ctx.fill();
  }
  if (p.flat < 1) {
    ctx.save();
    ctx.globalAlpha *= 1 - p.flat;
    ctx.scale(1 + p.flat * 0.4, 1 - p.flat * 0.85);
    part(ctx, art, 'body');
    ctx.restore();
  }
  if (p.flat > 0) {
    ctx.save();
    ctx.globalAlpha *= p.flat;
    part(ctx, art, 'body-flat');
    ctx.restore();
  }
  const H = BOX_H * (1 - p.flat * 0.85);

  // The gap under the lid: dark, with the eyes in it. Only from the lid opening on its hinge (the
  // peeks, the breathing): when the lid floats off in the finale the box is open, no dark slot.
  if (ownSlot && open > 0.3 && p.flat < 0.5) {
    const eyeOpen = Math.max(0, Math.min(1, p.eyes));
    if (eyeOpen > 0.05) {
      // one drawing for every look: blink = squeezed to a dash, wide = bigger, tired = half shut
      const kind = p.eyeKind;
      const ky = p.blink > 0.5 ? 0.12 : eyeOpen * (kind === 'tired' ? 0.5 : kind === 'wide' ? 1.2 : 1);
      const kx = kind === 'wide' ? 1.2 : 1;
      ctx.save();
      ctx.translate(p.look * 4, EYES_MID_Y);
      ctx.scale(kx, ky);
      ctx.translate(0, -EYES_MID_Y);
      part(ctx, art, 'eyes-open');
      ctx.restore();
    }
  }
  if (!ownSlot && open > 0.3 && p.flat < 0.5) {
    const eyeOpen = Math.max(0, Math.min(1, p.eyes));
    if (eyeOpen > 0.05 && open > 3) {
      ctx.save();
      ctx.translate(p.look * 5, -H - open * 0.5);
      const blink = p.blink > 0.5;
      part(ctx, art, blink ? 'eyes-blink' : (`eyes-${p.eyeKind}` as GiftPartName), 1, blink ? 1 : eyeOpen * Math.min(1, open / 8));
      ctx.restore();
    }
  }

  // Lid and bow.
  ctx.save();
  ctx.translate(0, -H - open - p.lidFly);
  ctx.rotate(-p.lidTilt * 0.25 + p.lidSpin);
  part(ctx, art, 'lid');
  if (art.own?.has('bow-knot')) ctx.translate(BOW_AT[0], BOW_AT[1]);
  else ctx.translate(0, -12);
  ctx.rotate(p.bowLag + Math.sin(p.bowSpin) * 0.4);
  for (const side of [-1, 1] as const) {
    ctx.save();
    // The author's tails hang below the lid, over the slot: as the lid lifts they part like
    // curtains so the eyes show.
    const spread = ownSlot ? 0.65 * Math.min(1, open / LID_OPEN) : 0;
    ctx.rotate(side * p.bowLag * 0.3 - side * spread);
    part(ctx, art, side < 0 ? 'bow-tail-left' : 'bow-tail-right');
    ctx.restore();
  }
  for (const side of [-1, 1] as const) {
    ctx.save();
    ctx.rotate(-side * (0.15 + p.bowUp * 0.7) + Math.sin(rig.time * 3 + side) * 0.04);
    part(ctx, art, side < 0 ? 'bow-loop-left' : 'bow-loop-right');
    ctx.restore();
  }
  part(ctx, art, 'bow-knot');
  ctx.restore();

  // The «2027» badge rising out of the open box, then flying off up (finale). The award scene
  // takes it over in the game; this is how far the gift itself carries it.
  if (p.badge > 0.01 && p.badgeFly < 0.999) {
    ctx.save();
    const fly = p.badgeFly;
    ctx.globalAlpha *= 1 - fly;
    ctx.translate(fly * 30, -H - 2 - p.badge * 30 - fly * fly * 140);
    ctx.rotate(fly * 0.6);
    const k = ((0.3 + 0.55 * p.badge) * (1 + fly * 0.5)) / Math.max(0.2, Math.abs(sx));
    part(ctx, art, 'badge-2027', k * Math.sign(sx), k);
    ctx.restore();
  }
  ctx.restore();

  for (const g of legs) if (g.def.row === 'front') drawLeg(ctx, art, g);
  ctx.restore();
}
