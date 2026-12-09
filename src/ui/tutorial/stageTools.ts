/*
 * What the tutorial's scenes point with and fence with: a pink pencil loop drawn round the thing to
 * press (the colour of Церетэл's hair), and a fence that lets the player press only that while he
 * waits (the exit and sound circles and his bubble always work).
 */
import { prefersReducedMotion } from '../motion/spring';

/** Takes of the loop drawn by hand, and how many a second it steps between them (a sketch's boil). */
const TAKES = 3;
const BOIL_FPS = 7;

/**
 * Take `take` of the loop round a `w × h` box: a hand-drawn oval a little bigger than the box that goes
 * all the way round and on past where it started. The takes differ a little, as three drawings of the
 * same loop do; shown one after another they boil like a sketch animation, never morphing.
 */
function loopPath(w: number, h: number, take: number): string {
  const cx = w / 2;
  const cy = h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const start = -2.6 + take * 0.21;
  const t = take * 2.1;
  const sweep = Math.PI * 2 + 0.55;
  const n = 64;
  let d = '';
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    const a = start + sweep * u;
    // Slightly wider on the way out than on the way back, so the overshoot does not sit on the start.
    const grow = 1 + 0.035 * u;
    const wob = 1 + 0.022 * Math.sin(a * 3 + t * 1.7) + 0.014 * Math.sin(a * 5 - t * 2.3);
    const x = cx + rx * grow * wob * Math.cos(a);
    const y = cy + ry * grow * wob * Math.sin(a);
    d += `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}
const SVG = 'http://www.w3.org/2000/svg';

/**
 * Circles an element with the pink pencil loop and keeps it there as the page moves: drawn in once
 * all the way round, then boiling between its takes. Returns the eraser.
 */
export function pencilLoop(target: () => Element | null): () => void {
  const still = prefersReducedMotion();
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'tut-loop');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('pathLength', '1');
  svg.appendChild(path);
  document.body.appendChild(svg);
  const born = performance.now();
  let drawn = '';
  let raf = 0;
  const follow = (now: number) => {
    const el = target();
    const r = el?.getBoundingClientRect();
    if (!r || !r.width) svg.style.visibility = 'hidden';
    else {
      svg.style.visibility = '';
      // Round the box with room to spare: the oval passes outside its corners.
      const w = r.width * 1.22 + 16;
      const h = r.height * 1.5 + 12;
      svg.style.transform = `translate(${r.left + r.width / 2 - w / 2}px, ${r.top + r.height / 2 - h / 2}px)`;
      svg.setAttribute('width', String(w));
      svg.setAttribute('height', String(h));
      svg.setAttribute('viewBox', `-4 -4 ${w + 8} ${h + 8}`);
      // Reduced motion: one take, still.
      const take = still ? 0 : Math.floor(((now - born) / 1000) * BOIL_FPS) % TAKES;
      const key = `${Math.round(w)}x${Math.round(h)}:${take}`;
      if (key !== drawn) {
        drawn = key;
        path.setAttribute('d', loopPath(w, h, take));
      }
    }
    raf = requestAnimationFrame(follow);
  };
  follow(born);
  return () => {
    cancelAnimationFrame(raf);
    svg.remove();
  };
}

/** Always reachable while a fence is up: the way out, the sound, his bubble, the dark (a click on it hurries him). */
const ALWAYS = '.tut-corners, .guide-bubble, .tut-scene';

/**
 * While it stands, presses (mouse, touch, keys on a focused control) reach only what `allowed`
 * matches (and the tutorial's own corner); everything else is swallowed. Returns the remover.
 */
export function fence(allowed: string, except?: string): () => void {
  const ok = (t: EventTarget | null) => {
    if (!(t instanceof Element)) return false;
    if (t.closest(ALWAYS)) return true;
    // The hidden file input pickFile() puts on <body> and clicks after an allowed press (an avatar, a font): the press
    // that led here has passed already, and the user cannot reach a hidden input themselves.
    if (t instanceof HTMLInputElement && t.type === 'file') return true;
    return !!t.closest(allowed) && !(except && t.closest(except));
  };
  const stop = (e: Event) => {
    if (ok(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
  };
  // Keys press only a focused control; with nothing focused they are the game's own (Enter for the
  // chat, Space to jump) and go through.
  const key = (e: KeyboardEvent) => {
    const focused = document.activeElement;
    if ((e.key === 'Enter' || e.key === ' ') && focused && focused !== document.body && !ok(focused)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const types = ['pointerdown', 'mousedown', 'click', 'dblclick', 'touchstart'] as const;
  for (const t of types) addEventListener(t, stop, true);
  addEventListener('keydown', key, true);
  document.documentElement.classList.add('tut-fenced');
  letThrough = allowed;
  return () => {
    for (const t of types) removeEventListener(t, stop, true);
    removeEventListener('keydown', key, true);
    document.documentElement.classList.remove('tut-fenced');
    if (letThrough === allowed) letThrough = null;
  };
}

/** What the fence up now lets through: blockAlways leaves it alone (the @nick menu, when he asks for it). */
let letThrough: string | null = null;

/**
 * Off for the whole tutorial, whatever the step: the things that would take the player out of the
 * story - «Что нового?», the keys, the language, the @nick menu, the admin page, the guestbook.
 */
export const OFF_IN_TUTORIAL = '.whats-new-btn, .whats-new, .home .row-wrap > .link-btn, .home .nick-menu, .home .gb-preview';

/** Swallows presses on `selector` until the remover runs (they look as usual: just nothing happens). */
export function blockAlways(selector: string): () => void {
  const stop = (e: Event) => {
    if (e.target instanceof Element && e.target.closest(selector) && !e.target.closest(ALWAYS) && !(letThrough && e.target.closest(letThrough))) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  const types = ['pointerdown', 'mousedown', 'click', 'dblclick', 'touchstart', 'keydown'] as const;
  for (const t of types) addEventListener(t, stop, true);
  document.documentElement.classList.add('tut-running');
  return () => {
    for (const t of types) removeEventListener(t, stop, true);
    document.documentElement.classList.remove('tut-running');
  };
}

/** Resolves once `test` is true (checked every 120 ms), or rejects through `alive`. */
export function until(test: () => boolean, alive: () => boolean): Promise<void> {
  return new Promise((done, fail) => {
    const tick = () => {
      if (!alive()) return fail(new Error('cancelled'));
      if (test()) return done();
      setTimeout(tick, 120);
    };
    tick();
  });
}

/** Resolves on the next click on (or inside) an element matching `selector`. */
export function clickOn(selector: string, alive: () => boolean): Promise<void> {
  return new Promise((done, fail) => {
    const onClick = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(selector)) {
        removeEventListener('click', onClick, true);
        clearInterval(watch);
        // After this click has done its own work.
        setTimeout(done, 0);
      }
    };
    const watch = setInterval(() => {
      if (alive()) return;
      removeEventListener('click', onClick, true);
      clearInterval(watch);
      fail(new Error('cancelled'));
    }, 200);
    addEventListener('click', onClick, true);
  });
}
