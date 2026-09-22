import type { Fx } from '../../core/ops';
import type { AssetStore } from '../../storage/AssetStore';
import type { GameStores } from '../GameStores';

const CHIME_NOTES = [659.25, 987.77];
const CHIME_SECONDS = 0.9;

/**
 * Plays presentation effects of interactions: speech bubbles over objects, images, sounds.
 * Text is always rendered as a React text node — never as HTML.
 */
export class FxPlayer {
  private audio: AudioContext | null = null;
  private seq = 0;

  constructor(
    private readonly stores: GameStores,
    private readonly assets: AssetStore,
    private readonly selfId: () => string,
    private readonly teleport: (x: number, z: number) => void,
    private readonly playOnce: (objectId: string) => void,
  ) {}

  play(fx: Fx): void {
    const now = performance.now();
    switch (fx.kind) {
      case 'text': {
        const bubble = { id: ++this.seq, anchor: `object:${fx.objectId}`, text: fx.text, until: now + fx.seconds * 1000 };
        // One bubble per object at a time: a new line replaces the old one.
        this.stores.bubbles.update((list) => [...list.filter((b) => b.anchor !== bubble.anchor), bubble]);
        break;
      }
      case 'image':
        if (fx.playerId !== this.selfId() || !fx.assetId) break;
        void this.assets.url(fx.assetId).then((url) => {
          if (url) this.stores.image.set({ url, until: performance.now() + fx.seconds * 1000 });
        });
        break;
      case 'sound':
        void this.sound(fx.assetId, fx.volume);
        break;
      case 'teleport':
        if (fx.playerId === this.selfId()) this.teleport(fx.x, fx.z);
        break;
      case 'animOnce':
        this.playOnce(fx.objectId);
        break;
    }
  }

  /** Drops expired bubbles/images. Called a few times per second. */
  expire(now: number): void {
    const list = this.stores.bubbles.get();
    if (list.some((b) => b.until <= now)) this.stores.bubbles.set(list.filter((b) => b.until > now));
    const img = this.stores.image.get();
    if (img && img.until <= now) this.stores.image.set(null);
  }

  private async sound(assetId: string | null, volume: number): Promise<void> {
    if (assetId) {
      const url = await this.assets.url(assetId);
      if (url) {
        const el = new Audio(url);
        el.volume = volume;
        void el.play().catch(() => undefined);
        return;
      }
    }
    this.chime(volume);
  }

  /** A soft two-note chime — the default sound when no file is chosen. */
  private chime(volume: number): void {
    try {
      this.audio ??= new AudioContext();
      const ctx = this.audio;
      const t0 = ctx.currentTime;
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
      });
    } catch {
      /* audio unavailable */
    }
  }

  dispose(): void {
    void this.audio?.close();
  }
}
