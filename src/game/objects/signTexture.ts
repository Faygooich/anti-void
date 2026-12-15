import * as THREE from 'three';
import type { Look } from '../../model/look';
import type { ObjectSign } from '../../types/subspace';
import { outlinePath, stairPoints, tracePath } from '../../ui/sketch/handDrawn';

/** Canvas pixels per metre of the sign: crisp up close, small enough for a wall of them. */
const PX_PER_M = 220;
const MAX_PX = 2048;
export const SIGN_FONT = '"Buccaneer Cyr", "Trebuchet MS", "Ubuntu", sans-serif';
export const TEXT_FONT = '"Inter Variable", "Inter", system-ui, sans-serif';
/** A plate's shorter side counts as this many of a profile's pixels: radius, borders and padding scale with it. */
const UNITS_ACROSS = 200;
const BASE_TEXT = '#2c2a27';
const BASE_PANEL = '#ffffff';

/** What a look needs from outside: its pictures (null while one is loading) and its font. */
export interface LookPaint {
  image(id: string): CanvasImageSource | null;
  /** The CSS font-family for the canvas. */
  family: string;
  /** A leaderboard's rows' font-family. */
  rowsFamily?: string;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const rgba = (hex: string, a: number) => `rgba(${rgb(hex).join(', ')}, ${a})`;
/** `hex` mixed with `into` (0…1 of it), like color-mix(in srgb). */
const mix = (hex: string, into: string, amount: number) => {
  const [a, b] = [rgb(hex), rgb(into)];
  return `rgb(${a.map((v, i) => Math.round(v * (1 - amount) + b[i]! * amount)).join(', ')})`;
};

/** Splits `text` into lines that fit `width` at the context's font (words kept whole where they fit). */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= width || !line) line = next;
      else {
        out.push(line);
        line = word;
      }
    }
    out.push(line);
  }
  return out;
}

function sizeCanvas(w: number, h: number, canvas?: HTMLCanvasElement): { c: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = canvas ?? document.createElement('canvas');
  const scale = Math.min(1, MAX_PX / Math.max(w, h) / PX_PER_M);
  c.width = Math.max(16, Math.round(w * PX_PER_M * scale));
  c.height = Math.max(16, Math.round(h * PX_PER_M * scale));
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  return { c, ctx };
}

/** A plate drawn by hand (the «Набросок» style): its outline is cut in profile pixels (`u` canvas px each). */
interface Drawn {
  seed: string;
  u: number;
}

/** A «Пиксельные» plate's outline: corners two cells of `s` in (profile.ts, surfaces.ts pixelMasks). */
function stairTo(ctx: CanvasRenderingContext2D, r: Box, s: number): void {
  stairPoints(r.x, r.y, r.x + r.w, r.y + r.h, s).forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}

function shapePath(ctx: CanvasRenderingContext2D, r: Box, radius: number, drawn?: Drawn): void {
  ctx.beginPath();
  if (drawn) {
    // The same wobbling outline as a profile's drawn panel, cut at the size the plate has on a profile.
    const d = outlinePath({ w: r.w / drawn.u, h: r.h / drawn.u, radius: radius / drawn.u, seed: drawn.seed });
    if (d) return tracePath(ctx, d, drawn.u, r.x, r.y);
  }
  ctx.roundRect(r.x, r.y, r.w, r.h, Math.min(radius, r.w / 2, r.h / 2));
}

/** CSS linear-gradient(angle) over a box: 0° runs bottom to top, 90° left to right. */
function cssGradient(ctx: CanvasRenderingContext2D, r: Box, angle: number, from: string, to: string): CanvasGradient {
  const a = (angle * Math.PI) / 180;
  const [dx, dy] = [Math.sin(a), -Math.cos(a)];
  const half = (Math.abs(r.w * dx) + Math.abs(r.h * dy)) / 2;
  const [cx, cy] = [r.x + r.w / 2, r.y + r.h / 2];
  const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half);
  g.addColorStop(0, from);
  g.addColorStop(1, to);
  return g;
}

