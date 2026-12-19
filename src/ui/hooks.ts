import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Activity } from '../types/character';
import type { Store } from '../utils/emitter';

export function useStore<T>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** A phone standing up (as profile-phone.css): a page laid out for a finger. On its side it is the PC layout. */
export const PHONE_PORTRAIT_QUERY = '(max-width: 760px) and (orientation: portrait)';
export function usePhonePortrait(): boolean {
  const [on, setOn] = useState(() => typeof matchMedia === 'function' && matchMedia(PHONE_PORTRAIT_QUERY).matches);
  useEffect(() => {
    if (typeof matchMedia !== 'function') return;
    const m = matchMedia(PHONE_PORTRAIT_QUERY);
    const apply = () => setOn(m.matches);
    apply();
    m.addEventListener('change', apply);
    return () => m.removeEventListener('change', apply);
  }, []);
  return on;
}

/**
 * While `on`, the player counts as busy with `kind` in the room (GameSession.busy): their Матия
 * plays its loop for it and everyone sees it. No game (outside a room) — nothing happens.
 */
export function useBusy(game: { busy(kind: Activity): () => void } | null | undefined, kind: Activity, on: boolean): void {
  useEffect(() => (on && game ? game.busy(kind) : undefined), [game, kind, on]);
}

/** Calls `fn` every animation frame while mounted (for DOM overlays that track the 3D world). */
export function useAnimationFrame(fn: (time: number) => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let id = 0;
    const loop = (t: number) => {
      ref.current(t);
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);
}

/** Copies text; falls back to a hidden textarea where the async clipboard API is unavailable (plain-http LAN). */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through */
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok: boolean;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}
