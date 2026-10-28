import { MAX_IMAGE_SIDE } from '../../config/character';
import type { AssetStore } from '../../storage/AssetStore';
import type { SpriteSheet } from '../../types/assets';
import type { BodyPartData, Vec2 } from '../../types/character';

/**
 * Edits of a part's picture that write a new image (so the skeleton, the game and every portrait
 * see the same): turning it and cutting off its empty edges. Every frame of a sheet gets the same
 * treatment, and the part's pivot stays on the same pixel of the drawing.
 */
export type ImageOpResult =
  | { ok: true; patch: Pick<BodyPartData, 'sprite' | 'anchor' | 'pivot'> }
  | { ok: false; reason: 'gif' | 'unreadable' | 'tooLarge' | 'empty' | 'nothingToCrop' };

interface Frame {
  /** Frame size before and after, px. */
  w: number;
  h: number;
  W: number;
  H: number;
  /** Where a pixel of the old frame (x right, y down from its top-left) lands in the new one. */
  map(x: number, y: number): { x: number; y: number };
  draw(ctx: CanvasRenderingContext2D, sheet: CanvasImageSource, sx: number, sy: number, dx: number, dy: number): void;
}

async function loadSheet(assets: AssetStore, sprite: SpriteSheet): Promise<ImageBitmap | 'gif' | null> {
  if (!sprite.assetId) return null;
  const blob = await assets.getBlob(sprite.assetId);
  if (!blob) return null;
  if (blob.type === 'image/gif') return 'gif';
  try {
    return await createImageBitmap(blob);
  } catch {
    return null;
  }
}

/** Normalised point (0,0 bottom-left) → frame px (y down) → new frame → normalised. */
function remap(p: Vec2, f: Pick<Frame, 'w' | 'h' | 'W' | 'H' | 'map'>): Vec2 {
  const q = f.map(p.x * f.w, (1 - p.y) * f.h);
  return { x: q.x / f.W, y: 1 - q.y / f.H };
}

const inSchema = (v: number) => Math.max(-1, Math.min(2, v));

async function rebuild(assets: AssetStore, part: BodyPartData, bitmap: ImageBitmap, f: Frame): Promise<ImageOpResult> {
  const s = part.sprite;
  const n = s.frameCount;
  const sheetW = s.vertical ? f.W : f.W * n;
  const sheetH = s.vertical ? f.H * n : f.H;
  if (sheetW > MAX_IMAGE_SIDE || sheetH > MAX_IMAGE_SIDE || f.W < 1 || f.H < 1) return { ok: false, reason: 'tooLarge' };
  const canvas = document.createElement('canvas');
  canvas.width = sheetW;
  canvas.height = sheetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { ok: false, reason: 'unreadable' };
  ctx.imageSmoothingEnabled = !s.pixelArt;
  for (let i = 0; i < n; i++) {
    const [sx, sy] = s.vertical ? [0, i * s.frameHeight] : [i * s.frameWidth, 0];
    const [dx, dy] = s.vertical ? [0, i * f.H] : [i * f.W, 0];
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, f.W, f.H);
    ctx.clip();
    f.draw(ctx, bitmap, sx, sy, dx, dy);
    ctx.restore();
  }
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) return { ok: false, reason: 'unreadable' };
  const meta = await assets.importFile(blob, 'part.png', 'image');
  return { ok: true, patch: { sprite: { ...s, assetId: meta.id, frameWidth: f.W, frameHeight: f.H }, ...carry(part, f) } };
}

/** The pivot keeps its pixel; the anchor keeps its distance from it, so nothing jumps. */
function carry(part: Pick<BodyPartData, 'anchor' | 'pivot'>, f: Pick<Frame, 'w' | 'h' | 'W' | 'H' | 'map'>): Pick<BodyPartData, 'anchor' | 'pivot'> {
  const pivot = part.pivot ?? part.anchor;
  const p = remap(pivot, f);
  const anchor = part.pivot
    ? { x: inSchema(p.x - ((pivot.x - part.anchor.x) * f.w) / f.W), y: inSchema(p.y - ((pivot.y - part.anchor.y) * f.h) / f.H) }
    : { x: inSchema(p.x), y: inSchema(p.y) };
  return { anchor, pivot: part.pivot ? { x: inSchema(p.x), y: inSchema(p.y) } : undefined };
}

/**
 * A `w × h` frame turned by `degrees` clockwise around its middle, into a `W × H` frame: by default
 * just big enough to hold it, or a given one (turning back into the frame it came from).
 */