function sourceSize(img: CanvasImageSource): { w: number; h: number } {
  const s = img as { naturalWidth?: number; width: number | SVGAnimatedLength; naturalHeight?: number; height: number | SVGAnimatedLength };
  return { w: s.naturalWidth || Number(s.width) || 1, h: s.naturalHeight || Number(s.height) || 1 };
}

/** The look's background inside `r`: a colour, a gradient or a picture (covering or tiled, dimmed, blurred). */
function paintBackground(ctx: CanvasRenderingContext2D, look: Look, r: Box, u: number, paint: LookPaint, extraBlur: number): void {
  const bg = look.background;
  if (bg.kind === 'none') return;
  ctx.save();
  if (bg.kind === 'color') {
    ctx.fillStyle = bg.color;
    ctx.fillRect(r.x, r.y, r.w, r.h);
  } else if (bg.kind === 'gradient') {
    ctx.fillStyle = cssGradient(ctx, r, bg.angle, bg.color, bg.color2);
    ctx.fillRect(r.x, r.y, r.w, r.h);
  } else {
    const img = bg.asset ? paint.image(bg.asset) : null;
    if (img) {
      const blur = bg.blur * u + extraBlur;
      if (blur > 0) ctx.filter = `blur(${blur}px)`;
      ctx.imageSmoothingEnabled = !bg.pixelated;
      const { w, h } = sourceSize(img);
      if (bg.fit === 'tile') {
        // Tiles at their own size in a profile's pixels.
        const [tw, th] = [w * u, h * u];
        for (let y = r.y; y < r.y + r.h; y += th) for (let x = r.x; x < r.x + r.w; x += tw) ctx.drawImage(img, x, y, tw, th);
      } else {
        const k = Math.max(r.w / w, r.h / h);
        // A blurred edge would show through: grow past it.
        const grow = blur * 2;
        ctx.drawImage(img, r.x + (r.w - w * k) / 2 - grow, r.y + (r.h - h * k) / 2 - grow, w * k + grow * 2, h * k + grow * 2);
      }
      ctx.filter = 'none';
      if (bg.dim > 0) {
        ctx.fillStyle = `rgba(0, 0, 0, ${bg.dim})`;
        ctx.fillRect(r.x, r.y, r.w, r.h);
      }
    }
  }
  ctx.restore();
}

/** A picture drawn around a box like CSS border-image: corners kept, edges stretched or repeated, the middle filled. */
function paintNineSlice(ctx: CanvasRenderingContext2D, img: CanvasImageSource, r: Box, look: Look, u: number): void {
  const im = look.panels.image;
  const { w: iw, h: ih } = sourceSize(img);
  const s = Math.min(im.slice, iw / 2, ih / 2);
  const b = Math.min(im.width * u, r.w / 2, r.h / 2);
  ctx.save();
  ctx.imageSmoothingEnabled = !im.pixelated;
  const part = (sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number, along: 'x' | 'y' | null) => {
    if (sw <= 0 || sh <= 0 || dw <= 0 || dh <= 0) return;
    if (!along || im.repeat === 'stretch') return ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
    // One tile keeps the picture's proportions across the border's thickness.
    const len = along === 'x' ? dw : dh;
    let tile = along === 'x' ? (sw * dh) / sh : (sh * dw) / sw;
    if (im.repeat === 'round') tile = len / Math.max(1, Math.round(len / tile));
    ctx.save();
    ctx.beginPath();
    ctx.rect(dx, dy, dw, dh);
    ctx.clip();
    for (let t = 0; t < len; t += tile) {
      if (along === 'x') ctx.drawImage(img, sx, sy, sw, sh, dx + t, dy, tile, dh);
      else ctx.drawImage(img, sx, sy, sw, sh, dx, dy + t, dw, tile);
    }
    ctx.restore();
  };
  const [x0, y0, x1, y1] = [r.x, r.y, r.x + r.w, r.y + r.h];
  part(0, 0, s, s, x0, y0, b, b, null);
  part(iw - s, 0, s, s, x1 - b, y0, b, b, null);
  part(0, ih - s, s, s, x0, y1 - b, b, b, null);
  part(iw - s, ih - s, s, s, x1 - b, y1 - b, b, b, null);
  part(s, 0, iw - 2 * s, s, x0 + b, y0, r.w - 2 * b, b, 'x');
  part(s, ih - s, iw - 2 * s, s, x0 + b, y1 - b, r.w - 2 * b, b, 'x');
  part(0, s, s, ih - 2 * s, x0, y0 + b, b, r.h - 2 * b, 'y');
  part(iw - s, s, s, ih - 2 * s, x1 - b, y0 + b, b, r.h - 2 * b, 'y');
  if (im.fill) part(s, s, iw - 2 * s, ih - 2 * s, x0 + b, y0 + b, r.w - 2 * b, r.h - 2 * b, null);
  ctx.restore();
}

