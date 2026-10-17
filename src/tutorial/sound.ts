/*
 * The tutorial's sounds, all made on the fly with Web Audio (no files to fetch):
 *   voice - Церетэл's «особый» voice from the author's own falling.html (D:\Python Projects\Snakes):
 *           a double voice, a high and a low layer at once with their own vibrato so they never
 *           meet, one short note per letter, its pitch from the letter;
 *   pop   - he comes out of a point or goes into one;
 *   click - the spotlight switching on.
 * The player can turn them off (the speaker under the exit circle); kept in this browser.
 */

const MUTE_KEY = 'anti-void.tutorial.muted';

let ac: AudioContext | null = null;

export function tutorialMuted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setTutorialMuted(muted: boolean): void {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    /* private mode: for this visit only */
  }
}

/** Opens the audio (call it from a click: browsers only let sound start after one). */
export function wakeSound(): void {
  if (typeof AudioContext === 'undefined') return;
  ac ??= new AudioContext();
  if (ac.state === 'suspended') void ac.resume();
}

function ctx(): AudioContext | null {
  return ac && !tutorialMuted() ? ac : null;
}

/** One letter of his voice (spaces are silent). Ported from falling.html's voiceBlip as is. */
export function voiceBlip(ch: string): void {
  const a = ctx();
  if (!a || !ch.trim()) return;
  const t = a.currentTime;
  const code = ch.charCodeAt(0);
  const fHi = 300 + (code % 7) * 28 + (Math.random() * 20 - 10);
  const fLo = fHi * 0.375;

  const lp = a.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1500;
  lp.Q.value = 0.7;

  const env = a.createGain();
  env.gain.setValueAtTime(0.0001, t);
  env.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
  env.gain.exponentialRampToValueAtTime(0.001, t + 0.22);

  lp.connect(env);
  env.connect(a.destination);

  const parts: OscillatorNode[] = [];
  const layer = (freq: number, type: OscillatorType, detune: number, level: number, vibHz: number, vibDepth: number) => {
    const o = a.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    o.detune.value = detune;
    const g = a.createGain();
    g.gain.value = level;
    const lfo = a.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = vibHz;
    const lfoG = a.createGain();
    lfoG.gain.value = vibDepth;
    lfo.connect(lfoG);
    lfoG.connect(o.frequency);
    o.connect(g);
    g.connect(lp);
    parts.push(o, lfo);
  };

  layer(fHi, 'sine', 0, 0.55, 5.5, 6); // the high layer
  layer(fHi, 'triangle', 9, 0.3, 5.5, 6);
  layer(fLo, 'sine', -14, 0.5, 4.1, 3); // the low layer
  layer(fLo, 'triangle', -6, 0.22, 4.1, 3);

  for (const p of parts) {
    p.start(t);
    p.stop(t + 0.3);
  }
}

/** A soft pop: a short breath of noise and a note dropping fast. `up` for coming out (rises instead). */
export function pop(up = true): void {
  const a = ctx();
  if (!a) return;
  const t = a.currentTime;
  const out = a.createGain();
  out.gain.value = 0.5;
  out.connect(a.destination);

  const o = a.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(up ? 180 : 520, t);
  o.frequency.exponentialRampToValueAtTime(up ? 620 : 140, t + 0.09);
  const og = a.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.35, t + 0.008);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
  o.connect(og);
  og.connect(out);
  o.start(t);
  o.stop(t + 0.16);

  const noise = a.createBufferSource();
  noise.buffer = noiseBuffer(a, 0.08);
  const bp = a.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 1800;
  bp.Q.value = 0.9;
  const ng = a.createGain();
  ng.gain.setValueAtTime(0.25, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
  noise.connect(bp);
  bp.connect(ng);
  ng.connect(out);
  noise.start(t);
}

/** The spotlight: a heavy switch - a click and a low thump under it. */
export function spotClick(): void {
  const a = ctx();
  if (!a) return;
  const t = a.currentTime;
  const noise = a.createBufferSource();
  noise.buffer = noiseBuffer(a, 0.05);
  const hp = a.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 2400;
  const ng = a.createGain();
  ng.gain.setValueAtTime(0.4, t);
  ng.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
  noise.connect(hp);
  hp.connect(ng);
  ng.connect(a.destination);
  noise.start(t);

  const o = a.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(95, t);
  o.frequency.exponentialRampToValueAtTime(48, t + 0.25);
  const og = a.createGain();
  og.gain.setValueAtTime(0.0001, t);
  og.gain.exponentialRampToValueAtTime(0.45, t + 0.01);
  og.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  o.connect(og);
  og.connect(a.destination);
  o.start(t);
  o.stop(t + 0.32);
}

let noiseCache: { rate: number; buf: AudioBuffer } | null = null;
function noiseBuffer(a: AudioContext, seconds: number): AudioBuffer {
  if (!noiseCache || noiseCache.rate !== a.sampleRate || noiseCache.buf.duration < seconds) {
    const buf = a.createBuffer(1, Math.ceil(a.sampleRate * 0.2), a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache = { rate: a.sampleRate, buf };
  }
  return noiseCache.buf;
}
