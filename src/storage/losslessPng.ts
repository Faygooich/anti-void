/** Bigger PNGs are kept as they are: encoding one would freeze the page for too long. */
const MAX_PNG_BYTES = 8 * 1024 * 1024;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
/** Chunks that change how a browser shows the pixels; a WebP made from the raw values would look different. */
const COLOUR_CHUNKS = new Set(['iCCP', 'gAMA', 'cHRM']);

/** Only plain 8-bit PNGs without colour management: everything else can't be carried over exactly. */
/** The width and height a PNG's header declares (the picture is not decoded), or null when it is not a PNG. */
export function pngDimensions(b: Uint8Array): { width: number; height: number } | null {
  if (b.length < 24 || !PNG_SIGNATURE.every((v, i) => b[i] === v)) return null;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

export function canRepack(b: Uint8Array, maxBytes = MAX_PNG_BYTES): boolean {
  if (b.length > maxBytes || b.length < 33 || !PNG_SIGNATURE.every((v, i) => b[i] === v)) return false;
  if (b[24] === 16) return false;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; at + 8 <= b.length; ) {
    const type = String.fromCharCode(b[at + 4]!, b[at + 5]!, b[at + 6]!, b[at + 7]!);
    if (type === 'IDAT') return true;
    if (COLOUR_CHUNKS.has(type)) return false;
    at += 12 + view.getUint32(at);
  }
  return false;
}

/**
 * The same picture as a lossless WebP, or null to keep the PNG: when it can't be carried over
 * exactly, isn't smaller, or anything fails. The work runs in a worker, so a big picture doesn't
 * freeze the page; where workers are missing the PNG simply stays.
 */
export async function pngToLosslessWebp(png: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!canRepack(png) || typeof Worker === 'undefined') return null;
  const worker = new Worker(new URL('./losslessPng.worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<Uint8Array<ArrayBuffer> | null>((resolve) => {
      worker.onmessage = (e: MessageEvent<Uint8Array<ArrayBuffer> | null>) => resolve(e.data);
      worker.onerror = () => resolve(null);
      worker.postMessage(png);
    });
  } finally {
    worker.terminate();
  }
}
