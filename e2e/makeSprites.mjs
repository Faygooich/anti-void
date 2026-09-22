// Generates small test PNGs (no dependencies): soft coloured shapes at the default part sizes.
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 8 + data.length);
  return out;
}
function png(w, h, pixel) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; for (let x = 0; x < w; x++) { const p = pixel(x, y); raw.set(p, y * (w * 4 + 1) + 1 + x * 4); } }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const ellipse = (w, h, rgb, frames = 1) => (x, y) => {
  const fw = w / frames; const f = Math.floor(x / fw); const lx = x - f * fw;
  const dx = (lx - fw / 2) / (fw / 2 - 2); const dy = (y - h / 2) / (h / 2 - 2);
  const inside = dx * dx + dy * dy <= 1;
  const shade = 1 - 0.08 * f;
  return inside ? [Math.round(rgb[0] * shade), Math.round(rgb[1] * shade), Math.round(rgb[2] * shade), 255] : [0, 0, 0, 0];
};
const rect = (w, h, rgb, frames = 1) => (x, y) => {
  const fw = w / frames; const f = Math.floor(x / fw); const lx = x - f * fw; const pad = 6;
  const inside = lx > pad && lx < fw - pad && y > pad && y < h - pad;
  return inside ? [rgb[0], (rgb[1] + f * 30) % 256, rgb[2], 255] : [0, 0, 0, 0];
};
mkdirSync('e2e/out/sprites', { recursive: true });
const files = {
  'head.png': png(256, 240, ellipse(256, 240, [255, 196, 170])),
  'torso.png': png(240, 280, ellipse(240, 280, [140, 170, 240])),
  'arm-sheet.png': png(88 * 4, 240, rect(88 * 4, 240, [250, 170, 90], 4)),
  'leg.png': png(104, 232, rect(104, 232, [90, 110, 160])),
  'poster.png': png(360, 480, rect(360, 480, [240, 120, 150])),
  'lamp-sheet.png': png(400, 300, ellipse(400, 300, [255, 220, 90], 2)),
  'wrong.png': png(100, 100, rect(100, 100, [10, 10, 10])),
};
for (const [name, data] of Object.entries(files)) writeFileSync(`e2e/out/sprites/${name}`, data);
console.log('sprites:', Object.keys(files).join(', '));
