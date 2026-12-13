import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { decorOf, decorStore, nyDecorOn, seasonStore } from '../../app/season';
import { compactHud, touchUI } from '../../game/input/touch';
import { atLeast, duskAt, type Season } from '../../model/season';
import { serverNow } from '../../app/serverClock';
import { useStore } from '../hooks';
import { prefersReducedMotion } from '../motion/spring';
import { firstFlakeArt } from './flakes';
import { frostArt, type Corner } from './frost';
import { Snowfall } from './snowfall';
import { HomeGarland } from './Garland';
import { PileGifts } from './PileGifts';
import './season.css';

/**
 * The season behind the pages (home, the menus; not a room or an editor, they have their own
 * world): snow falling and frost in the corners, both under every window and button. Everything
 * here is drawn from the one season (seasonStore), never from a date of its own.
 */

/** The screens the falling snow and the frost show on. */
const PAGES = new Set(['home', 'worlds', 'matias', 'account', 'guestbook', 'auth', 'join', 'server', 'matiaChoice']);

/**
 * Flakes on the screen at once (PC; a phone has half). The author's progression (2026-11-20): a few
 * from 1.12 (with the snow on the title), more from 7.12 (snow on the main buttons), the usual from
 * 15.12 (snow on everything), the most in the event (snow in the subspaces too).
 */
function snowCount(s: Season): number {
  if (s.event) return 90;
  if (atLeast(s, 'tree')) return 30;
  if (atLeast(s, 'firstSnow')) return 15;
  if (atLeast(s, 'winter')) return 5;
  return 0;
}

/** Which corners frost over, and how thick. */
function frostOf(s: Season): { corners: Corner[]; amount: number } {
  if (s.event) return { corners: ['tl', 'tr', 'bl', 'br'], amount: 0.7 };
  if (atLeast(s, 'roomSnow')) return { corners: ['tl', 'br'], amount: 0.4 };
  if (atLeast(s, 'firstSnow')) return { corners: ['tl'], amount: 0.25 };
  return { corners: [], amount: 0 };
}

export function SeasonLayer() {
  const app = useApp();
  const season = useStore(decorStore);
  const screen = useStore(app.screen);
  const phone = useStore(touchUI);
  const upright = useStore(compactHud);
  const on = PAGES.has(screen.name);
  // The home screen and the menus opened from it keep the same dusk (no lighter paper behind a menu).
  useHomeDusk(screen.name === 'home' || screen.name === 'worlds' || screen.name === 'matias');
  // The garland (from 13.12): across the top of the home screen only (the author, 2026-11-25: none in
  // the menus); switched off until the event, lit only through it.
  const lights = screen.name === 'home' && atLeast(season, 'chain') && <HomeGarland phone={upright} fit={phone && !upright} lit={season.event} />;
  // The gifts waiting at the bottom right (24.12 until the event; then they are out running about).
  const pile = screen.name === 'home' && atLeast(season, 'gifts') && !season.photo && <PileGifts phone={phone} />;
  if (!on || season.stage === 0) return lights || null;
  // In place, before the screens (App puts it there): painted first, so every page lies over it.
  return (
    <>
      <div className="season-layer" aria-hidden>
        <FrostCorners season={season} phone={phone} />
        <FallingSnow count={Math.round(snowCount(season) * (phone ? 0.5 : 1))} />
        {screen.name === 'home' && season.stage === 3 && !season.event && <FirstFlake />}
      </div>
      {lights}
      {pile}
    </>
  );
}

function FallingSnow(props: { count: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const fall = useRef<Snowfall | null>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const s = new Snowfall(canvas, prefersReducedMotion);
    fall.current = s;
    const resize = () => s.resize();
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('resize', resize);
      s.dispose();
      fall.current = null;
    };
  }, []);
  useEffect(() => fall.current?.setCount(props.count), [props.count]);
  if (!props.count) return null;
  return <canvas ref={ref} className="season-snow" />;
}