/**
 * Paints a look's plate over the whole canvas, the way a profile draws one of its panels over its
 * background: the shadow, the background inside the plate's shape, the plate in its style, colour
 * and see-through-ness, the border or a 9-slice picture. Returns the box left for the text and its colour.
 */
export function paintPlate(ctx: CanvasRenderingContext2D, look: Look, cw: number, ch: number, paint: LookPaint): { box: Box; ink: string; u: number } {
  const u = Math.min(cw, ch) / UNITS_ACROSS;
  const p = look.panels;
  const ink = look.colors.text ?? BASE_TEXT;
  const accent = look.colors.accent ?? BASE_TEXT;
  const panelHex = look.colors.panel ?? BASE_PANEL;
  const panel = rgba(panelHex, look.colors.panelOpacity);
  const nine = p.image.asset ? paint.image(p.image.asset) : null;
  const style = nine ? 'image' : p.style;
  const pxBorder = Math.max(p.borderWidth, 4) * u;
  const shadow = style === 'none' ? 'none' : p.shadow;
  const drawn: Drawn | undefined = style === 'sketch' || style === 'outline2' ? { seed: 'sign-plate', u } : undefined;
  // A drawn plate's line: «Рамка» (outline2) a thick one in the text's colour, «Набросок» as set.
  const penLine = style === 'outline2' ? Math.max(p.borderWidth, 3) : p.borderWidth;
  const lineColor = p.borderColor ?? (style === 'outline2' ? ink : rgba(ink.startsWith('#') ? ink : BASE_TEXT, 0.55));
  // «Пиксельные» (pixel2): the cell its corners step by and its border is as thick as.
  const cell = Math.max(p.borderWidth, 4) * u;
  // Room for what is drawn outside the plate: the pixel border, a drawn plate's thick line, and the shadow.
  const edge = style === 'pixel' ? pxBorder : drawn ? (penLine / 2) * u : 0;
  const m = { l: edge, t: edge, r: edge, b: edge };
  if (shadow === 'soft') Object.assign(m, { l: m.l + 16 * u, r: m.r + 16 * u, t: m.t + 6 * u, b: m.b + 26 * u });
  if (shadow === 'hard') Object.assign(m, { r: m.r + 6 * u, b: m.b + 6 * u });
  const r: Box = { x: m.l, y: m.t, w: Math.max(1, cw - m.l - m.r), h: Math.max(1, ch - m.t - m.b) };
  const radius = style === 'sketch' || style === 'modern' || style === 'outline' ? p.radius * u : style === 'notebook' ? Math.min(p.radius, 6) * u : 0;

  if (style === 'pixel2' && shadow === 'hard') {
    // The plate's copy one cell down-right, crisp, at 40% of the border's colour; the plate covers the rest.
    ctx.save();
    ctx.globalAlpha = 0.4;
    ctx.fillStyle = p.borderColor ?? ink;
    ctx.beginPath();
    stairTo(ctx, { ...r, x: r.x + Math.min(cell, 6 * u), y: r.y + Math.min(cell, 6 * u) }, cell);
    ctx.fill();
    ctx.restore();
  } else if (shadow !== 'none') {
    // Only the shadow outside the plate, like a box-shadow: drawn from a copy off the canvas, then cut out under the plate.
    ctx.save();
    const away = cw + ch + 100;
    if (shadow === 'soft') {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.2)';
      ctx.shadowBlur = 32 * u;
      ctx.shadowOffsetX = away;
      ctx.shadowOffsetY = 12 * u;
    } else {
      // A drawn plate's stamp shadow is in its line's colour, as on a profile.
      ctx.shadowColor = drawn ? lineColor : (p.borderColor ?? 'rgba(0, 0, 0, 0.55)');
      ctx.shadowOffsetX = away + 6 * u;
      ctx.shadowOffsetY = 6 * u;
    }
    ctx.fillStyle = '#000';
    shapePath(ctx, drawn ? { ...r, x: r.x - away } : { x: r.x - away - edge, y: r.y - edge, w: r.w + edge * 2, h: r.h + edge * 2 }, radius, drawn);
    ctx.fill();
    ctx.restore();
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    shapePath(ctx, drawn ? r : { x: r.x - edge, y: r.y - edge, w: r.w + edge * 2, h: r.h + edge * 2 }, radius, drawn);
    ctx.fill();
    ctx.restore();
  }

  // The background, inside the plate's shape; a see-through plate blurs what is behind it.
  ctx.save();
  shapePath(ctx, r, radius, drawn);
  ctx.clip();
  const frosted = p.blur && (style === 'sketch' || style === 'modern' || style === 'pixel' || style === 'pixel2' || style === 'retro' || style === 'notebook') && look.colors.panelOpacity < 1;
  paintBackground(ctx, look, r, u, paint, frosted ? 8 * u : 0);
  ctx.restore();

  const pad = 16 * u;
  const content = (inset: number, left = inset): Box => ({ x: r.x + left, y: r.y + inset, w: Math.max(1, r.w - left - inset), h: Math.max(1, r.h - inset * 2) });
  const borderOf = (width: number) => {
    if (width <= 0) return;
    ctx.save();
    ctx.lineWidth = width;
    ctx.strokeStyle = p.borderColor ?? rgba(ink.startsWith('#') ? ink : BASE_TEXT, 0.55);
    shapePath(ctx, { x: r.x + width / 2, y: r.y + width / 2, w: r.w - width, h: r.h - width }, Math.max(0, radius - width / 2));
    ctx.stroke();
    ctx.restore();
  };

  if (style === 'image' && nine) {
    paintNineSlice(ctx, nine, r, look, u);
    return { box: content(p.image.width * u + pad), ink, u };
  }
  if (drawn) {
    shapePath(ctx, r, radius, drawn);
    // «Рамка» is only its line: the background right under the text.
    if (style !== 'outline2') {
      ctx.fillStyle = panel;
      ctx.fill();
    }
    // The line rides the outline itself (half of it out of the plate), like the profile's.
    if (penLine > 0) {
      ctx.lineWidth = penLine * u;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = lineColor;
      ctx.stroke();
    }
    return { box: content(penLine * u + pad), ink, u };
  }
  if (style === 'pixel2') {
    // Crisp cells: the plate stepped in at its corners, its border one cell thick inside it.
    ctx.fillStyle = panel;
    ctx.beginPath();
    stairTo(ctx, r, cell);
    ctx.fill();
    ctx.fillStyle = p.borderColor ?? ink;
    ctx.beginPath();
    stairTo(ctx, r, cell);
    stairTo(ctx, { x: r.x + cell, y: r.y + cell, w: r.w - cell * 2, h: r.h - cell * 2 }, cell);
    ctx.fill('evenodd');
    return { box: content(cell + pad), ink, u };
  }
  if (style === 'retro2') {
    // A window of old Windows: grey, a raised bevel (white and light grey in, dark grey and black out), black text.
    const b = Math.max(1, Math.round(u));
    const ring = (k: number, tl: string, br: string) => {
      ctx.fillStyle = br;
      ctx.fillRect(r.x + k * b, r.y + k * b, r.w - k * b * 2, r.h - k * b * 2);
      ctx.fillStyle = tl;
      ctx.fillRect(r.x + k * b, r.y + k * b, r.w - k * b * 2 - b, r.h - k * b * 2 - b);
    };
    ring(0, '#dfdfdf', '#0a0a0a');
    ring(1, '#ffffff', '#808080');
    ctx.fillStyle = '#c0c0c0';
    ctx.fillRect(r.x + b * 2, r.y + b * 2, r.w - b * 4, r.h - b * 4);
    return { box: content(b * 2 + 14 * u), ink: '#000000', u };
  }
  if (style === 'modern') {
    ctx.fillStyle = panel;
    shapePath(ctx, r, radius);
    ctx.fill();
    borderOf(p.borderWidth * u);
    return { box: content(p.borderWidth * u + pad), ink, u };
  }
  if (style === 'pixel') {
    ctx.fillStyle = panel;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    // Four bars outside the plate: every corner one pixel step in.
    ctx.fillStyle = p.borderColor ?? ink;
    ctx.fillRect(r.x, r.y - pxBorder, r.w, pxBorder);
    ctx.fillRect(r.x, r.y + r.h, r.w, pxBorder);
    ctx.fillRect(r.x - pxBorder, r.y, pxBorder, r.h);
    ctx.fillRect(r.x + r.w, r.y, pxBorder, r.h);
    return { box: content(pad), ink, u };
  }
  if (style === 'retro') {
    ctx.fillStyle = panel;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    // A raised bevel: light top and left, dark bottom and right, a thin inner line of each.
    const b = 2 * u;
    const light = mix(panelHex, '#ffffff', 0.85);
    const dark = mix(panelHex, '#000000', 0.7);
    ctx.fillStyle = light;
    ctx.fillRect(r.x, r.y, r.w, b);
    ctx.fillRect(r.x, r.y, b, r.h);
    ctx.fillStyle = dark;
    ctx.fillRect(r.x, r.y + r.h - b, r.w, b);
    ctx.fillRect(r.x + r.w - b, r.y, b, r.h);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
    ctx.fillRect(r.x + b, r.y + b, r.w - b * 2, u);
    ctx.fillRect(r.x + b, r.y + b, u, r.h - b * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.28)';
    ctx.fillRect(r.x + b, r.y + r.h - b - u, r.w - b * 2, u);
    ctx.fillRect(r.x + r.w - b - u, r.y + b, u, r.h - b * 2);
    return { box: content(b + 14 * u), ink, u };
  }
  if (style === 'notebook') {
    ctx.save();
    shapePath(ctx, r, radius);
    ctx.clip();
    ctx.fillStyle = panel;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    // Squared paper in the accent colour and a red margin line.
    ctx.fillStyle = rgba(accent, 0.22);
    const cell = 22 * u;
    for (let y = r.y + r.h - u; y > r.y; y -= cell) ctx.fillRect(r.x, y, r.w, u);
    for (let x = r.x; x < r.x + r.w; x += cell) ctx.fillRect(x, r.y, u, r.h);
    ctx.fillStyle = 'rgba(214, 84, 84, 0.5)';
    ctx.fillRect(r.x + 34 * u, r.y, u, r.h);
    ctx.restore();
    borderOf(p.borderWidth * u);
    return { box: content(p.borderWidth * u + pad, 48 * u), ink, u };
  }
  if (style === 'outline') {
    const width = Math.max(p.borderWidth, 2) * u;
    borderOf(width);
    return { box: content(width + pad), ink, u };
  }
  return { box: content(pad), ink, u };
}

