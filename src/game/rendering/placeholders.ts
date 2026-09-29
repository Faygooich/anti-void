import { RENDER } from '../../config/render';
import type { BodyPartId } from '../../types/character';

/** The shapes of the "empty white creature" and of objects without a sprite yet. */
export type PlaceholderShape = BodyPartId | 'poster' | 'thing' | 'window';

const MAX_SIDE = 512;

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function tracePath(ctx: CanvasRenderingContext2D, shape: PlaceholderShape, w: number, h: number, pad: number): void {
  const iw = w - pad * 2;
  const ih = h - pad * 2;
  switch (shape) {
    case 'head':
      ctx.beginPath();
      ctx.ellipse(w / 2, h / 2, iw / 2, ih / 2, 0, 0, Math.PI * 2);
      break;
    case 'torso':
      // A soft egg: slightly narrower shoulders than hips.
      ctx.beginPath();
      ctx.moveTo(w / 2, pad);
      ctx.bezierCurveTo(w - pad * 0.6, pad, w - pad, h * 0.55, w - pad, h * 0.72);
      ctx.bezierCurveTo(w - pad, h - pad * 0.6, pad, h - pad * 0.6, pad, h * 0.72);
      ctx.bezierCurveTo(pad, h * 0.55, pad * 0.6, pad, w / 2, pad);
      ctx.closePath();
      break;
    case 'leftArm':
    case 'rightArm':
    case 'leftLeg':
    case 'rightLeg':
      roundedRect(ctx, pad, pad, iw, ih, iw / 2);
      break;
    case 'tail':
      ctx.beginPath();
      ctx.moveTo(pad, h * 0.5);
      ctx.bezierCurveTo(w * 0.35, pad, w * 0.8, pad, w - pad, h * 0.3);
      ctx.bezierCurveTo(w * 0.8, h * 0.55, w * 0.45, h - pad, pad, h * 0.62);
      ctx.closePath();
      break;
    case 'hat':
      // A soft cap: a dome over a brim.
      ctx.beginPath();
      ctx.moveTo(pad, h - pad);
      ctx.bezierCurveTo(pad, h * 0.2, w - pad, h * 0.2, w - pad, h - pad);
      ctx.closePath();
      break;
    case 'poster':
    case 'window':
      roundedRect(ctx, pad, pad, iw, ih, Math.min(iw, ih) * 0.06);
      break;
    case 'thing':
      roundedRect(ctx, pad, pad, iw, ih, Math.min(iw, ih) * 0.32);
      break;
  }
}

/**
 * Paints a soft white shape with a faint outline and a whisper of shading at the bottom, so a
 * white creature stays readable inside a white room.
 */
export function paintPlaceholder(shape: PlaceholderShape, frameW: number, frameH: number): HTMLCanvasElement {
  const k = Math.min(1, MAX_SIDE / Math.max(frameW, frameH));
  const w = Math.max(8, Math.round(frameW * k));
  const h = Math.max(8, Math.round(frameH * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const line = Math.max(1.5, Math.min(w, h) * 0.035);
  const pad = line * 1.2;
  tracePath(ctx, shape, w, h, pad);
  if (shape === 'window') {
    // Only the outline of the hole, for finding it while editing: the hole itself is in the wall.
    ctx.setLineDash([line * 3, line * 2]);
    ctx.lineWidth = line;
    ctx.strokeStyle = RENDER.windowOutline;
    ctx.stroke();
    return canvas;
  }
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  const shade = ctx.createLinearGradient(0, h * 0.45, 0, h);
  shade.addColorStop(0, 'rgba(0,0,0,0)');
  shade.addColorStop(1, RENDER.placeholderShade);
  ctx.fillStyle = shade;
  ctx.fill();
  ctx.lineWidth = line;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = RENDER.placeholderOutline;
  ctx.stroke();
  if (shape === 'poster') {
    // A faint inner frame hints "put a picture here".
    const inset = Math.min(w, h) * 0.12;
    roundedRect(ctx, inset, inset, w - inset * 2, h - inset * 2, Math.min(w, h) * 0.03);
    ctx.setLineDash([line * 2, line * 2]);
    ctx.lineWidth = line * 0.6;
    ctx.strokeStyle = RENDER.placeholderOutline;
    ctx.stroke();
  }
  return canvas;
}

/** Soft radial blob for contact shadows. */
export function paintShadow(): HTMLCanvasElement {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(60,52,44,1)');
  g.addColorStop(0.55, 'rgba(60,52,44,0.45)');
  g.addColorStop(1, 'rgba(60,52,44,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}
