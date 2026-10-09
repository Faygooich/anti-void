import * as THREE from 'three';
import type { ObjectSign } from '../../types/subspace';

/** Canvas pixels per metre of the sign: crisp up close, small enough for a wall of them. */
const PX_PER_M = 220;
const MAX_PX = 2048;
const FONT = '"Buccaneer Cyr", "Trebuchet MS", "Ubuntu", sans-serif';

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

/**
 * Draws a live sign: the text as large as fits the object's size, in the template's heading
 * face, on its plate (or on nothing). Returns the canvas drawn on (reused when given).
 */
export function drawSign(sign: ObjectSign, text: string, w: number, h: number, canvas?: HTMLCanvasElement): HTMLCanvasElement {
  const c = canvas ?? document.createElement('canvas');
  const scale = Math.min(1, MAX_PX / Math.max(w, h) / PX_PER_M);
  c.width = Math.max(16, Math.round(w * PX_PER_M * scale));
  c.height = Math.max(16, Math.round(h * PX_PER_M * scale));
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  const pad = Math.round(Math.min(c.width, c.height) * 0.08);
  if (sign.background) {
    ctx.fillStyle = sign.background;
    ctx.beginPath();
    ctx.roundRect(0, 0, c.width, c.height, pad);
    ctx.fill();
  }
  const boxW = c.width - pad * 2;
  const boxH = c.height - pad * 2;
  // The largest size whose lines fit the box both ways.
  let size = Math.floor(boxH);
  let lines: string[] = [];
  for (; size > 6; size = Math.floor(size * 0.9)) {
    ctx.font = `${size}px ${FONT}`;
    lines = wrap(ctx, text, boxW);
    const tallest = lines.length * size * 1.15;
    if (tallest <= boxH && lines.every((l) => ctx.measureText(l).width <= boxW)) break;
  }
  ctx.fillStyle = sign.color;
  ctx.textBaseline = 'middle';
  ctx.textAlign = sign.align;
  const x = sign.align === 'left' ? pad : sign.align === 'right' ? c.width - pad : c.width / 2;
  const lineH = size * 1.15;
  const top = c.height / 2 - (lines.length * lineH) / 2 + lineH / 2;
  lines.forEach((l, i) => ctx.fillText(l, x, top + i * lineH));
  return c;
}

const TEXT_FONT = '"Inter Variable", "Inter", system-ui, sans-serif';

/** One line of a drawn leaderboard: the place and who on the left, the value on the right. */
export interface BoardLine {
  left: string;
  right: string;
}

/**
 * Draws a leaderboard on its plate: the title in the heading face, the rows in the text face, each
 * value pushed to the right with a dotted line leading to it. Empty: a quiet line saying so.
 */
export function drawBoard(sign: ObjectSign, title: string, lines: BoardLine[], empty: string, w: number, h: number, canvas?: HTMLCanvasElement): HTMLCanvasElement {
  const c = canvas ?? document.createElement('canvas');
  const scale = Math.min(1, MAX_PX / Math.max(w, h) / PX_PER_M);
  c.width = Math.max(16, Math.round(w * PX_PER_M * scale));
  c.height = Math.max(16, Math.round(h * PX_PER_M * scale));
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);
  const pad = Math.round(Math.min(c.width, c.height) * 0.07);
  if (sign.background) {
    ctx.fillStyle = sign.background;
    ctx.beginPath();
    ctx.roundRect(0, 0, c.width, c.height, pad);
    ctx.fill();
  }
  const boxW = c.width - pad * 2;
  // Room for the title plus as many rows as the board shows (at least 3, so a short one isn't huge).
  const rows = Math.max(3, lines.length || 1);
  const unit = (c.height - pad * 2) / (rows + 1.6);
  ctx.fillStyle = sign.color;
  ctx.textBaseline = 'middle';
  let titleSize = Math.floor(unit * 1.15);
  ctx.font = `${titleSize}px ${FONT}`;
  while (titleSize > 8 && ctx.measureText(title).width > boxW) {
    titleSize = Math.floor(titleSize * 0.9);
    ctx.font = `${titleSize}px ${FONT}`;
  }
  ctx.textAlign = 'center';
  ctx.fillText(title, c.width / 2, pad + unit * 0.65);
  const size = Math.floor(unit * 0.62);
  ctx.font = `500 ${size}px ${TEXT_FONT}`;
  const top = pad + unit * 1.6;
  if (!lines.length) {
    ctx.globalAlpha = 0.55;
    ctx.fillText(empty, c.width / 2, top + unit * 0.5);
    ctx.globalAlpha = 1;
    return c;
  }
  lines.forEach((l, i) => {
    const y = top + unit * (i + 0.5);
    ctx.textAlign = 'right';
    ctx.fillText(l.right, pad + boxW, y);
    const rightW = ctx.measureText(l.right).width;
    // The name, cut short with … when it would run into the value.
    let left = l.left;
    const room = boxW - rightW - size * 1.2;
    while (left.length > 1 && ctx.measureText(left).width > room) left = `${left.slice(0, -2)}…`;
    ctx.textAlign = 'left';
    ctx.fillText(left, pad, y);
    const from = pad + ctx.measureText(left).width + size * 0.4;
    const to = pad + boxW - rightW - size * 0.4;
    if (to - from > size) {
      ctx.globalAlpha = 0.35;
      ctx.setLineDash([size * 0.12, size * 0.28]);
      ctx.lineWidth = Math.max(1, size * 0.08);
      ctx.strokeStyle = sign.color;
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
