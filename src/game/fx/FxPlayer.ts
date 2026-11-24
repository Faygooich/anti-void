import type { Fx } from '../../core/ops';
import type { AssetStore } from '../../storage/AssetStore';
import type { GameStores } from '../GameStores';

const CHIME_NOTES = [659.25, 987.77];
/** A finished countdown or bar stays this long, so "0" is seen. */
export const HUD_LINGER_MS = 1200;
const CHIME_SECONDS = 0.9;
/** Sounds of one object playing at once: a new one past this cuts the oldest short. */
const VOICES_PER_SOURCE = 2;
/** Sounds playing at once in the whole room. */
const MAX_VOICES = 8;

interface Voice {
  source: string;
  /** performance.now() when it is over by itself. */
  until: number;
  stop(): void;
}

/**
 * Plays presentation effects of interactions: speech bubbles over objects, images, sounds.
 * Text is always rendered as a React text node — never as HTML.
 */
export class FxPlayer {
  private audio: AudioContext | null = null;
  private seq = 0;
  /** Oldest first. */
  private voices: Voice[] = [];
  private disposed = false;

  constructor(
    private readonly stores: GameStores,
    private readonly assets: AssetStore,
    private readonly selfId: () => string,
    private readonly teleport: (x: number, z: number, y?: number) => void,
    private readonly playOnce: (objectId: string) => void,
  ) {}

  play(fx: Fx): void {
    const now = performance.now();
    switch (fx.kind) {
      case 'text': {
        const bubble = { id: ++this.seq, anchor: `${fx.at ? 'point' : 'object'}:${fx.objectId}`, text: fx.text, until: now + fx.seconds * 1000, point: fx.at };
        // One line per object at a time (over it or at its point): a new one replaces the old one.
        const mine = new Set([`object:${fx.objectId}`, `point:${fx.objectId}`]);
        this.stores.bubbles.update((list) => [...list.filter((b) => !mine.has(b.anchor)), bubble]);
        break;
      }
      case 'image':
        if (fx.playerId !== this.selfId() || !fx.assetId) break;
        void this.assets.url(fx.assetId).then((url) => {
          if (url) this.stores.image.set({ url, until: performance.now() + fx.seconds * 1000, ...(fx.size !== undefined ? { size: fx.size } : {}), ...(fx.offsetX ? { offsetX: fx.offsetX } : {}), ...(fx.offsetY ? { offsetY: fx.offsetY } : {}), ...(fx.caption ? { caption: fx.caption, ...(fx.captionFont ? { captionFont: fx.captionFont } : {}), ...(fx.captionColor ? { captionColor: fx.captionColor } : {}) } : {}) });
        });
        break;
      case 'sound':
        void this.sound(fx.objectId, fx.assetId, fx.volume);
        break;
      case 'teleport':
        if (fx.playerId === this.selfId()) this.teleport(fx.x, fx.z, fx.y);
        break;
      case 'animOnce':
        this.playOnce(fx.objectId);
        break;
      case 'hud': {
        if (fx.playerId !== null && fx.playerId !== this.selfId()) break;
        // A countdown is over at zero, a bar when it is full; a text with no time stays until taken away.
        const until = fx.seconds > 0 ? now + fx.seconds * 1000 + (fx.mode === 'text' ? 0 : HUD_LINGER_MS) : Infinity;
        const hud = { key: fx.key, label: fx.label, mode: fx.mode, since: now, until, ...(fx.objectId ? { objectId: fx.objectId } : {}) };
        this.stores.huds.update((list) => [...list.filter((h) => h.key !== fx.key), hud]);
        break;
      }
      case 'hudHide':
        if (fx.playerId !== null && fx.playerId !== this.selfId()) break;
        this.stores.huds.update((list) => (fx.key === '*' ? [] : list.filter((h) => h.key !== fx.key)));
        break;
    }
  }

  /** Drops expired bubbles/images. Called a few times per second. */
  expire(now: number): void {
    const list = this.stores.bubbles.get();
    if (list.some((b) => b.until <= now)) this.stores.bubbles.set(list.filter((b) => b.until > now));
    const img = this.stores.image.get();
    if (img && img.until <= now) this.stores.image.set(null);
    const huds = this.stores.huds.get();
    if (huds.some((h) => h.until <= now)) this.stores.huds.set(huds.filter((h) => h.until > now));
  }

  private async sound(objectId: string, assetId: string | null, volume: number): Promise<void> {
    const source = `${objectId}|${assetId ?? ''}`;
    if (assetId) {
      const url = await this.assets.url(assetId);
      if (this.disposed) return;
      if (url) {
        const el = new Audio(url);
        el.volume = volume;
        const voice: Voice = {
          source,
          until: Infinity,
          stop: () => {
            el.pause();
            el.removeAttribute('src');
            el.load();
          },
        };
        el.addEventListener('ended', () => this.drop(voice), { once: true });
        el.addEventListener('error', () => this.drop(voice), { once: true });
        this.addVoice(voice);
        void el.play().catch(() => this.drop(voice));
        return;
      }
    }
    this.chime(source, volume);
  }

  /**
   * Makes room for a new sound: hammering a key must not pile up copies of the same sound (each
   * one a decoder and an output stream) until the page stutters.
   */
  private addVoice(voice: Voice): void {
    const now = performance.now();
    this.voices = this.voices.filter((v) => v.until > now);
    const same = this.voices.filter((v) => v.source === voice.source);
    if (same.length >= VOICES_PER_SOURCE) this.drop(same[0]!);
    if (this.voices.length >= MAX_VOICES) this.drop(this.voices[0]!);
    this.voices.push(voice);
  }

  private drop(voice: Voice): void {
    const i = this.voices.indexOf(voice);
    if (i < 0) return;
    this.voices.splice(i, 1);
    voice.stop();
  }

  /** A soft two-note chime — the default sound when no file is chosen. */
  private chime(source: string, volume: number): void {
    try {
      this.audio ??= new AudioContext();
      const ctx = this.audio;
      const t0 = ctx.currentTime;
      const oscs: OscillatorNode[] = [];
      this.addVoice({
        source,
        until: performance.now() + (0.12 * (CHIME_NOTES.length - 1) + CHIME_SECONDS) * 1000,
        stop: () => {
          for (const o of oscs) {
            try {
              o.stop();
            } catch {
              /* already stopped */
            }
          }
        },
      });
      CHIME_NOTES.forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        const start = t0 + i * 0.12;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.18 * volume, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, start + CHIME_SECONDS);
        osc.connect(gain).connect(ctx.destination);
        osc.start(start);
        osc.stop(start + CHIME_SECONDS);
        oscs.push(osc);
      });
    } catch {
      /* audio unavailable */
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const v of this.voices) v.stop();
    this.voices = [];
    void this.audio?.close();
  }
}
