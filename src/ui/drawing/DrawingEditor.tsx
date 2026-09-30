import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { useStore } from '../hooks';
import { Icon } from '../icons';
import { Button, Segmented } from '../primitives/controls';
import { penPressure, type BrushId } from './brushes';
import { DrawingDoc } from './DrawingDoc';
import { DRAW_COLORS, drawSettings, setDrawSettings, SIZE_MAX, SIZE_MIN } from './settings';
import { SMOOTHINGS, type StrokePoint } from './stroke';
import './drawing.css';

/** ⌘ on a Mac, Ctrl elsewhere. */
export const MOD_KEY = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘' : 'Ctrl';

/** How long the strong smoothing's rope is, in screen px (whatever the canvas is scaled to). */
const ROPE_PX = 14;

export interface DrawingEditorHandle {
  /** PNG of the drawing (with the picture under it), or null when there is nothing. */
  toBlob(): Promise<Blob | null>;
  /** A clean sheet: paint, picture and history gone (after the drawing was sent). */
  reset(): void;
  isEmpty(): boolean;
}

/**
 * The game's drawing editor — one for every place a player draws (a guestbook entry, a sticker).
 * The places differ only in the canvas size, what shows behind it (`className`) and what they do
 * with the PNG. A picture handed in as `image` lies under the drawing.
 */
export const DrawingEditor = forwardRef<DrawingEditorHandle, { width: number; height: number; image?: File | null; className?: string; onEmptyChange?(empty: boolean): void }>(
  function DrawingEditor(props, ref) {
    const { width: W, height: H } = props;
    const { t } = useI18n();
    const [doc] = useState(() => new DrawingDoc(W, H));
    const state = useStore(doc.state);
    const settings = useStore(drawSettings);
    const [brush] = useState<BrushId>('pencil');
    const view = useRef<HTMLCanvasElement>(null);
    const pointer = useRef<number | null>(null);

    useEffect(() => {
      doc.attach(view.current);
      return () => doc.dispose();
    }, [doc]);

    const onEmptyChange = useRef(props.onEmptyChange);
    onEmptyChange.current = props.onEmptyChange;
    useEffect(() => onEmptyChange.current?.(state.empty), [state.empty]);

    useImperativeHandle(ref, () => ({ toBlob: () => doc.toBlob(), reset: () => doc.reset(), isEmpty: () => doc.isEmpty() }), [doc]);

    useEffect(() => {
      const file = props.image;
      if (!file) return;
      let alive = true;
      void createImageBitmap(file)
        .then((bmp) => (alive ? doc.setUnderlay(bmp) : bmp.close()))
        .catch(() => undefined);
      return () => {
        alive = false;
      };
    }, [props.image, doc]);

    const toCanvas = (e: { clientX: number; clientY: number; pointerType: string; pressure: number }): StrokePoint => {
      const r = view.current!.getBoundingClientRect();
      return { x: ((e.clientX - r.left) * W) / r.width, y: ((e.clientY - r.top) * H) / r.height, p: penPressure(e) };
    };
    const rope = () => (ROPE_PX * W) / view.current!.getBoundingClientRect().width;

    return (
      <div className="draw stack-sm">
        <canvas
          ref={view}
          width={W}
          height={H}
          className={`drawing-pad draw-canvas ${props.className ?? ''}`}
          style={{ aspectRatio: `${W} / ${H}` }}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            // One pointer draws at a time; the right mouse button doesn't.
            if (pointer.current !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              // A pointer the browser doesn't track (a synthetic one) draws without capture.
            }
            pointer.current = e.pointerId;
            const s = drawSettings.get();
            doc.begin(toCanvas(e), brush, { color: s.color, size: s.size }, s.smoothing, rope());
          }}
          onPointerMove={(e) => {
            if (e.pointerId !== pointer.current) return;
            // Every point the device reported since the last frame, not just the latest.
            const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
            doc.move((events.length ? events : [e.nativeEvent]).map(toCanvas));
          }}
          onPointerUp={(e) => {
            if (e.pointerId !== pointer.current) return;
            pointer.current = null;
            doc.end(toCanvas(e));
          }}
          onPointerCancel={(e) => {
            if (e.pointerId !== pointer.current) return;
            pointer.current = null;
            doc.end(null);
          }}
        />
        <div className="draw-bar">
          <div className="draw-tools" role="group">
            <button type="button" className="draw-tool" aria-pressed={brush === 'pencil'} title={t('drawTool_pencil')} aria-label={t('drawTool_pencil')}>
              <Icon name="crayon" />
            </button>
          </div>
          <span className="grow" />
          <Button variant="ghost" className="btn-icon" disabled={!state.canUndo} onClick={() => doc.undo()} title={t('drawUndo', { mod: MOD_KEY })} aria-label={t('drawUndo', { mod: MOD_KEY })}>
            <Icon name="undo" />
          </Button>
          <Button variant="ghost" className="btn-icon" disabled={!state.canRedo} onClick={() => doc.redo()} title={t('drawRedo', { mod: MOD_KEY })} aria-label={t('drawRedo', { mod: MOD_KEY })}>
            <Icon name="redo" />
          </Button>
          <Button size="sm" variant="ghost" disabled={state.empty} onClick={() => doc.clear()}>
            {t('drawClear')}
          </Button>
        </div>
        <div className="draw-bar">
          <div className="row-wrap draw-colors">
            {DRAW_COLORS.map((c) => (
              <button key={c} type="button" className="swatch" aria-pressed={c === settings.color} style={{ background: c }} onClick={() => setDrawSettings({ color: c })} title={t('drawColor', { color: c })} />
            ))}
          </div>
          <label className="draw-size">
            <span className="tiny muted">{t('brushSize')}</span>
            <input type="range" min={SIZE_MIN} max={SIZE_MAX} value={settings.size} onChange={(e) => setDrawSettings({ size: Number(e.target.value) })} />
          </label>
        </div>
        <div className="draw-bar">
          <span className="tiny muted">{t('drawSmoothing')}</span>
          <Segmented value={settings.smoothing} options={SMOOTHINGS.map((s) => ({ value: s, label: t(`drawSmoothing_${s}`) }))} onChange={(smoothing) => setDrawSettings({ smoothing })} />
        </div>
      </div>
    );
  },
);