/**
 * Draws a sign: its text as large as fits the plate (times its size), in its font and colour, on its
 * plate. Returns the canvas drawn on (reused when given).
 */
export function drawSign(sign: ObjectSign, text: string, w: number, h: number, paint: LookPaint, canvas?: HTMLCanvasElement): HTMLCanvasElement {
  const { c, ctx } = sizeCanvas(w, h, canvas);
  const { box, ink } = paintPlate(ctx, sign.look, c.width, c.height, paint);
  // The largest size whose lines fit the box both ways, then smaller by the sign's size.
  let size = Math.floor(box.h);
  let lines: string[] = [];
  for (; size > 6; size = Math.floor(size * 0.9)) {
    ctx.font = `${size}px ${paint.family}`;
    lines = wrap(ctx, text, box.w);
    const tallest = lines.length * size * 1.15;
    if (tallest <= box.h && lines.every((l) => ctx.measureText(l).width <= box.w)) break;
  }
  if (sign.size < 1) {
    size = Math.max(6, Math.floor(size * sign.size));
    ctx.font = `${size}px ${paint.family}`;
    lines = wrap(ctx, text, box.w);
  }
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  ctx.textAlign = sign.align;
  const x = sign.align === 'left' ? box.x : sign.align === 'right' ? box.x + box.w : box.x + box.w / 2;
  const lineH = size * 1.15;
  const top = box.y + box.h / 2 - (lines.length * lineH) / 2 + lineH / 2;
  lines.forEach((l, i) => ctx.fillText(l, x, top + i * lineH));
  return c;
}

