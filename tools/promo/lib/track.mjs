// Track analysis in plain JS: tempo and beat grid, onsets with their strength, the strongest hits,
// loudness every half second and where the music stops. The film is cut to this: a beat grid is
// a guess, the hits are what the ear hears (the DELTARUNE drop sat 0.7 s off the grid).
import { ffmpeg } from './ffmpeg.mjs';

const SR = 22050;
const N = 1024;
const HOP = 256;

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len;
    const wr = Math.cos(a);
    const wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ur = re[i + k];
        const ui = im[i + k];
        const vr = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const vi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ur + vr;
        im[i + k] = ui + vi;
        re[i + k + len / 2] = ur - vr;
        im[i + k + len / 2] = ui - vi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

export function analyze(file, { start = 0, minBpm = 80, maxBpm = 180 } = {}) {
  const pcm = ffmpeg(['-i', file, '-ac', '1', '-ar', String(SR), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const x = new Float32Array(pcm.length / 2);
  for (let i = 0; i < x.length; i++) x[i] = pcm.readInt16LE(i * 2) / 32768;
  const duration = x.length / SR;
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1)));
  const frames = Math.floor((x.length - N) / HOP);
  let prev = new Float32Array(N / 2);
  const flux = new Float32Array(frames);
  const rms = new Float32Array(frames);
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < N; i++) {
      const s = x[f * HOP + i];
      e += s * s;
      re[i] = s * win[i];
      im[i] = 0;
    }
    rms[f] = Math.sqrt(e / N);
    fft(re, im);
    let sum = 0;
    const mag = new Float32Array(N / 2);
    for (let k = 0; k < N / 2; k++) {
      mag[k] = Math.log1p(Math.hypot(re[k], im[k]));
      if (f > 0) sum += Math.max(0, mag[k] - prev[k]);
    }
    flux[f] = sum;
    prev = mag;
  }
  // Normalised onset strength.
  let mean = 0;
  for (const v of flux) mean += v;
  mean /= frames;
  let sd = 0;
  for (const v of flux) sd += (v - mean) ** 2;
  sd = Math.sqrt(sd / frames) || 1;
  const z = Array.from(flux, (v) => (v - mean) / sd);
  const time = (f) => ((f + 1) * HOP) / SR;
  const at = (t) => z[Math.min(frames - 1, Math.max(0, Math.round((t * SR) / HOP) - 1))];

  const peak = Math.max(...rms);
  let lastLoud = frames - 1;
  while (lastLoud > 0 && rms[lastLoud] < peak * 0.04) lastLoud--;
  const musicEnd = time(lastLoud);

  // The beat grid that the onsets agree with most, over the part with music.
  let best = { score: -Infinity, period: 0.5, phase: 0 };
  for (let period = 60 / maxBpm; period <= 60 / minBpm; period += 0.0005) {
    for (let phase = 0; phase < period; phase += 0.005) {
      let s = 0;
      let n = 0;
      for (let t = phase; t < musicEnd; t += period) {
        s += at(t);
        n++;
      }
      if (n && s / n > best.score) best = { score: s / n, period, phase };
    }
  }

  const onsets = [];
  for (let f = 1; f < frames - 1; f++) {
    if (z[f] > 1.2 && z[f] >= z[f - 1] && z[f] >= z[f + 1] && time(f) <= musicEnd + 0.1) {
      const last = onsets.at(-1);
      if (last && time(f) - last.t < 0.06) {
        if (z[f] > last.s) Object.assign(last, { t: time(f), s: z[f] });
      } else onsets.push({ t: +time(f).toFixed(3), s: +z[f].toFixed(2) });
    }
  }
  const sorted = [...onsets].map((o) => o.s).sort((a, b) => b - a);
  const strong = Math.max(3, sorted[Math.floor(sorted.length * 0.12)] ?? 3);
  const hits = onsets.filter((o) => o.s >= strong).map((o) => o.t);

  const loudness = [];
  for (let t = 0; t < duration; t += 0.5) {
    const a = Math.floor((t * SR) / HOP);
    const b = Math.min(frames, Math.floor(((t + 0.5) * SR) / HOP));
    let s = 0;
    for (let f = a; f < b; f++) s += rms[f];
    loudness.push(+(s / Math.max(1, b - a) / peak).toFixed(3));
  }
  return {
    file,
    start,
    duration: +duration.toFixed(3),
    bpm: +(60 / best.period).toFixed(2),
    beat: +best.period.toFixed(4),
    phase: +best.phase.toFixed(3),
    musicEnd: +musicEnd.toFixed(2),
    onsets,
    hits,
    loudness,
  };
}

/** A readable summary: the grid, hits, a loudness bar per half second (where it builds, drops, breathes). */
export function describe(info) {
  const lines = [`${info.duration} s, music until ${info.musicEnd} s, ${info.bpm} BPM (beat ${info.beat} s, first at ${info.phase} s, bar of 4 = ${(info.beat * 4).toFixed(3)} s)`];
  lines.push(`strong hits: ${info.hits.join(' ')}`);
  info.loudness.forEach((l, i) => {
    const t = i * 0.5;
    const beatN = (t - info.phase) / info.beat;
    const hs = info.hits.filter((h) => h >= t && h < t + 0.5);
    lines.push(`${t.toFixed(1).padStart(5)}  b${beatN.toFixed(1).padStart(6)}  ${'#'.repeat(Math.round(l * 40)).padEnd(40)} ${hs.length ? `HIT ${hs.join(' ')}` : ''}`);
  });
  return lines.join('\n');
}
