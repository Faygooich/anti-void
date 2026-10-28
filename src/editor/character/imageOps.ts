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
function remap(p: Vec2, f: Frame): Vec2 {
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
  // The pivot keeps its pixel; the anchor keeps its distance from it, so nothing jumps.
  const pivot = part.pivot ?? part.anchor;
  const p = remap(pivot, f);
  const anchor = part.pivot
    ? { x: inSchema(p.x - ((pivot.x - part.anchor.x) * f.w) / f.W), y: inSchema(p.y - ((pivot.y - part.anchor.y) * f.h) / f.H) }
    : { x: inSchema(p.x), y: inSchema(p.y) };
  return {
    ok: true,
    patch: {
      sprite: { ...s, assetId: meta.id, frameWidth: f.W, frameHeight: f.H },
      anchor,
      pivot: part.pivot ? { x: inSchema(p.x), y: inSchema(p.y) } : undefined,
    },
  };
}

/** Turns every frame by `degrees` clockwise; the frame grows to hold the turned picture. */
export async function turnPartImage(assets: AssetStore, part: BodyPartData, degrees: number): Promise<ImageOpResult> {
  const bitmap = await loadSheet(assets, part.sprite);
  if (bitmap === 'gif') return { ok: false, reason: 'gif' };
  if (!bitmap) return { ok: false, reason: 'unreadable' };
  const w = part.sprite.frameWidth;
  const h = part.sprite.frameHeight;
  const a = (degrees * Math.PI) / 180;
  // Quarter turns stay exact (no 1e-16 widening the frame by a pixel).
  const cos = Math.round(Math.cos(a) * 1e9) / 1e9;
  const sin = Math.round(Math.sin(a) * 1e9) / 1e9;
  const W = Math.ceil(Math.abs(w * cos) + Math.abs(h * sin) - 1e-6);
  const H = Math.ceil(Math.abs(w * sin) + Math.abs(h * cos) - 1e-6);
  return rebuild(assets, part, bitmap, {
    w,
    h,
    W,
    H,
    map: (x, y) => {
      const rx = x - w / 2;
      const ry = y - h / 2;
      return { x: W / 2 + rx * cos - ry * sin, y: H / 2 + rx * sin + ry * cos };
    },
    draw: (ctx, sheet, sx, sy, dx, dy) => {
      ctx.translate(dx + W / 2, dy + H / 2);
      ctx.rotate(a);
      ctx.drawImage(sheet, sx, sy, w, h, -w / 2, -h / 2, w, h);
    },
  });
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
