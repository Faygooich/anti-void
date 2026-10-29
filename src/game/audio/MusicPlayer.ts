import { currentTrack, musicPosition } from '../../core/music';
import type { RoomClient } from '../../network/RoomClient';
import type { AssetStore } from '../../storage/AssetStore';
import type { MusicTrack } from '../../types/subspace';
import { Store } from '../../utils/emitter';

/** Drift beyond this (seconds) is corrected by seeking — smaller wobble is left alone. */
const MAX_DRIFT_S = 1.5;
const SYNC_EVERY_MS = 2000;
const PREFS_KEY = 'anti-void.music';

export interface ListenerPrefs {
  /** This listener's own volume, 0..1 (multiplied by the room's volume). */
  volume: number;
  muted: boolean;
}

export interface MusicStatus {
  track: MusicTrack | null;
  playing: boolean;
  /** The browser refused to autoplay; the next click or key press starts it. */
  blocked: boolean;
}

/** The listener's own music volume and mute (Lowerspace's sound follows them too). */
export function loadPrefs(): ListenerPrefs {
  try {
    const p = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null') as Partial<ListenerPrefs> | null;
    if (p && typeof p.volume === 'number') return { volume: Math.min(1, Math.max(0, p.volume)), muted: !!p.muted };
  } catch {
    /* private mode */
  }
  return { volume: 0.8, muted: false };
}

/**
 * The subspace's background music. The room says which track started when (on the authority's
 * clock); this player computes the same position everyone else does, keeps the <audio> element
 * within a second and a half of it, and reports when a track ends so the room moves on together.
 */
export class MusicPlayer {
  readonly prefs = new Store<ListenerPrefs>(loadPrefs());
  readonly status = new Store<MusicStatus>({ track: null, playing: false, blocked: false });
  private readonly audio = new Audio();
  private srcFor = '';
  private reportedEnd = '';
  private generation = 0;
  private disposed = false;
  private readonly unsubs: (() => void)[] = [];
  private readonly timer: ReturnType<typeof setInterval>;
  private readonly unlock = () => {
    if (this.status.get().blocked) void this.apply();
  };

  constructor(
    private readonly client: RoomClient,
    private readonly assets: AssetStore,
  ) {
    this.audio.preload = 'auto';
    this.audio.addEventListener('ended', () => this.ended());
    this.audio.addEventListener('loadedmetadata', () => this.sync());
    const state = client.state;
    this.unsubs.push(
      state.events.on('op', ({ op }) => {
        if (op.op === 'musicSet') void this.apply();
      }),
      state.events.on('reset', () => void this.apply()),
      assets.events.on('added', (id) => {
        const t = currentTrack(state.subspace.music);
        if (t?.source.kind === 'asset' && t.source.assetId === id) void this.apply();
      }),
      this.prefs.subscribe(() => {
        this.applyVolume();
        try {
          localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs.get()));
        } catch {
          /* not critical */
        }
      }),
    );
    window.addEventListener('pointerdown', this.unlock);
    window.addEventListener('keydown', this.unlock);
    this.timer = setInterval(() => this.sync(), SYNC_EVERY_MS);
    void this.apply();
  }

  private get music() {
    return this.client.state.subspace.music;
  }

  /** Expected position of the current track, seconds (wrapped when the track repeats). */
  private expected(): number {
    const pos = musicPosition(this.music, this.client.authorityNow()) / 1000;
    const d = this.audio.duration;
    return this.music.mode === 'one' && Number.isFinite(d) && d > 0 ? pos % d : pos;
  }

  /** Out in the void the room's music fades with the distance: 1 as it is, 0 silent. */
  private duck = 1;

  setDuck(k: number): void {
    const next = Math.min(1, Math.max(0, k));
    if (Math.abs(next - this.duck) < 0.004 && (next === this.duck || (next > 0 && next < 1))) return;
    this.duck = next;
    this.applyVolume();
  }

  private applyVolume(): void {
    const p = this.prefs.get();
    this.audio.volume = p.muted ? 0 : Math.min(1, this.music.volume * p.volume * this.duck);
  }

  private async source(track: MusicTrack): Promise<string | null> {
    if (track.source.kind === 'url') return track.source.url;
    return this.assets.url(track.source.assetId); // null until it has downloaded
  }

  private async apply(): Promise<void> {
    if (this.disposed) return;
    const gen = ++this.generation;
    const m = this.music;
    const track = currentTrack(m);
    this.applyVolume();
    this.audio.loop = m.mode === 'one';
    if (!track || !m.playing) {
      this.audio.pause();
      this.status.set({ track, playing: false, blocked: false });
      return;
    }
    const src = await this.source(track);
    if (gen !== this.generation || this.disposed) return;
    if (!src) {
      this.audio.pause();
      this.status.set({ track, playing: false, blocked: false });
      return;
    }
    if (this.srcFor !== `${track.id}|${src}`) {
      this.srcFor = `${track.id}|${src}`;
      this.audio.src = src;
    }
    this.seek();
    try {
      await this.audio.play();
      if (gen === this.generation) this.status.set({ track, playing: true, blocked: false });
    } catch {
      // Autoplay policy: wait for the first click or key press (see `unlock`).
      if (gen === this.generation) this.status.set({ track, playing: false, blocked: true });
    }
  }

  private seek(): void {
    const target = this.expected();
    const d = this.audio.duration;
    if (Number.isFinite(d) && d > 0 && target >= d && this.music.mode !== 'one') {
      // Joined after this track should have ended: move the room on.
      this.ended();
      return;
    }
    if (Math.abs(this.audio.currentTime - target) > MAX_DRIFT_S || this.audio.currentTime === 0) {
      try {
        this.audio.currentTime = target;
      } catch {
        /* not seekable yet — loadedmetadata will call sync */
      }
    }
  }

  private sync(): void {
    if (!this.music.playing || this.audio.paused || !currentTrack(this.music)) return;
    this.seek();
  }

  private ended(): void {
    const m = this.music;
    const id = m.playback.trackId;
    if (!id || m.mode === 'one') return;
    const key = `${id}|${m.playback.startedAt}`;
    if (this.reportedEnd === key) return;
    this.reportedEnd = key;
    this.client.controlMusic({ kind: 'ended', trackId: id });
  }

  dispose(): void {
    // A pending apply() (waiting for a download or play()) must not start the track afterwards.
    this.disposed = true;
    this.generation++;
    for (const u of this.unsubs) u();
    clearInterval(this.timer);
    window.removeEventListener('pointerdown', this.unlock);
    window.removeEventListener('keydown', this.unlock);
    this.audio.pause();
    this.audio.removeAttribute('src');
    this.audio.load();
  }
}
