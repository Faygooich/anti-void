/** Turns one PNG into a WebP by the same rules as the game's uploads (src/storage/webpPolicy.ts). */
import { readFile } from 'node:fs/promises';
import { setPriority } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';
import decodePng, { init as initPng } from '@jsquash/png/decode.js';
import decodeWebp, { init as initDecode } from '@jsquash/webp/decode.js';
import encodeWebp, { init as initEncode } from '@jsquash/webp/encode.js';
import { MAX_IMAGE_SIDE } from '../src/config/character';
import { canRepack, pngDimensions } from '../src/storage/losslessPng';
import { FLAT_WEBP, isFlat, PHOTO_WEBP, sameAfterEncoding } from '../src/storage/webpPolicy';

const CODECS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'codecs');
const wasm = async (name: string) => WebAssembly.compile(await readFile(path.join(CODECS, name)));

async function compress(file: string): Promise<Uint8Array | null> {
  const png = new Uint8Array(await readFile(file));
  if (!canRepack(png, Infinity)) return null;
  // A few bytes can declare a picture of gigabytes once decoded: nothing bigger than the game takes is opened.
  const size = pngDimensions(png);
  if (!size || size.width > MAX_IMAGE_SIDE || size.height > MAX_IMAGE_SIDE) return null;
  await initPng(await wasm('squoosh_png_bg.wasm'));
  await initEncode(await wasm('webp_enc.wasm'));
  await initDecode(await wasm('webp_dec.wasm'));
  const pixels = await decodePng(png.buffer);
  const flat = isFlat(pixels.data);
  const encoded = await encodeWebp(pixels, flat ? FLAT_WEBP : PHOTO_WEBP);
  return sameAfterEncoding(pixels, await decodeWebp(encoded), flat) ? new Uint8Array(encoded) : null;
}

// The host has half a core: whatever players need goes first.
try {
  setPriority(19);
} catch {
  // Not allowed here: it just runs at the usual priority.
}

compress(workerData as string).then(
  (bytes) => parentPort?.postMessage(bytes),
  (err: unknown) => {
    console.error('Image encode failed:', workerData, err);
    parentPort?.postMessage(null);
  },
);
