/* global performance, window, document */
// Runs before the game's own scripts (injected by vite.live.config.ts). Time stands still until
// window.__live.step(ms) moves it: the game's frame loop, its springs and timers, and every CSS
// animation then see exactly one frame pass, however long the screenshot of it takes.
(() => {
  let now = 1000;
  const epoch = Date.parse('2026-10-14T12:00:00Z');
  const RealDate = Date;
  const realNow = performance.now.bind(performance);
  const realTimeout = window.setTimeout.bind(window);
  let frozen = false;
  performance.now = () => (frozen ? now : realNow());
  class VDate extends RealDate {
    constructor(...a) {
      if (a.length) super(...a);
      else super(epoch + (frozen ? now : realNow()));
    }
    static now() {
      return epoch + (frozen ? now : realNow());
    }
  }
  window.Date = VDate;
  let queue = [];
  let id = 0;
  const realRaf = window.requestAnimationFrame.bind(window);
  const realCancel = window.cancelAnimationFrame.bind(window);
  window.requestAnimationFrame = (cb) => {
    if (!frozen) return realRaf(cb);
    id += 1;
    queue.push({ id, cb });
    return id;
  };
  window.cancelAnimationFrame = (h) => {
    queue = queue.filter((q) => q.id !== h);
    realCancel(h);
  };
  let s = 1234567;
  Math.random = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;

  /** When each CSS animation was first seen, in virtual ms: its own clock starts there. */
  const born = new WeakMap();
  const driveCss = () => {
    for (const a of document.getAnimations()) {
      if (!born.has(a)) born.set(a, now);
      a.pause();
      const t = now - born.get(a);
      a.currentTime = t;
    }
  };
  const tick = () => new Promise((r) => realTimeout(r, 0));

  window.__live = {
    /** From here on time only moves by step(). */
    freeze() {
      now = realNow();
      frozen = true;
    },
    now: () => now,
    async step(ms) {
      now += ms;
      // Timers due by now get their turn (React, debounces) before the frame is drawn.
      await tick();
      const run = queue;
      queue = [];
      for (const q of run) q.cb(now);
      driveCss();
      await tick();
      await tick();
      driveCss();
    },
  };
})();
