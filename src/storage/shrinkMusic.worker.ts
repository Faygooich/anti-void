/** Encodes interleaved stereo PCM (48 kHz floats) to Opus in WebM. */
import LibAV from 'libav.js/default-cli';
import factoryUrl from '../../node_modules/libav.js/dist/libav-6.10.9.0-default-cli.wasm.mjs?url';
import wasmUrl from '../../node_modules/libav.js/dist/libav-6.10.9.0-default-cli.wasm.wasm?url';

export interface ShrinkMusicJob {
  pcm: Float32Array<ArrayBuffer>;
  kbps: number;
}

/** libav's build can't read raw samples, only containers: a 16-bit stereo WAV at 48 kHz. */
function toWav(pcm: Float32Array): Uint8Array {
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (at: number, s: string) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  text(0, 'RIFF');
  out.setUint32(4, 36 + pcm.length * 2, true);
  text(8, 'WAVEfmt ');
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 2, true);
  out.setUint32(24, 48000, true);
  out.setUint32(28, 48000 * 4, true);
  out.setUint16(32, 4, true);
  out.setUint16(34, 16, true);
  text(36, 'data');
  out.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i]!)) * 32767, true);
  return new Uint8Array(out.buffer);
}

async function encode({ pcm, kbps }: ShrinkMusicJob): Promise<Uint8Array<ArrayBuffer> | null> {
  const av = await LibAV.LibAV({ noworker: true, nothreads: true, toImport: factoryUrl, wasmurl: wasmUrl });
  await av.writeFile('in', toWav(pcm));
  const code = await av.ffmpeg('-nostdin', '-loglevel', 'error', '-y', '-i', 'in', '-c:a', 'libopus', '-b:a', `${kbps}k`, '-vbr', 'on', '-application', 'audio', '-f', 'webm', 'out.webm');
  return code === 0 ? new Uint8Array(await av.readFile('out.webm')) : null;
}

self.onmessage = (e: MessageEvent<ShrinkMusicJob>) => {
  encode(e.data).then(
    (result) => postMessage(result),
    (err: unknown) => {
      console.error('Music encode failed: ' + String(err));
      postMessage(null);
    },
  );
};
