/** How much sharper than the screen a screenshot is drawn. */
export type ShotScale = 1 | 2 | 4;
export type ShotFormat = 'png' | 'jpeg';

export interface ShotOptions {
  scale: ShotScale;
  format: ShotFormat;
  /** Draw the names over Матии and the speech bubbles onto the picture. */
  labels: boolean;
  /** Leave every Матия (with their names and chat bubbles) out of the picture. */
  hideMatias: boolean;
}

export const SHOT_SCALES: readonly ShotScale[] = [1, 2, 4];

/**
 * Pixels one screenshot may have. Safari on iPhones refuses canvases above 16 777 216 pixels,
 * and a phone has to hold the picture in memory while encoding it.
 */
const SHOT_MAX_PIXELS = 16_000_000;
/** Longest side, px, whatever the GPU allows. */
const SHOT_MAX_SIDE = 8192;
const JPEG_QUALITY = 0.92;

/**
 * The picture's size: ×1 is the screen's own pixels (CSS size × devicePixelRatio), ×2 and ×4 are
 * that many times sharper. `limited` = shrunk to fit the pixel budget or the GPU.
 */
export function shotSize(cssWidth: number, cssHeight: number, dpr: number, scale: ShotScale, maxTexture: number): { width: number; height: number; limited: boolean } {
  let k = Math.max(1, dpr) * scale;
  const fit = Math.min(Math.sqrt(SHOT_MAX_PIXELS / (cssWidth * cssHeight)), Math.min(SHOT_MAX_SIDE, maxTexture) / Math.max(cssWidth, cssHeight));
  const limited = k > fit;
  if (limited) k = fit;
  return { width: Math.max(1, Math.floor(cssWidth * k)), height: Math.max(1, Math.floor(cssHeight * k)), limited };
}

/** A GIF's height, px (never above the screen's own pixels). */
export type GifHeight = 360 | 480 | 720;
export const GIF_HEIGHTS: readonly GifHeight[] = [360, 480, 720];
export const GIF_SECONDS = { min: 1, max: 10 } as const;
/** Time between GIF frames (≈ 14 a second); each frame then lasts as long as it really took. */
export const GIF_FRAME_MS = 70;

export interface GifOptions {
  height: GifHeight;
  seconds: number;
  labels: boolean;
  hideMatias: boolean;
}

/** A GIF's size: the screen's shape at `height` px, or the screen's own pixels if that's less. */
export function gifSize(cssWidth: number, cssHeight: number, dpr: number, height: GifHeight): { width: number; height: number } {
  const h = Math.max(1, Math.min(height, Math.floor(cssHeight * Math.max(1, dpr))));
  return { width: Math.max(1, Math.round((h * cssWidth) / cssHeight)), height: h };
}

export function canvasToBlob(canvas: HTMLCanvasElement, format: ShotFormat): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('encode failed'))), `image/${format}`, format === 'jpeg' ? JPEG_QUALITY : undefined);
  });
}

/** A name or a speech bubble, anchored (bottom centre) at a point of the screen in CSS px. */
export interface ShotLabel {
  kind: 'name' | 'bubble';
  x: number;
  y: number;
  text: string;
}

function cssVar(name: string, fallback: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, h / 2, w / 2));
}

/** Breaks text into lines no wider than `max`, like `white-space: pre-wrap; overflow-wrap: anywhere`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/(\s+)/)) {
      if (ctx.measureText(line + word).width <= max) {
        line += word;
        continue;
      }
      if (line.trim()) lines.push(line.trimEnd());
      line = word.trimStart();
      // A word longer than a whole line is broken anywhere.
      while (ctx.measureText(line).width > max) {
        let n = line.length - 1;
        while (n > 1 && ctx.measureText(line.slice(0, n)).width > max) n--;
        lines.push(line.slice(0, n));
        line = line.slice(n);
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}

/**
 * Draws names and speech bubbles over a captured picture the way the page shows them (`.label`
 * and `.bubble` in layout.css), `scale` picture pixels per CSS pixel.
 */
export function drawLabels(canvas: HTMLCanvasElement, labels: readonly ShotLabel[], scale: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const font = cssVar('--font', 'system-ui, sans-serif');
  const ink = cssVar('--ink', '#2c2a27');
  const inkSoft = cssVar('--ink-soft', '#5d5953');
  const line = cssVar('--line', 'rgba(44, 42, 39, 0.09)');
  ctx.save();
  ctx.scale(scale, scale);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  // Bubbles over names, as on the page.
  const ordered = [...labels.filter((l) => l.kind === 'name'), ...labels.filter((l) => l.kind === 'bubble')];
  for (const l of ordered) {
    if (l.kind === 'name') {
      ctx.font = `400 12px ${font}`;
      const w = ctx.measureText(l.text).width + 20;
      const h = 22;
      const x = l.x - w / 2;
      const y = l.y - h;
      roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, h / 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.fill();
      ctx.strokeStyle = line;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = inkSoft;
      ctx.fillText(l.text, l.x, y + h / 2 + 0.5);
      continue;
    }
    ctx.font = `400 13.5px ${font}`;
    const lineHeight = 13.5 * 1.5;
    const lines = wrap(ctx, l.text, 260 - 30);
    const textWidth = Math.max(...lines.map((s) => ctx.measureText(s).width));
    const w = Math.ceil(textWidth) + 30;
    const h = lines.length * lineHeight + 20;
    const x = l.x - w / 2;
    const y = l.y - h;
    roundRect(ctx, x, y, w, h, 16);
    ctx.save();
    ctx.shadowColor = 'rgba(46, 38, 30, 0.07)';
    ctx.shadowBlur = 34 * scale;
    ctx.shadowOffsetY = 10 * scale;
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = line;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    lines.forEach((s, i) => ctx.fillText(s, x + 15, y + 10 + lineHeight * (i + 0.5)));
    ctx.textAlign = 'center';
  }
  ctx.restore();
}
