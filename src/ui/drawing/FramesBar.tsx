import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { Icon } from '../icons';
import { Button } from '../primitives/controls';
import { FRAME_MAX, type DrawingDoc, type DrawingState } from './DrawingDoc';
import { FPS_RANGE } from './exportFrames';

/** How far a mouse moves before a press on a tab becomes a drag, px. */
const DRAG_START = 5;
/** How long a finger holds a tab before it can drag it (a quick swipe scrolls the row), ms. */
const TOUCH_HOLD = 350;

/** A tab being dragged: which frame, and the place it would land at. */
interface Drag {
  id: string;
  to: number;
}

/**
 * The frames of a drawing as tabs over the canvas (the whole screen only): pick one, add a clear
 * one or a copy, take one away, move it left or right, the onion skin (the previous frame faint
 * and grey under this one), play them, and how fast.
 */
export function FramesBar(props: { doc: DrawingDoc; state: DrawingState; fps: number; onFps(fps: number): void; playing: boolean; onPlay(on: boolean): void }) {
  const { t } = useI18n();
  const { doc, state } = props;
  const n = state.frames.length;
  const at = state.frames.indexOf(state.activeFrame);
  const full = n >= FRAME_MAX;
  const busy = props.playing;
  const tabsRef = useRef<HTMLDivElement>(null);
  /** The frames there when the bar opened: only those added later come in softly (the mark stays, the animation runs once on mount). */
  const [known] = useState(() => new Set(props.state.frames));
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  /** The press that may become a drag. */
  const press = useRef<{ id: string; x: number; y: number; pointer: number; ready: boolean; timer: number } | null>(null);
  /** A drag just ended: the click that follows is not a pick. */
  const dragged = useRef(false);
  // The frame picked (a new one, one played) is always in sight, however many there are.
  useEffect(() => {
    if (dragRef.current) return;
    tabsRef.current?.querySelector<HTMLElement>(`[data-frame="${state.activeFrame}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [state.activeFrame, n]);
  /** «Кадры/сек» while being typed. */
  const [fpsDraft, setFpsDraft] = useState<string | null>(null);
  const setFps = (text: string) => {
    const v = Math.round(Number(text));
    if (text !== '' && Number.isFinite(v)) props.onFps(Math.min(FPS_RANGE.max, Math.max(FPS_RANGE.min, v)));
    setFpsDraft(null);
  };

  // While a finger drags, the row must not scroll (touch-action can't change mid-gesture).
  useEffect(() => {
    const el = tabsRef.current;
    if (!el) return;
    const stop = (e: TouchEvent) => {
      if (dragRef.current) e.preventDefault();
    };
    el.addEventListener('touchmove', stop, { passive: false });
    return () => el.removeEventListener('touchmove', stop);
  }, []);

  /** Where the dragged frame would land with the pointer at `x`: how many other tabs lie left of it. */
  const placeAt = (id: string, x: number): number => {
    const others = [...(tabsRef.current?.querySelectorAll<HTMLElement>('.draw-frame-tab') ?? [])].filter((el) => el.dataset.frame !== id);
    return others.filter((el) => {
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2 < x;
    }).length;
  };
  const endPress = () => {
    if (press.current) clearTimeout(press.current.timer);
    press.current = null;
  };
  const onTabDown = (e: React.PointerEvent<HTMLButtonElement>, id: string) => {
    if (busy || n < 2 || e.button !== 0) return;
    endPress();
    const touch = e.pointerType === 'touch';
    const pointer = e.pointerId;
    const target = e.currentTarget;
    press.current = {
      id,
      x: e.clientX,
      y: e.clientY,
      pointer,
      ready: !touch,
      timer: touch
        ? window.setTimeout(() => {
            if (!press.current) return;
            press.current.ready = true;
            target.setPointerCapture?.(pointer);
            setDrag({ id, to: state.frames.indexOf(id) });
          }, TOUCH_HOLD)
        : 0,
    };
  };
  const onTabMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p || p.pointer !== e.pointerId) return;
    if (!p.ready) {
      // A finger that moves before the hold scrolls the row instead.
      if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > DRAG_START) endPress();
      return;
    }
    if (!dragRef.current) {
      if (Math.abs(e.clientX - p.x) < DRAG_START) return;
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
    const to = placeAt(p.id, e.clientX);
    if (dragRef.current?.to !== to || dragRef.current.id !== p.id) setDrag({ id: p.id, to });
  };
  const onTabUp = () => {
    const d = dragRef.current;
    endPress();
    if (!d) return;
    dragRef.current = null;
    dragged.current = true;
    setDrag(null);
    doc.moveFrame(d.id, d.to);
  };
  const onTabCancel = () => {
    endPress();
    setDrag(null);
  };
  // While dragging, a mark shows where the frame would land. The tabs stay put: moving the
  // tab in hand within the page would lose its pointer.
  const others = drag ? state.frames.filter((f) => f !== drag.id) : [];
  const dropMark = (f: string): 'before' | 'after' | undefined => {
    if (!drag || drag.to === state.frames.indexOf(drag.id)) return undefined;
    if (others[drag.to] === f) return 'before';
    return drag.to >= others.length && others[others.length - 1] === f ? 'after' : undefined;
  };
  return (
    <div className="draw-frames" role="group" aria-label={t('drawFrames')}>
      <div className="draw-frames-tabs" role="tablist" aria-label={t('drawFrames')} ref={tabsRef} data-dragging={drag ? '' : undefined}>
        {state.frames.map((f, i) => (
          <button
            key={f}
            type="button"
            role="tab"
            className="draw-frame-tab"
            data-frame={f}
            data-new={!known.has(f) || undefined}
            data-dragged={drag?.id === f || undefined}
            data-drop={dropMark(f)}
            aria-selected={f === state.activeFrame}
            title={n > 1 ? t('drawFrameDragHint', { n: i + 1 }) : t('drawFrameN', { n: i + 1 })}
            onPointerDown={(e) => onTabDown(e, f)}
            onPointerMove={onTabMove}
            onPointerUp={onTabUp}
            onPointerCancel={onTabCancel}
            onLostPointerCapture={() => dragRef.current && onTabCancel()}
            onContextMenu={(e) => press.current && e.preventDefault()}
            onClick={() => {
              if (dragged.current) {
                dragged.current = false;
                return;
              }
              props.onPlay(false);
              doc.selectFrame(f);
            }}
          >
            {i + 1}
          </button>
        ))}
      </div>
      {/* The buttons: beside the tabs on a PC, on a row of their own under them on a phone. */}
      <div className="draw-frames-acts">
        <Button variant="ghost" className="btn-icon" disabled={full || busy} onClick={() => doc.addFrame()} title={full ? t('drawFrameLimit', { max: FRAME_MAX }) : t('drawFrameAdd')} aria-label={t('drawFrameAdd')}>
          <Icon name="plus" />
        </Button>
        <Button variant="ghost" className="btn-icon" disabled={full || busy} onClick={() => doc.addFrame(true)} title={t('drawFrameCopy')} aria-label={t('drawFrameCopy')}>
          <Icon name="copy" />
        </Button>
        <Button variant="ghost" className="btn-icon" disabled={at < 1 || busy} onClick={() => doc.moveFrame(state.activeFrame, at - 1)} title={t('drawFrameLeft')} aria-label={t('drawFrameLeft')}>
          <Icon name="left" />
        </Button>
        <Button variant="ghost" className="btn-icon" disabled={at >= n - 1 || busy} onClick={() => doc.moveFrame(state.activeFrame, at + 1)} title={t('drawFrameRight')} aria-label={t('drawFrameRight')}>
          <Icon name="right" />
        </Button>
        <Button variant="ghost" className="btn-icon btn-quiet-danger" disabled={n < 2 || busy} onClick={() => doc.removeFrame(state.activeFrame)} title={t('drawFrameDelete')} aria-label={t('drawFrameDelete')}>
          <Icon name="trash" />
        </Button>
        <span className="draw-sep" aria-hidden />
        <button type="button" className="draw-onion small" aria-pressed={state.onion} disabled={n < 2} onClick={() => doc.setOnion(!state.onion)} title={t('drawOnionHint')}>
          {t('drawOnion')}
        </button>
        <Button variant="ghost" className="btn-icon draw-play" disabled={n < 2} onClick={() => props.onPlay(!props.playing)} title={props.playing ? t('drawPause') : t('drawPlay')} aria-label={props.playing ? t('drawPause') : t('drawPlay')}>
          <Icon name={props.playing ? 'pause' : 'play'} />
        </Button>
        <label className="draw-fps small" title={t('drawFpsHint')}>
          {/* Plain text (no spinner arrows), as every number field in the game: typed, then kept on Enter or leaving it. */}
          <input
            className="input draw-fps-input"
            inputMode="numeric"
            value={fpsDraft ?? String(props.fps)}
            onChange={(e) => setFpsDraft(e.target.value.replace(/\D/g, ''))}
            onBlur={(e) => setFps(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') setFps(e.currentTarget.value);
              if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault();
                setFps(String(props.fps + (e.key === 'ArrowUp' ? 1 : -1)));
              }
            }}
          />
          <span className="muted">{t('drawFps')}</span>
        </label>
      </div>
    </div>
  );
}
