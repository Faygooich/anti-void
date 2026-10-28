import { LOWERSPACE } from '../../config/lowerspace';
import { lowerTimeline, type LowerTimeline } from '../../model/lowerspace';
import { loadPrefs } from '../audio/MusicPlayer';

/** The drone under the walk: its peaks pressed down and far quieter (the file is loud, about -16 dB RMS). */
const DRONE_GAIN = 0.06;
/** The drone plays at this speed of the file. */
const DRONE_RATE = 0.5;
/** The music box at its full, once faded in: raised 12 dB (the file is very quiet, about -49 dB RMS, peaks -31 dB). */
const BOX_GAIN = 4;
/** An <audio> drifting further than this from where the clock says is put back, s. */
const DRIFT_S = 1.5;

const url = (name: string) => `${import.meta.env.BASE_URL}lowerspace/${name}`;

let volume = { value: 0.8, at: -Infinity };

/** The listener's own music volume (the same setting as the rooms' music), 0..1; looked up once a second. */
function listenerVolume(): number {
  const t = performance.now();
  if (t - volume.at > 1000) {
    const p = loadPrefs();
    volume = { value: p.muted ? 0 : p.volume, at: t };
  }
  return volume.value;
}

/**
 * The sound of a stay in Lowerspace, on the server's clock (D6-D8, step 6): a low drone looped under
 * the 4:13 walk; then `Stasis Box` comes in over 33 s while the drone goes out, plays to its end;
 * then exactly 5 s of nothing at all. The browser may hold sound back until a key or a click: it
 * starts then, at the place the clock has reached.
 */
export class LowerSound {
  private readonly tl: LowerTimeline;
  private ctx: AudioContext | null = null;
  private readonly drone = new Audio();
  private readonly box = new Audio();
  private droneGain: GainNode | null = null;
  private boxGain: GainNode | null = null;
  /** Where the drone goes in (its compressor); a made-up drone joins here when the file is missing. */
  private press: DynamicsCompressorNode | null = null;
  private droneMissing = false;
  private synth: AudioScheduledSourceNode[] = [];
  private readonly unlock = () => void this.start();

  constructor(since: number, walkMs: number) {
    this.tl = lowerTimeline(since, walkMs);
    this.drone.src = url('drone.mp3');
    this.drone.loop = true;
    // Twice as slow, and so an octave lower (a slowed record, not a stretched one).
    this.drone.preservesPitch = false;
    this.drone.defaultPlaybackRate = DRONE_RATE;
    this.drone.playbackRate = DRONE_RATE;
    this.drone.preload = 'auto';
    this.drone.addEventListener('error', () => {
      this.droneMissing = true;
      this.synthDrone();
    });
    this.box.src = url('stasis-box.flac');
    this.box.preload = 'auto';
    window.addEventListener('keydown', this.unlock);
    window.addEventListener('pointerdown', this.unlock);
  }

  private async start(): Promise<void> {
    if (!this.ctx) {
      if (typeof AudioContext === 'undefined') return;
      const ctx = new AudioContext();
      this.ctx = ctx;
      // The drone through a compressor (its loud swells pressed down), then quiet.
      const press = ctx.createDynamicsCompressor();
      press.threshold.value = -32;
      press.knee.value = 12;
      press.ratio.value = 8;
      press.attack.value = 0.02;
      press.release.value = 0.4;
      this.droneGain = ctx.createGain();
      this.droneGain.gain.value = 0;
      ctx.createMediaElementSource(this.drone).connect(press).connect(this.droneGain).connect(ctx.destination);
      this.press = press;
      if (this.droneMissing) this.synthDrone();
      this.boxGain = ctx.createGain();
      this.boxGain.gain.value = 0;
      ctx.createMediaElementSource(this.box).connect(this.boxGain).connect(ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => undefined);
    if (this.ctx.state === 'running') {
      window.removeEventListener('keydown', this.unlock);
      window.removeEventListener('pointerdown', this.unlock);
    }
  }

  /**
   * No drone file: a made-up one in its place, low and slow. Two deep tones a fifth apart, each wavering
   * a little on its own, over a dark rumble of filtered noise that swells and sinks.
   */
  private synthDrone(): void {
    const ctx = this.ctx;
    if (!ctx || !this.press || this.synth.length) return;
    // Sawtooth darkened to below ~380 Hz: deep, but with enough overtones for small laptop speakers.
    const into = ctx.createGain();
    into.gain.value = 0.2;
    const dark = ctx.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 380;
    dark.Q.value = 0.5;
    into.connect(dark).connect(this.press);
    for (const [freq, level, wobble] of [[55, 0.5, 0.07], [82.4, 0.28, 0.05], [41.2, 0.35, 0.03]] as const) {
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const lfo = ctx.createOscillator();
      lfo.frequency.value = wobble;
      const depth = ctx.createGain();
      depth.gain.value = freq * 0.006;
      lfo.connect(depth).connect(osc.frequency);
      const g = ctx.createGain();
      g.gain.value = level;
      osc.connect(g).connect(into);
      osc.start();
      lfo.start();
      this.synth.push(osc, lfo);
    }
    // The rumble: noise, darkened to below 140 Hz, breathing in and out over ~20 s.
    const seconds = 4;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    noise.loop = true;
    const low = ctx.createBiquadFilter();
    low.type = 'lowpass';
    low.frequency.value = 140;
    const swell = ctx.createGain();
    swell.gain.value = 0.6;
    const breath = ctx.createOscillator();
    breath.frequency.value = 0.05;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 0.4;
    breath.connect(breathDepth).connect(swell.gain);
    noise.connect(low).connect(swell).connect(into);
    noise.start();
    breath.start();
    this.synth.push(noise, breath);
  }

  /** Each frame, with the server's clock now (ms). */
  update(now: number): void {
    if (!this.ctx) void this.start();
    if (!this.ctx || this.ctx.state !== 'running' || !this.droneGain || !this.boxGain) return;
    const vol = listenerVolume();
    const { box, silence } = this.tl;
    // The box comes in over 33 s; the drone goes out over the same while.
    const into = Math.min(1, Math.max(0, (now - box) / LOWERSPACE.boxFadeMs));
    const quiet = now >= silence;
    this.droneGain.gain.value = quiet ? 0 : DRONE_GAIN * vol * (1 - into);
    this.boxGain.gain.value = quiet ? 0 : BOX_GAIN * vol * into;

    if (quiet || into >= 1) {
      if (!this.drone.paused) this.drone.pause();
    } else if (this.drone.paused && !this.droneMissing) void this.drone.play().catch(() => undefined);

    if (now >= box && !quiet) {
      const at = (now - box) / 1000;
      if (this.box.paused) {
        this.box.currentTime = at;
        void this.box.play().catch(() => undefined);
      } else if (Math.abs(this.box.currentTime - at) > DRIFT_S) this.box.currentTime = at;
    } else if (!this.box.paused) this.box.pause();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.unlock);
    window.removeEventListener('pointerdown', this.unlock);
    this.drone.pause();
    this.box.pause();
    for (const s of this.synth) s.stop();
    this.drone.removeAttribute('src');
    this.box.removeAttribute('src');
    void this.ctx?.close().catch(() => undefined);
  }
}