function turned(w: number, h: number, degrees: number, into?: { W: number; H: number }) {
  const a = (degrees * Math.PI) / 180;
  // Quarter turns stay exact (no 1e-16 widening the frame by a pixel).
  const cos = Math.round(Math.cos(a) * 1e9) / 1e9;
  const sin = Math.round(Math.sin(a) * 1e9) / 1e9;
  const W = into?.W ?? Math.ceil(Math.abs(w * cos) + Math.abs(h * sin) - 1e-6);
  const H = into?.H ?? Math.ceil(Math.abs(w * sin) + Math.abs(h * cos) - 1e-6);
  return {
    w,
    h,
    W,
    H,
    a,
    map: (x: number, y: number) => {
      const rx = x - w / 2;
      const ry = y - h / 2;
      return { x: W / 2 + rx * cos - ry * sin, y: H / 2 + rx * sin + ry * cos };
    },
  };
}

/**
 * Pictures the editor turned in this session, by the turned picture's id: the picture it was
 * turned from and by how much. Each new angle turns that original again, so dragging the slider
 * back and forth never blurs the drawing. A cropped (or reloaded) picture starts again from 0°.
 */
const turnedFrom = new Map<string, { assetId: string; frameWidth: number; frameHeight: number; degrees: number }>();

/** How far the part's picture is turned from the one it was uploaded as (0 when not known). */
export function pictureTurn(sprite: SpriteSheet): number {
  return (sprite.assetId && turnedFrom.get(sprite.assetId)?.degrees) || 0;
}

/** Sets the picture's turn to `degrees` clockwise; the frame grows to hold the turned picture. */
export async function turnPartImage(assets: AssetStore, part: BodyPartData, degrees: number): Promise<ImageOpResult> {
  const from = part.sprite.assetId ? turnedFrom.get(part.sprite.assetId) : undefined;
  let base: BodyPartData = part;
  if (from) {
    // Back to the original picture, the pivot and the anchor carried back with it.
    const back = turned(part.sprite.frameWidth, part.sprite.frameHeight, -from.degrees, { W: from.frameWidth, H: from.frameHeight });
    base = { ...part, sprite: { ...part.sprite, assetId: from.assetId, frameWidth: from.frameWidth, frameHeight: from.frameHeight }, ...carry(part, back) };
  }
  if (degrees === 0) return { ok: true, patch: { sprite: base.sprite, anchor: base.anchor, pivot: base.pivot } };
  const bitmap = await loadSheet(assets, base.sprite);
  if (bitmap === 'gif') return { ok: false, reason: 'gif' };
  if (!bitmap) return { ok: false, reason: 'unreadable' };
  const t = turned(base.sprite.frameWidth, base.sprite.frameHeight, degrees);
  const r = await rebuild(assets, base, bitmap, {
    ...t,
    draw: (ctx, sheet, sx, sy, dx, dy) => {
      ctx.translate(dx + t.W / 2, dy + t.H / 2);
      ctx.rotate(t.a);
      ctx.drawImage(sheet, sx, sy, t.w, t.h, -t.w / 2, -t.h / 2, t.w, t.h);
    },
  });
  if (r.ok && r.patch.sprite.assetId) turnedFrom.set(r.patch.sprite.assetId, { assetId: base.sprite.assetId!, frameWidth: t.w, frameHeight: t.h, degrees });
  return r;
}

/**
 * Cuts off the empty edges: one box around everything not fully transparent in any frame (alpha
 * above 0 counts, however faint).
 */
export async function cropPartImage(assets: AssetStore, part: BodyPartData): Promise<ImageOpResult> {
  const bitmap = await loadSheet(assets, part.sprite);
  if (bitmap === 'gif') return { ok: false, reason: 'gif' };
  if (!bitmap) return { ok: false, reason: 'unreadable' };
  const s = part.sprite;
  const w = s.frameWidth;
  const h = s.frameHeight;
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { ok: false, reason: 'unreadable' };
  ctx.drawImage(bitmap, 0, 0);
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  let x0 = w;
  let y0 = h;
  let x1 = -1;
  let y1 = -1;
  for (let i = 0; i < s.frameCount; i++) {
    const [ox, oy] = s.vertical ? [0, i * h] : [i * w, 0];
    for (let y = 0; y < h; y++) {
      const row = (oy + y) * canvas.width;
      for (let x = 0; x < w; x++) {
        if (data[(row + ox + x) * 4 + 3] === 0) continue;
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) {
    bitmap.close();
    return { ok: false, reason: 'empty' };
  }
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  if (W === w && H === h) {
    bitmap.close();
    return { ok: false, reason: 'nothingToCrop' };
  }
  return rebuild(assets, part, bitmap, {
    w,
    h,
    W,
    H,
    map: (x, y) => ({ x: x - x0, y: y - y0 }),
    draw: (c, sheet, sx, sy, dx, dy) => c.drawImage(sheet, sx + x0, sy + y0, W, H, dx, dy, W, H),
  });
}
