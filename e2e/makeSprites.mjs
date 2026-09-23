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
/**
 * A minimal animated GIF: 2-bit palette (index 0 transparent), LZW "uncompressed" — a clear code
 * every two literals keeps the code size at 3 bits, so no dictionary is needed.
 */
function gif(w, h, frames, delayCs) {
  const bytes = [];
  const u16 = (v) => bytes.push(v & 255, v >> 8);
  bytes.push(...Buffer.from('GIF89a'));
  u16(w); u16(h);
  bytes.push(0xf1, 0, 0); // global colour table, 4 entries
  bytes.push(0, 0, 0, 240, 120, 150, 120, 200, 140, 90, 110, 220);
  bytes.push(0x21, 0xff, 11, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0); // loop forever
  for (const pixel of frames) {
    bytes.push(0x21, 0xf9, 4, 0x09, delayCs & 255, delayCs >> 8, 0, 0); // disposal 2, transparent index 0
    bytes.push(0x2c); u16(0); u16(0); u16(w); u16(h); bytes.push(0);
    bytes.push(2); // LZW minimum code size
    const codes = [4];
    let n = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      codes.push(pixel(x, y));
      if (++n % 2 === 0) codes.push(4);
    }
    codes.push(5);
    const out = [];
    let acc = 0, bits = 0;
    for (const c of codes) { acc |= c << bits; bits += 3; while (bits >= 8) { out.push(acc & 255); acc >>= 8; bits -= 8; } }
    if (bits) out.push(acc & 255);
    for (let i = 0; i < out.length; i += 255) { const part = out.slice(i, i + 255); bytes.push(part.length, ...part); }
    bytes.push(0);
  }
  bytes.push(0x3b);
  return Buffer.from(bytes);
}

/** One second of a soft sine as 16-bit mono WAV, for the music player. */
function wav(seconds, freq) {
  const rate = 8000; const n = rate * seconds; const data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 6000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

// An arch: two pillars and a lintel, empty in the middle — AUTO must leave the opening walkable.
const arch = (w, h) => (x, y) => (x < w * 0.25 || x > w * 0.75 || y < h * 0.2 ? [180, 160, 140, 255] : [0, 0, 0, 0]);

mkdirSync('e2e/out/sprites', { recursive: true });
const files = {
  'head.png': png(256, 240, ellipse(256, 240, [255, 196, 170])),
  'torso.png': png(240, 280, ellipse(240, 280, [140, 170, 240])),
  'arm-sheet.png': png(88 * 4, 240, rect(88 * 4, 240, [250, 170, 90], 4)),
  'leg.png': png(104, 232, rect(104, 232, [90, 110, 160])),
  'poster.png': png(360, 480, rect(360, 480, [240, 120, 150])),
  'lamp-sheet.png': png(400, 300, ellipse(400, 300, [255, 220, 90], 2)),
  'wrong.png': png(100, 100, rect(100, 100, [10, 10, 10])),
  'arch.png': png(200, 200, arch(200, 200)),
  'blink.gif': gif(48, 64, [(x, y) => (x > 6 && x < 42 && y > 6 && y < 58 ? 1 : 0), (x, y) => (x > 12 && x < 36 && y > 12 && y < 52 ? 2 : 3)], 20),
  // Dithered transparency (checkerboard alpha), several frames — the slow case for AUTO hitboxes.
  'dither.gif': gif(160, 160, [0, 1, 2, 3].map((f) => (x, y) => ((x + y + f) % 2 === 0 && Math.hypot(x - 80, y - 80) < 70 ? 1 + (f % 3) : 0)), 12),
  'tune.wav': wav(2, 440),
};
for (const [name, data] of Object.entries(files)) writeFileSync(`e2e/out/sprites/${name}`, data);
console.log('sprites:', Object.keys(files).join(', '));