function FrostCorners(props: { season: Season; phone: boolean }) {
  const { corners, amount } = frostOf(props.season);
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  // Drawn once per corner and size: frost doesn't move.
  const w = Math.round(Math.min(420, size.w * (props.phone ? 0.55 : 0.34)));
  const h = Math.round(Math.min(360, size.h * 0.42));
  const key = corners.join();
  const arts = useMemo(() => (key ? (key.split(',') as Corner[]) : []).map((c, i) => ({ c, url: frostArt(c, w, h, amount, 300 + i) })), [key, w, h, amount]);
  return (
    <>
      {arts.map(({ c, url }) => (
        <img key={c} className={`season-frost season-frost-${c}`} src={url} width={w} height={h} alt="" />
      ))}
    </>
  );
}

const FIRST_KEY = 'anti-void.firstFlake';

/**
 * The first snowflake of the season (1.12-3.12, when the snow begins; once per visit): it comes down zigzagging onto the
 * title's first letter, lies there a moment and melts.
 */
function FirstFlake() {
  const ref = useRef<HTMLImageElement>(null);
  const [done, setDone] = useState(() => {
    try {
      return sessionStorage.getItem(FIRST_KEY) === '1';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (done) return;
    const img = ref.current;
    if (!img) return;
    let anim: Animation | null = null;
    const start = setTimeout(() => {
      const title = document.querySelector('h1.title');
      if (!title) return;
      try {
        sessionStorage.setItem(FIRST_KEY, '1');
      } catch {
        /* then it may fall again after a reload */
      }
      const box = title.getBoundingClientRect();
      // the top of the first letter
      const tx = box.left + Math.min(28, box.width * 0.06);
      const ty = box.top + box.height * 0.12;
      const sx = tx - 140;
      const frames: Keyframe[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        const x = sx + (tx - sx) * t + Math.sin(t * 9) * 26 * (1 - t);
        const y = -30 + (ty + 30) * t;
        frames.push({ transform: `translate(${x}px, ${y}px) rotate(${t * 220}deg)`, offset: t * 0.7 });
      }
      frames.push({ transform: `translate(${tx}px, ${ty}px) rotate(220deg) scale(1)`, opacity: 1, offset: 0.82 });
      frames.push({ transform: `translate(${tx}px, ${ty + 2}px) rotate(220deg) scale(0.4, 0.2)`, opacity: 0, offset: 1 });
      const still = prefersReducedMotion();
      anim = img.animate(still ? [{ transform: `translate(${tx}px, ${ty}px)`, opacity: 1 }, { opacity: 0 }] : frames, { duration: still ? 2600 : 9500, easing: 'linear', fill: 'forwards' });
      anim.onfinish = () => setDone(true);
    }, 1800);
    return () => {
      clearTimeout(start);
      anim?.cancel();
    };
  }, [done]);
  if (done) return null;
  return <img ref={ref} className="season-first-flake" src={firstFlakeArt()} width={22} height={22} alt="" />;
}

/** The usual paper (--bg), as numbers, to darken. */
const PAPER = [0xf4, 0xf3, 0xf0] as const;

/**
 * Towards New Year the home screen's paper darkens a little each day (season duskAt): only the page's
 * own background, the plates and text keep their colours. Re-read every minute, so it turns over at
 * Moscow midnight in an open tab too.
 */
function useHomeDusk(home: boolean): void {
  // With the decorations switched off in the event the paper stays as it always is.
  const duskNow = () => (decorOf(seasonStore.get(), nyDecorOn.get()) === seasonStore.get() ? duskAt(serverNow()) : 0);
  const [dusk, setDusk] = useState(duskNow);
  useEffect(() => {
    const t = setInterval(() => setDusk(duskNow()), 60_000);
    const unsub = decorStore.subscribe(() => setDusk(duskNow()));
    const unsubOn = nyDecorOn.subscribe(() => setDusk(duskNow()));
    return () => {
      clearInterval(t);
      unsub();
      unsubOn();
    };
  }, []);
  useEffect(() => {
    const body = document.body;
    if (!home || dusk <= 0) {
      body.style.removeProperty('background');
      delete body.dataset.dusk;
      return;
    }
    const [r, g, b] = PAPER.map((c) => Math.round(c * (1 - dusk)));
    body.style.background = `rgb(${r}, ${g}, ${b})`;
    // New Year's night is so dark that the words lying on the page itself turn light (season.css).
    if (dusk >= 0.5) body.dataset.dusk = 'night';
    else delete body.dataset.dusk;
    return () => {
      body.style.removeProperty('background');
      delete body.dataset.dusk;
    };
  }, [home, dusk]);
}
