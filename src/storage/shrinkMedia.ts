import { musicKbps } from '../config/character';

/** Runs one worker for one job; null when it fails or workers are missing. */
function inWorker<R>(create: () => Worker, job: unknown, transfer: Transferable[] = []): Promise<R | null> {
  if (typeof Worker === 'undefined') return Promise.resolve(null);
  const worker = create();
  return new Promise<R | null>((resolve) => {
    worker.onmessage = (e: MessageEvent<R | null>) => resolve(e.data);
    worker.onerror = () => resolve(null);
    worker.postMessage(job, transfer);
  }).finally(() => worker.terminate());
}

/** A GIF under the size limit, or null when it can't be made to fit. */
export function shrinkGif(bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer> | null> {
  // Vite finds a worker only when `new URL` is written inside `new Worker` like this.
  return inWorker(() => new Worker(new URL('./shrinkGif.worker.ts', import.meta.url), { type: 'module' }), bytes);
}

/**
 * A track as Opus at the bitrate its size calls for. Null keeps the original: the browser can't
 * decode it, or the result wouldn't be smaller by a tenth.
 */
export async function shrinkMusic(file: File): Promise<File | null> {
  try {
    const decoded = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await file.arrayBuffer());
    const left = decoded.getChannelData(0);
    const right = decoded.numberOfChannels > 1 ? decoded.getChannelData(1) : left;
    const pcm = new Float32Array(left.length * 2);
    for (let i = 0; i < left.length; i++) {
      pcm[i * 2] = left[i]!;
      pcm[i * 2 + 1] = right[i]!;
    }
    const webm = await inWorker<Uint8Array<ArrayBuffer>>(
      () => new Worker(new URL('./shrinkMusic.worker.ts', import.meta.url), { type: 'module' }),
      { pcm, kbps: musicKbps(file.size) },
      [pcm.buffer],
    );
    if (!webm || webm.length >= file.size * 0.9) return null;
    return new File([webm], file.name.replace(/\.[^.]*$/, '') + '.webm', { type: 'audio/webm' });
  } catch {
    return null;
  }
}
