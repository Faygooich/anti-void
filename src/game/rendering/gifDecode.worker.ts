import { decodeGif, type DecodedGif, type GifDecodeRequest, type GifDecodeResponse } from './gif';

/** Decodes GIFs off the main thread for the texture cache; the frames go back transferred. */
self.onmessage = (e: MessageEvent<GifDecodeRequest>) => {
  const { id, bytes } = e.data;
  let gif: DecodedGif | null;
  try {
    gif = decodeGif(bytes);
  } catch {
    gif = null;
  }
  const reply: GifDecodeResponse = { id, gif };
  (self as unknown as Worker).postMessage(reply, gif ? gif.frames.map((f) => f.buffer as ArrayBuffer) : []);
};
