import type { ServerBackend } from '../backend/ServerBackend';

/** How often a visible tab tells the server it is still here (the server forgets after 150 s). */
export const SITE_BEAT_MS = 60_000;

/**
 * Tells the server the player has the site open and on screen (the admin's «На сайте»): at once,
 * then every minute while the tab is visible; "away" when it is hidden or the page goes. Returns
 * the stop, which also says "away".
 */
export function startSiteBeat(backend: ServerBackend): () => void {
  let away = document.hidden;
  const beat = () => {
    if (document.hidden) return;
    away = false;
    backend.sayHere();
  };
  const leave = () => {
    if (away) return;
    away = true;
    backend.sayHere(true);
  };
  const onVisibility = () => (document.hidden ? leave() : beat());
  beat();
  const timer = setInterval(beat, SITE_BEAT_MS);
  document.addEventListener('visibilitychange', onVisibility);
  addEventListener('pagehide', leave);
  addEventListener('pageshow', beat);
  return () => {
    clearInterval(timer);
    document.removeEventListener('visibilitychange', onVisibility);
    removeEventListener('pagehide', leave);
    removeEventListener('pageshow', beat);
    leave();
  };
}
