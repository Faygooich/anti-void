import { decode as decodePng } from '@jsquash/png';
import { decode as decodeWebp, encode as encodeWebp } from '@jsquash/webp';
import { FLAT_WEBP, isFlat, PHOTO_WEBP, sameAfterEncoding } from './webpPolicy';

/** Every result is decoded back and checked before it is used. */
async function repack(png: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  const source = png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength);
  const pixels = await decodePng(source);
  const flat = isFlat(pixels.data);
  const encoded = await encodeWebp(pixels, flat ? FLAT_WEBP : PHOTO_WEBP);
  if (encoded.byteLength >= png.byteLength) return null;
  return sameAfterEncoding(pixels, await decodeWebp(encoded), flat) ? new Uint8Array(encoded) : null;
}

self.onmessage = (e: MessageEvent<Uint8Array<ArrayBuffer>>) => {
  repack(e.data).then(
    (result) => postMessage(result),
    () => postMessage(null),
  );
};
