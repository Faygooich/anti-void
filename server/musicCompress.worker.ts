/**
 * Re-encodes one music file to Opus in WebM, in two WebAssembly builds of ffmpeg: @ffmpeg/core
 * reads every format but crashes in its Opus encoder, libav.js encodes Opus but reads only a few
 * formats. So the first turns the file into FLAC, the second makes Opus out of that.
 */
import { readFile } from 'node:fs/promises';
import { setPriority } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parentPort, workerData } from 'node:worker_threads';

const CODECS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'codecs');

export interface CompressJob {
  file: string;
  kbps: number;
}

interface FfmpegCore {
  FS: { writeFile(name: string, data: Uint8Array): void; readFile(name: string): Uint8Array };
  exec(...args: string[]): number;
}

async function toFlac(input: Uint8Array): Promise<Uint8Array> {
  // The core is a browser build: it looks for these and takes its .wasm from wasmBinary.
  Object.assign(globalThis, { self: globalThis, importScripts: () => undefined });
  Object.defineProperty(globalThis, 'location', { value: { href: 'file:///codecs/' }, configurable: true });
  const url = pathToFileURL(path.join(CODECS, 'ffmpeg-core.js')).href;
  const { default: create } = (await import(url)) as { default: (o: object) => Promise<FfmpegCore> };
  const core = await create({
    wasmBinary: await readFile(path.join(CODECS, 'ffmpeg-core.wasm')),
    mainScriptUrlOrBlob: `x#${btoa(JSON.stringify({ wasmURL: 'w', workerURL: 'x' }))}`,
    print: () => undefined,
    printErr: () => undefined,
  });
  core.FS.writeFile('in', input);
  core.exec('-nostdin', '-y', '-i', 'in', '-vn', '-sn', '-map_metadata', '-1', '-ac', '2', '-c:a', 'flac', 'out.flac');
  return core.FS.readFile('out.flac');
}

interface Libav {
  writeFile(name: string, data: Uint8Array): Promise<unknown>;
  readFile(name: string): Promise<Uint8Array>;
  ffmpeg(...args: string[]): Promise<number>;
}

async function toOpus(flac: Uint8Array, kbps: number): Promise<Uint8Array | null> {
  const url = pathToFileURL(path.join(CODECS, 'libav-default-cli.mjs')).href;
  const { default: LibAV } = (await import(url)) as { default: { LibAV(o: object): Promise<Libav> } };
  const av = await LibAV.LibAV({ noworker: true, nothreads: true, base: pathToFileURL(CODECS).href });
  await av.writeFile('in', flac);
  const code = await av.ffmpeg('-nostdin', '-loglevel', 'error', '-y', '-i', 'in', '-c:a', 'libopus', '-b:a', `${kbps}k`, '-vbr', 'on', '-application', 'audio', '-f', 'webm', 'out.webm');
  return code === 0 ? av.readFile('out.webm') : null;
}

async function compress({ file, kbps }: CompressJob): Promise<Uint8Array | null> {
  return toOpus(await toFlac(new Uint8Array(await readFile(file))), kbps);
}

// The host has half a core: whatever players need goes first.
try {
  setPriority(19);
} catch {
  // Not allowed here: it just runs at the usual priority.
}

compress(workerData as CompressJob).then(
  (bytes) => parentPort?.postMessage(bytes),
  (err: unknown) => {
    console.error('Music encode failed:', workerData, err);
    parentPort?.postMessage(null);
  },
);
