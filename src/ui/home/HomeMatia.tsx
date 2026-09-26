import { useEffect, useRef, type RefObject } from 'react';
import { isActionKey, type KeyAction } from '../../game/input/keybinds';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import { HomeMatiaController } from './HomeMatiaController';
import './homeMatia.css';

const LAST_VISIT_KEY = 'anti-void.homeLastVisit';
const GREETED_KEY = 'anti-void.homeGreeted';
const EMOTE_KEYS: readonly KeyAction[] = ['emote1', 'emote2', 'emote3', 'emote4'];

/** Days since the home screen was last opened on this device (null: never), and remembers today. */
function daysAway(): number | null {
  try {
    const last = Number(localStorage.getItem(LAST_VISIT_KEY));
    localStorage.setItem(LAST_VISIT_KEY, String(Date.now()));
    return last > 0 ? (Date.now() - last) / 86_400_000 : null;
  } catch {
    return null;
  }
}

/** True once per tab: the Матия greets you the first time you see the home screen. */
function firstHomeOfSession(): boolean {
  try {
    if (sessionStorage.getItem(GREETED_KEY)) return false;
    sessionStorage.setItem(GREETED_KEY, '1');
    return true;
  } catch {
    return true;
  }
}

/** `?matiaClock=10` runs the idle ladder, sulks and "unwatched" ten times faster (for checking). */
function clockParam(): number {
  const v = Number(new URLSearchParams(location.search).get('matiaClock'));
  return Number.isFinite(v) && v > 0 ? v : 1;
}

/**
 * The live Матия of the home screen (see HomeMatiaController): looks at you, reacts to pokes and
 * strokes, gets bored and sleepy, and fills the round portrait on the "Your Матия" chip.
 */
export function HomeMatia(props: {
  character: CharacterData;
  assets: AssetStore;
  className?: string;
  portrait: RefObject<HTMLCanvasElement>;
  /** An update nobody has read yet: the Матия points at the "What's new" button now and then. */
  newsUnseen: boolean;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctrlRef = useRef<HomeMatiaController | null>(null);
  const initial = useRef(props.character);
  const news = useRef(props.newsUnseen);
  news.current = props.newsUnseen;

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const clock = clockParam();
    const ctrl = new HomeMatiaController(canvas, host, props.assets, initial.current, {
      clock,
      reducedMotion: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
      daysAway: daysAway(),
      greet: firstHomeOfSession(),
      newsTarget: () => (news.current ? (document.querySelector('.whats-new-btn')?.getBoundingClientRect() ?? null) : null),
    });
    ctrlRef.current = ctrl;
    ctrl.setPortrait(props.portrait.current);
    // A handle for the e2e scenario (only when the clock is sped up for testing).
    if (clock !== 1) (window as unknown as { __homeMatia?: HomeMatiaController }).__homeMatia = ctrl;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (document.querySelector('[role="dialog"]')) return;
      const i = EMOTE_KEYS.findIndex((a) => isActionKey(e, a));
      if (i >= 0) ctrl.playOwn(i);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      ctrl.dispose();
      ctrlRef.current = null;
    };
  }, [props.assets, props.portrait]);

  useEffect(() => {
    ctrlRef.current?.setCharacter(props.character);
  }, [props.character]);

  return (
    <div ref={hostRef} className={`home-matia ${props.className ?? ''}`} style={{ position: 'relative' }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
    </div>
  );
}
