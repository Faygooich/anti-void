// Copies the WebAssembly codecs the music encoder loads at run time next to the server bundle.
import { cpSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';

const target = 'dist-server/codecs';
mkdirSync(target, { recursive: true });
const core = 'node_modules/@ffmpeg/core/dist/esm';
for (const name of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) cpSync(path.join(core, name), path.join(target, name));
for (const f of ['png/codec/pkg/squoosh_png_bg.wasm', 'webp/codec/enc/webp_enc.wasm', 'webp/codec/dec/webp_dec.wasm']) cpSync(`node_modules/@jsquash/${f}`, path.join(target, path.basename(f)));
const libav = 'node_modules/libav.js/dist';
for (const name of readdirSync(libav)) {
  if (name === 'libav-default-cli.mjs' || /^libav-[\d.]+-default-cli\.(mjs|wasm\.mjs|wasm\.wasm)$/.test(name)) cpSync(path.join(libav, name), path.join(target, name));
}
