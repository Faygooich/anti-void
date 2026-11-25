import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '../motion/spring';
import { createPortal } from 'react-dom';
import { isActionKey, type KeyAction } from '../../game/input/keybinds';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import { HomeMatiaController } from './HomeMatiaController';
import './homeMatia.css';

const LAST_VISIT_KEY = 'anti-void.homeLastVisit';
const GREETED_KEY = 'anti-void.homeGreeted';
const EMOTE_KEYS: readonly KeyAction[] = ['emote1', 'emote2', 'emote3', 'emote4', 'emote5'];

/**
 * Days since the home screen was last opened on this device (null: never), and whether this is the
 * first home screen of the tab (the greeting). Read once per page load and remembered, so a second
 * mount (React's strict mode, coming back from a subspace) doesn't see "just now".
 */
let visit: { daysAway: number | null; greet: boolean } | null = null;
function readVisit(): { daysAway: number | null; greet: boolean } {
  if (visit) return visit;
  let daysAway: number | null = null;
  let greet = true;
  try {
    const last = Number(localStorage.getItem(LAST_VISIT_KEY));
    localStorage.setItem(LAST_VISIT_KEY, String(Date.now()));
    daysAway = last > 0 ? (Date.now() - last) / 86_400_000 : null;
  } catch {
    /* no storage: a stranger every time */
  }
  try {
    greet = !sessionStorage.getItem(GREETED_KEY);
    sessionStorage.setItem(GREETED_KEY, '1');
  } catch {
    /* ditto */
  }
  visit = { daysAway, greet };
  return visit;
}

/** `?matiaClock=10` runs the idle ladder, sulks and "unwatched" ten times faster (for checking). */
function clockParam(): number {
  const v = Number(new URLSearchParams(location.search).get('matiaClock'));
  return Number.isFinite(v) && v > 0 ? v : 1;
}

/**
 * The live Матия of the home screen (see HomeMatiaController): looks at you, reacts to pokes and
 * strokes, stretches, can be picked up and thrown, goes out onto the page, gets bored and sleepy,
 * wanders off and comes back, and has the other Матии over.
 */
export function HomeMatia(props: {
  character: CharacterData;
  assets: AssetStore;
  className?: string;
  /** An update nobody has read yet: the Матия points at "What's new" now and then. */
  newsUnseen: boolean;
  /** The player's other Матии: they drop by now and then. */
  others: CharacterData[];
  /** A visiting Матия was clicked. */
  onChoose(id: string): void;
  /** Held at home, still and out of reach (while the tutorial shows the page). */
  held?: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctrlRef = useRef<HomeMatiaController | null>(null);
  /*
   * The layer lives in the screen, not in <body>: a fixed .screen is a stacking context of its own,
   * so only there does its z-index sit under the screen's windows ("What's new", dialogs).
   */
  const [layerHost, setLayerHost] = useState<Element | null>(null);
  useLayoutEffect(() => setLayerHost(hostRef.current?.closest('.screen') ?? document.body), []);
  const initial = useRef(props.character);
  const news = useRef(props.newsUnseen);
  news.current = props.newsUnseen;
  const choose = useRef(props.onChoose);
  choose.current = props.onChoose;

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const clock = clockParam();
    const ctrl = new HomeMatiaController(canvas, host, props.assets, initial.current, {
      clock,
      reducedMotion: prefersReducedMotion(),
      ...readVisit(),
      // An unread update opens its card by itself; the Матия points at the card (or at the button, if closed).
      newsTarget: () => (news.current ? (document.querySelector('.whats-new, .whats-new-btn')?.getBoundingClientRect() ?? null) : null),
      onChoose: (id) => choose.current(id),
      dropIn: new URLSearchParams(location.search).has('matiaDrop'),
    });
    ctrlRef.current = ctrl;
    // Greeted and woken once: back from a subspace later, the Матия just carries on.
    const spent = window.setTimeout(() => (visit = { daysAway: null, greet: false }), 1500);
    // A handle for the e2e scenario (only when the clock is sped up for testing).
    if (clock !== 1) (window as unknown as { __homeMatia?: HomeMatiaController }).__homeMatia = ctrl;
    const onKey = (e: KeyboardEvent) => {
      // A held key repeats ~30 times a second: that would restart the emote over and over.
      if (e.repeat) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"]') || document.documentElement.classList.contains('tut-running')) return;
      const i = EMOTE_KEYS.findIndex((a) => isActionKey(e, a));
      if (i >= 0) ctrl.playOwn(i);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(spent);
      window.removeEventListener('keydown', onKey);
      ctrl.dispose();
      ctrlRef.current = null;
    };
  }, [props.assets, layerHost]);

  useEffect(() => {
    ctrlRef.current?.setCharacter(props.character);
  }, [props.character]);

  useEffect(() => {
    ctrlRef.current?.setOthers(props.others);
  }, [props.others]);

  useEffect(() => {
    ctrlRef.current?.setHeld(!!props.held);
  }, [props.held, layerHost]);

  return (
    <div ref={hostRef} className={`home-matia ${props.className ?? ''}`}>
      {/* The Матия is drawn on a layer over the whole page; this box is only its home in the layout. */}
      {layerHost &&
        createPortal(
          <div className="home-matia-layer" aria-hidden>
            <canvas ref={canvasRef} />
          </div>,
          layerHost,
        )}
    </div>
  );
}
