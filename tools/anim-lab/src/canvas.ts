import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { glyph } from './font';

/*
 * A tiny software canvas: anti-aliased polygons (by supersampling), lines, dots and a pixel font,
 * written out as PNG. No native dependencies, so the lab runs anywhere Node does.
 */

export type RGB = readonly [number, number, number];
export interface Pt {
  x: number;
  y: number;
}


export class Canvas {
  readonly buf: Float32Array;
  readonly W: number;
  readonly H: number;

  /** Supersampling: shapes are filled at SS×SS samples per pixel. */
  private readonly SS: number;

  constructor(
    readonly width: number,
    readonly height: number,
    bg: RGB = [246, 245, 241],
    ss = 3,
  ) {
    this.SS = ss;
    const SS = ss;
    this.W = width * SS;
    this.H = height * SS;
    this.buf = new Float32Array(this.W * this.H * 3);
    this.clear(bg);
  }

  clear(bg: RGB = [246, 245, 241]): void {
    const b = this.buf;
    b[0] = bg[0];
    b[1] = bg[1];
    b[2] = bg[2];
    // Doubling copies: fast even for big supersampled buffers.
    for (let n = 3; n < b.length; n *= 2) b.copyWithin(n, 0, Math.min(n, b.length - n));
  }

  private blend(i: number, c: RGB, a: number): void {
    const o = i * 3;
    const b = this.buf;
    b[o] = b[o]! + (c[0] - b[o]!) * a;
    b[o + 1] = b[o + 1]! + (c[1] - b[o + 1]!) * a;
    b[o + 2] = b[o + 2]! + (c[2] - b[o + 2]!) * a;
  }

  /** Fills a polygon given in pixels (non-zero winding). */
  poly(pts: readonly Pt[], c: RGB, a = 1): void {
    if (pts.length < 3) return;
    const SS = this.SS;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      minY = Math.min(minY, p.y);
      maxY = Math.max(maxY, p.y);
    }
    const y0 = Math.max(0, Math.floor(minY * SS));
    const y1 = Math.min(this.H - 1, Math.ceil(maxY * SS));
    const xs: { x: number; w: number }[] = [];
    for (let sy = y0; sy <= y1; sy++) {
      const y = (sy + 0.5) / SS;
      xs.length = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
        const a1 = pts[j]!;
        const b1 = pts[i]!;
        if (a1.y <= y !== b1.y <= y) xs.push({ x: a1.x + ((y - a1.y) / (b1.y - a1.y)) * (b1.x - a1.x), w: b1.y > a1.y ? 1 : -1 });
      }
      xs.sort((p, q) => p.x - q.x);
      let wind = 0;
      for (let k = 0; k < xs.length - 1; k++) {
        wind += xs[k]!.w;
        if (wind === 0) continue;
        const sx0 = Math.max(0, Math.ceil(xs[k]!.x * SS - 0.5));
        const sx1 = Math.min(this.W - 1, Math.floor(xs[k + 1]!.x * SS - 0.5));
        for (let sx = sx0; sx <= sx1; sx++) this.blend(sy * this.W + sx, c, a);
      }
    }
  }

  /** A closed outline. */
  outline(pts: readonly Pt[], c: RGB, width = 1, a = 1): void {
    for (let i = 0; i < pts.length; i++) this.line(pts[i]!, pts[(i + 1) % pts.length]!, c, width, a, false);
  }

  line(p: Pt, q: Pt, c: RGB, width = 1, a = 1, caps = true): void {
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return;
    const nx = (-dy / len) * (width / 2);
    const ny = (dx / len) * (width / 2);
    this.poly([{ x: p.x + nx, y: p.y + ny }, { x: q.x + nx, y: q.y + ny }, { x: q.x - nx, y: q.y - ny }, { x: p.x - nx, y: p.y - ny }], c, a);
    if (caps && width > 2) this.dot(q, width / 2, c, a);
  }

  polyline(pts: readonly Pt[], c: RGB, width = 1, a = 1): void {
    for (let i = 1; i < pts.length; i++) this.line(pts[i - 1]!, pts[i]!, c, width, a);
  }

  dot(p: Pt, r: number, c: RGB, a = 1): void {
    const n = Math.max(8, Math.min(32, Math.round(r * 3)));
    const pts: Pt[] = [];
    for (let i = 0; i < n; i++) pts.push({ x: p.x + Math.cos((i / n) * Math.PI * 2) * r, y: p.y + Math.sin((i / n) * Math.PI * 2) * r });
    this.poly(pts, c, a);
  }

  ring(p: Pt, r: number, c: RGB, width = 1, a = 1): void {
    const n = Math.max(12, Math.min(64, Math.round(r)));
    const pts: Pt[] = [];
    for (let i = 0; i < n; i++) pts.push({ x: p.x + Math.cos((i / n) * Math.PI * 2) * r, y: p.y + Math.sin((i / n) * Math.PI * 2) * r });
    this.outline(pts, c, width, a);
  }

  rect(x: number, y: number, w: number, h: number, c: RGB, a = 1): void {
    this.poly([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], c, a);
  }

  /** Pixel-font text, `size` = pixels per font dot. Returns the width drawn. */
  text(s: string, x: number, y: number, c: RGB, size = 1, a = 1): number {
    let cx = x;
    for (const ch of s) {
      const g = glyph(ch);
      for (let row = 0; row < 7; row++) {
        for (let col = 0; col < 5; col++) {
          if (g[row]!.charCodeAt(col) !== 35) continue; // '#'
          this.rect(cx + col * size, y + row * size, size, size, c, a);
        }
      }
      cx += 6 * size;
    }
    return cx - x;
  }

  static textWidth(s: string, size = 1): number {
    return [...s].length * 6 * size;
  }

  /** The downsampled image, RGBA bytes. */
  pixels(): Uint8Array {
    const out = new Uint8Array(this.width * this.height * 4);
    const SS = this.SS;
    const n = SS * SS;
    const buf = this.buf;
    const row = this.W * 3;
    const acc = new Float32Array(this.width * 3);
    for (let y = 0; y < this.height; y++) {
      acc.fill(0);
      for (let sy = 0; sy < SS; sy++) {
        let i = (y * SS + sy) * row;
        for (let x = 0; x < this.width; x++) {
          const a = x * 3;
          for (let sx = 0; sx < SS; sx++, i += 3) {
            acc[a] = acc[a]! + buf[i]!;
            acc[a + 1] = acc[a + 1]! + buf[i + 1]!;
            acc[a + 2] = acc[a + 2]! + buf[i + 2]!;
          }
        }
      }
      let o = y * this.width * 4;
      for (let x = 0; x < this.width * 3; x += 3, o += 4) {
        out[o] = acc[x]! / n + 0.5;
        out[o + 1] = acc[x + 1]! / n + 0.5;
        out[o + 2] = acc[x + 2]! / n + 0.5;
        out[o + 3] = 255;
      }
    }
    return out;
  }

  savePng(path: string): void {
    writeFileSync(path, encodePng(this.width, this.height, this.pixels()));
  }
}

const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), Buffer.from(data)])), 8 + data.length);
  return out;
}
export function encodePng(w: number, h: number, rgba: Uint8Array): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', new Uint8Array(0))]);
}
