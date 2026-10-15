/* global console */
// The film's sound and the video: the track (from the film's start) plus the plan's sound cues,
// muxed with the composed frames into out/<film>.mp4, and a copy under 30 MB for sending.
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { ffmpeg } from './ffmpeg.mjs';
import { filmDir, LOCAL, OUT } from './paths.mjs';

const IF = join(LOCAL, 'sfx/kenney_interface-sounds/Audio');
const IM = join(LOCAL, 'sfx/kenney_impact-sounds/Audio');
const RPG = join(LOCAL, 'sfx/kenney_rpg-audio/Audio');
const GEN = join(LOCAL, 'sfx/gen');

/** Whooshes: pink noise through a band, faded in and out (made here, no licence to think about). */
function synth(name, dur, lo, hi, vol) {
  mkdirSync(GEN, { recursive: true });
  const file = join(GEN, `${name}.wav`);
  if (!existsSync(file)) ffmpeg(['-f', 'lavfi', '-i', `anoisesrc=d=${dur}:c=pink:a=${vol}`, '-af', `highpass=f=${lo},lowpass=f=${hi},afade=t=in:d=${dur * 0.55}:curve=qsin,afade=t=out:st=${dur * 0.55}:d=${dur * 0.45}:curve=qsin`, '-ar', '44100', '-ac', '2', file]);
  return file;
}

/** The names a film's cues use, and what they sound like. */
export function sounds() {
  const map = {
    whoosh: synth('whoosh', 0.32, 300, 4200, 0.9),
    whooshLow: synth('whoosh-low', 0.45, 80, 1400, 1.0),
    scratch: join(IF, 'scratch_002.ogg'),
    click: join(IF, 'click_002.ogg'),
    confirm: join(IF, 'confirmation_002.ogg'),
    glitch: join(IF, 'glitch_002.ogg'),
    open: join(IF, 'open_001.ogg'),
    tick: join(IF, 'tick_001.ogg'),
    maximize: join(IF, 'maximize_003.ogg'),
  };
  for (let i = 1; i <= 5; i++) map[`scratch${i}`] = join(IF, `scratch_00${i}.ogg`);
  for (let i = 1; i <= 4; i++) map[`drop${i}`] = join(IF, `drop_00${i}.ogg`);
  for (let i = 1; i <= 8; i++) map[`select${i}`] = join(IF, `select_00${i}.ogg`);
  for (let i = 0; i < 5; i++) map[`soft${i}`] = join(IM, `impactSoft_medium_00${i}.ogg`);
  for (let i = 0; i < 5; i++) map[`impact${i}`] = join(IM, `impactGeneric_light_00${i}.ogg`);
  for (let i = 1; i <= 3; i++) map[`bookFlip${i}`] = join(RPG, `bookFlip${i}.ogg`);
  for (let i = 1; i <= 3; i++) map[`bookPlace${i}`] = join(RPG, `bookPlace${i}.ogg`);
  return map;
}

export function mix(plan, { draft = false } = {}) {
  const frames = join(filmDir(plan.name), 'frames', 'film');
  const map = sounds();
  // A scratch cue cycles through the five pen sounds so repeats don't sound copied.
  let pen = 0;
  const cues = plan.cues.map(([t, name, vol = 1]) => {
    const key = name === 'scratch' ? `scratch${(pen++ % 5) + 1}` : name;
    const file = map[key];
    if (!file || !existsSync(file)) throw new Error(`sound «${name}» missing (${file}); run promo.mjs fetch`);
    return [t, file, vol];
  });
  const duration = plan.frames / plan.fps;
  const out = join(OUT, `${plan.name}${draft ? '-draft' : ''}.mp4`);
  mkdirSync(OUT, { recursive: true });
  const args = ['-framerate', String(plan.fps), '-i', join(frames, '%05d.png'), '-ss', String(plan.track.start ?? 0), '-i', plan.track.file];
  cues.forEach(([, file]) => args.push('-i', file));
  const parts = [`[1:a]volume=${plan.track.volume ?? 0.9},apad[music]`];
  cues.forEach(([t, , vol], i) => {
    const ms = Math.max(0, Math.round(t * 1000));
    parts.push(`[${i + 2}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${vol},adelay=${ms}|${ms}[s${i}]`);
  });
  // A short fade at the very end so the film never stops on a click.
  parts.push(`[music]${cues.map((_, i) => `[s${i}]`).join('')}amix=inputs=${cues.length + 1}:normalize=0:duration=first,alimiter=limit=0.9,afade=t=out:st=${Math.max(0, duration - 0.25)}:d=0.25,atrim=0:${duration}[a]`);
  args.push('-filter_complex', parts.join(';'), '-map', '0:v', '-map', '[a]', '-c:v', 'libx264', '-preset', draft ? 'veryfast' : 'slow', '-crf', draft ? '22' : '16', '-pix_fmt', 'yuv420p', '-r', String(plan.fps), '-c:a', 'aac', '-b:a', '256k', '-t', String(duration), '-movflags', '+faststart', out);
  ffmpeg(args, { stdio: 'inherit' });
  let share = out;
  if (statSync(out).size > 29 * 1024 * 1024) {
    share = out.replace(/\.mp4$/, '-share.mp4');
    ffmpeg(['-i', out, '-c:v', 'libx264', '-preset', 'slow', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'copy', '-movflags', '+faststart', share]);
  }
  console.log(`${cues.length} sound cues → ${out}${share !== out ? ` (+ ${share} for sending)` : ''}`);
  return { out, share };
}