/** One line of a drawn leaderboard: the place and who on the left, the value on the right. */
export interface BoardLine {
  left: string;
  right: string;
}

/**
 * Draws a leaderboard on its plate: the title in the sign's face, the rows in the text face, each
 * value pushed to the right with a dotted line leading to it. Empty: a quiet line saying so.
 */
export function drawBoard(sign: ObjectSign, title: string, lines: BoardLine[], empty: string, w: number, h: number, paint: LookPaint, canvas?: HTMLCanvasElement): HTMLCanvasElement {
  const { c, ctx } = sizeCanvas(w, h, canvas);
  const { box, ink } = paintPlate(ctx, sign.look, c.width, c.height, paint);
  // Room for the title plus as many rows as the board shows (at least 3, so a short one isn't huge).
  const rows = Math.max(3, lines.length || 1);
  const unit = box.h / (rows + 1.6);
  ctx.fillStyle = ink;
  ctx.textBaseline = 'middle';
  let titleSize = Math.floor(unit * 1.15);
  ctx.font = `${titleSize}px ${paint.family}`;
  while (titleSize > 8 && ctx.measureText(title).width > box.w) {
    titleSize = Math.floor(titleSize * 0.9);
    ctx.font = `${titleSize}px ${paint.family}`;
  }
  ctx.textAlign = 'center';
  ctx.fillText(title, box.x + box.w / 2, box.y + unit * 0.65);
  const size = Math.floor(unit * 0.62);
  ctx.font = `500 ${size}px ${paint.rowsFamily ?? TEXT_FONT}`;
  const top = box.y + unit * 1.6;
  if (!lines.length) {
    ctx.globalAlpha = 0.55;
    ctx.fillText(empty, box.x + box.w / 2, top + unit * 0.5);
    ctx.globalAlpha = 1;
    return c;
  }
  lines.forEach((l, i) => {
    const y = top + unit * (i + 0.5);
    ctx.textAlign = 'right';
    ctx.fillText(l.right, box.x + box.w, y);
    const rightW = ctx.measureText(l.right).width;
    // The name, cut short with … when it would run into the value.
    let left = l.left;
    const room = box.w - rightW - size * 1.2;
    while (left.length > 1 && ctx.measureText(left).width > room) left = `${left.slice(0, -2)}…`;
    ctx.textAlign = 'left';
    ctx.fillText(left, box.x, y);
    const from = box.x + ctx.measureText(left).width + size * 0.4;
    const to = box.x + box.w - rightW - size * 0.4;
    if (to - from > size) {
      ctx.globalAlpha = 0.35;
      ctx.setLineDash([size * 0.12, size * 0.28]);
      ctx.lineWidth = Math.max(1, size * 0.08);
      ctx.strokeStyle = ink;
      ctx.beginPath();
      ctx.moveTo(from, y + size * 0.3);
      ctx.lineTo(to, y + size * 0.3);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  });
  return c;
}

/** A texture for a sign's canvas, sRGB like the pictures. */
export function signTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
