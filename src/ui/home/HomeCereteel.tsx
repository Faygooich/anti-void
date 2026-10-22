import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AssetStore } from '../../storage/AssetStore';
import { GuideController } from '../../tutorial/guide/GuideController';
import { loadCereteelKit } from '../../tutorial/guide/cereteelSystem';
import { pop, wakeSound } from '../../tutorial/sound';
import { prefersReducedMotion } from '../motion/spring';
import '../tutorial/guide.css';

/** How often he drops in on a home screen (once per page load): the favoured two, and everyone else. */
const VISITED = ['evilmaiden', 'faygooich'];
const CHANCE = 0.25;
const CHANCE_OTHERS = 0.06;
/** How long he stands looking round before the wink, and how long he looks one way. */
const LOOK_MS = 5000;
const GLANCE_MS = 1700;
/** Half his size on the page. */
const SIZE = 0.5;
/** After the page has settled. */
const DELAY_MS = 1500;

/** Rolled once per page load (coming back from a subspace doesn't roll again); `played` once he has gone. */
let rolled: boolean | null = null;
let played = false;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `?cereteelHome` makes him come at once, for anyone (for checking). */
export function cereteelHomeRoll(username: string | undefined): boolean {
  if (new URLSearchParams(location.search).has('cereteelHome')) return true;
  return !!username && Math.random() < (VISITED.includes(username.toLowerCase()) ? CHANCE : CHANCE_OTHERS);
}

/**
 * Церетэл drops in on the home screen now and then, like he does on a busy subspace: out of a point
 * at a random spot of the screen (hanging in the air), glances about, winks, gathers into a point,
 * his cap a moment after him.
 */
export function HomeCereteel(props: { assets: AssetStore; username: string | undefined; blocked: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  if (rolled === null && props.username) rolled = cereteelHomeRoll(props.username);
  const [, setGone] = useState(false);
  const coming = !!rolled && !played && !props.blocked;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !coming) return;
    let stopped = false;
    let ctrl: GuideController | null = null;
    void (async () => {
      const [kit] = await Promise.all([loadCereteelKit(props.assets), wait(DELAY_MS)]);
      if (stopped) return;
      ctrl = new GuideController(canvas, props.assets, kit.character, { reducedMotion: prefersReducedMotion() });
      ctrl.setFaces(kit.faces);
      ctrl.onPop = (out) => pop(out);
      await ctrl.warm([kit.character, ...Object.values(kit.faces)]);
      if (stopped) return;
      ctrl.sizeTo(SIZE);
      wakeSound();
      // In the air, not on a plate; wherever it is, all of him is on the screen.
      await ctrl.appearInAir();
      for (let t = 0; t < LOOK_MS && !stopped; t += GLANCE_MS) {
        ctrl.lookAt(Math.random() * window.innerWidth);
        await wait(Math.min(GLANCE_MS, LOOK_MS - t));
      }
      if (stopped) return;
      ctrl.showFace('wink', 600);
      await wait(900);
      if (stopped) return;
      await ctrl.vanishLeavingCap();
      played = true;
      setGone(true);
    })().catch((e: unknown) => console.warn('cereteel home visit', e));
    return () => {
      stopped = true;
      ctrl?.dispose();
    };
  }, [props.assets, coming]);

  if (!coming) return null;
  return createPortal(
    <div className="guide-layer" aria-hidden>
      <canvas ref={canvasRef} />
    </div>,
    document.body,
  );
}
