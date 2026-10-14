/* global console, process */
// ffmpeg and ffprobe for the promo: $FFMPEG / $FFPROBE, or a portable copy in tools/promo/.local/ff
// installed on first use with npm (ffmpeg-static, ffprobe-static). The project's package.json is
// never touched.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { LOCAL } from './paths.mjs';

const FF_DIR = join(LOCAL, 'ff');

function install() {
  mkdirSync(FF_DIR, { recursive: true });
  console.log('installing portable ffmpeg into', FF_DIR);
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['i', 'ffmpeg-static@5.2.0', 'ffprobe-static@3.1.0', '--prefix', FF_DIR, '--no-audit', '--no-fund'], { stdio: 'inherit', shell: process.platform === 'win32' });
}

export function ffmpegPath() {
  if (process.env.FFMPEG) return process.env.FFMPEG;
  const exe = join(FF_DIR, 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  if (!existsSync(exe)) install();
  return exe;
}

export function ffprobePath() {
  if (process.env.FFPROBE) return process.env.FFPROBE;
  const dir = join(FF_DIR, 'node_modules', 'ffprobe-static', 'bin', process.platform, process.arch);
  const exe = join(dir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
  if (!existsSync(exe)) install();
  return exe;
}

export const ffmpeg = (args, opts = {}) => execFileSync(ffmpegPath(), ['-v', 'error', '-y', ...args], { maxBuffer: 1 << 30, ...opts });

export function probe(file) {
  const out = execFileSync(ffprobePath(), ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height,r_frame_rate,nb_frames', '-of', 'json', file]).toString();
  return JSON.parse(out);
}
