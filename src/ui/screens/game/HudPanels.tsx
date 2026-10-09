import { useEffect, useState } from 'react';
import { HUD_LINGER_MS } from '../../../game/fx/FxPlayer';
import type { Hud } from '../../../game/GameStores';
import { useStore } from '../../hooks';
import type { Store } from '../../../utils/emitter';

/** A finished countdown or bar stays on screen this long (seconds), counted out of its time. */
const LINGER = HUD_LINGER_MS / 1000;

const clock = (seconds: number) => {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Re-renders a few times a second while something on screen counts down or fills up. */
function useTicking(on: boolean): number {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!on) return;
    const timer = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(timer);
  }, [on]);
  return now;
}

/**
 * The rules' panels at the top of the screen: a line of text ("Счёт: 12"), a countdown, or a bar
 * that fills up ("Кофе готовится"). Each rule's panel has its own key; showing it again replaces it.
 */
export function HudPanels(props: { huds: Store<Hud[]> }) {
  const huds = useStore(props.huds);
  const now = useTicking(huds.some((h) => h.mode !== 'text'));
  if (!huds.length) return null;
  return (
    <div className="hud-panels" aria-live="polite">
      {huds.map((h) => {
        const total = Number.isFinite(h.until) ? (h.until - h.since) / 1000 : 0;
        const elapsed = (now - h.since) / 1000;
        return (
          <div key={h.key} className="hud-panel card-plain float-in">
            <span className="hud-label">{h.label}</span>
            {h.mode === 'countdown' && <strong className="hud-count">{clock(total - LINGER - elapsed)}</strong>}
            {h.mode === 'progress' && (
              <span className="hud-bar" aria-hidden>
                <span style={{ width: `${Math.min(100, (elapsed / Math.max(0.1, total - LINGER)) * 100)}%` }} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
