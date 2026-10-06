import { prefersReducedMotion } from '../../ui/motion/spring';

/** What the app asks of the transition while a Blinkie carries you somewhere. */
export interface VeilControl {
  /** Pixelates the world into ever bigger blocks, ending on a flat colour. */
  cover(): Promise<void>;
  /** The same backwards: the next room comes out of big blocks into full detail. */
  reveal(): Promise<void>;
}

/** Biggest mosaic block, CSS pixels. */
const MAX_BLOCK = 44;
const COVER_MS = 650;
const REVEAL_MS = 750;
/** The last part of the way the blocks also melt into the background, so the room can be swapped unseen. */
const WASH_FROM = 0.72;

/** Block size grows as level^CURVE: visibly blocky from the very first frames, calmer at the peak. */
const CURVE = 1.5;
const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The Blinkie transition as numbers: the size of the mosaic blocks and how far the picture has
 * melted into the background. Whatever room is on screen reads them every frame (GameSession →
 * Engine), so the effect carries on across the swap from one room to the next.
 */
class PortalTransition implements VeilControl {
  /** Mosaic block size, CSS pixels; 1 = the ordinary sharp picture. */
  block = 1;
  /** 0 = the picture as it is, 1 = only the background colour. */
  wash = 0;
  private level = 0;
  private raf = 0;
  private run: { from: number; to: number; start: number; ms: number; done: () => void } | null = null;

  cover(): Promise<void> {
    return this.animate(1, COVER_MS);
  }

  reveal(): Promise<void> {
    return this.animate(0, REVEAL_MS);
  }

  /** Off at once: the room it covered is gone (out to the menu), there is nothing to reveal. */
  drop(): void {
    cancelAnimationFrame(this.raf);
    const r = this.run;
    this.run = null;
    this.set(0);
    delete document.documentElement.dataset.portal;
    r?.done();
  }

  private animate(to: number, ms: number): Promise<void> {
    cancelAnimationFrame(this.raf);
    this.run?.done(); // an interrupted run still settles its promise
    return new Promise((resolve) => {
      this.run = { from: this.level, to, start: performance.now(), ms: ms * Math.abs(to - this.level), done: resolve };
      document.documentElement.dataset.portal = 'on';
      const step = (now: number) => {
        const r = this.run;
        if (!r) return;
        const k = r.ms > 0 ? Math.min(1, (now - r.start) / r.ms) : 1;
        // Linear in time — the curve lives in the block size, and eased starts only hide the first blocks.
        this.set(r.from + (r.to - r.from) * k);
        if (k < 1) {
          this.raf = requestAnimationFrame(step);
          return;
        }
        this.run = null;
        if (this.level === 0) delete document.documentElement.dataset.portal;
        r.done();
      };
      this.raf = requestAnimationFrame(step);
    });
  }

  private set(level: number): void {
    this.level = level;
    this.block = prefersReducedMotion() ? 1 : Math.max(1, Math.round(1 + (MAX_BLOCK - 1) * level ** CURVE));
    this.wash = prefersReducedMotion() ? level : smoothstep(WASH_FROM, 1, level);
  }
}

export const portalTransition = new PortalTransition();
