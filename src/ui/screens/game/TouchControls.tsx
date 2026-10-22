import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import type { GameSession } from '../../../game/GameSession';
import { touchControls } from '../../../game/input/touch';
import { useI18n } from '../../../i18n';
import { useStore } from '../../hooks';

/** How far the knob travels from the centre, px. */
const STICK_RADIUS = 52;
/** Below this much push the Матия stands still; past `STICK_RUN` she runs. */
const STICK_DEAD = 0.18;
const STICK_RUN = 0.92;

/**
 * A floating joystick: it appears where the thumb lands in the lower-left of the screen and
 * pushes the Матия the way the keys would. Drags elsewhere still turn the camera.
 */
function Joystick(props: { game: GameSession }) {
  const { game } = props;
  const zone = useRef<HTMLDivElement>(null);
  const finger = useRef<number | null>(null);
  const [origin, setOrigin] = useState<{ x: number; y: number } | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  useEffect(() => () => game.setStick(null), [game]);

  const down = (e: ReactPointerEvent) => {
    if (finger.current !== null || !zone.current) return;
    finger.current = e.pointerId;
    zone.current.setPointerCapture(e.pointerId);
    const r = zone.current.getBoundingClientRect();
    setOrigin({ x: e.clientX - r.left, y: e.clientY - r.top });
    setKnob({ x: 0, y: 0 });
  };

  const move = (e: ReactPointerEvent) => {
    if (e.pointerId !== finger.current || !origin || !zone.current) return;
    const r = zone.current.getBoundingClientRect();
    const dx = e.clientX - r.left - origin.x;
    const dy = e.clientY - r.top - origin.y;
    const len = Math.hypot(dx, dy);
    const k = len > STICK_RADIUS ? STICK_RADIUS / len : 1;
    setKnob({ x: dx * k, y: dy * k });
    const push = Math.min(1, len / STICK_RADIUS);
    game.setStick(push < STICK_DEAD ? null : { x: (dx / len) * push, z: (dy / len) * push, run: push > STICK_RUN });
  };

  const up = (e: ReactPointerEvent) => {
    if (e.pointerId !== finger.current) return;
    finger.current = null;
    setOrigin(null);
    setKnob({ x: 0, y: 0 });
    game.setStick(null);
  };

  return (
    <div className="joy-zone" ref={zone} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="joy-base" data-active={origin !== null} style={origin ? { left: origin.x, top: origin.y } : undefined}>
        <div className="joy-knob" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
      </div>
    </div>
  );
}

/** Phone controls over the world: the joystick (if chosen), jump, the run toggle for tap mode, and throwing a thing away. */
export function TouchControls(props: { game: GameSession }) {
  const { t } = useI18n();
  const { game } = props;
  const mode = useStore(touchControls);
  const items = useStore(game.session.client.heldItems);
  const droppable = !!items[game.session.client.selfId]?.droppable;
  const [run, setRun] = useState(false);

  useEffect(() => game.setTouchRun(run), [game, run]);

  return (
    <>
      {mode === 'joystick' && <Joystick game={game} />}
      <div className="touch-actions float-in">
        {mode === 'tap' && (
          <button type="button" className="touch-btn touch-run" aria-pressed={run} onClick={() => setRun(!run)}>
            {t('touchRun')}
          </button>
        )}
        {droppable && (
          <button type="button" className="touch-btn touch-drop float-in" onClick={() => game.dropItem()}>
            {t('touchDrop')}
          </button>
        )}
        <button
          type="button"
          className="touch-btn touch-jump"
          onPointerDown={(e) => {
            e.preventDefault();
            game.jump();
          }}
        >
          {t('touchJump')}
        </button>
      </div>
    </>
  );
}
