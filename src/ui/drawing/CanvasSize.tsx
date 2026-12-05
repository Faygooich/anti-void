import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import type { MessageKey } from '../../i18n/ru';
import { Button, Segmented } from '../primitives/controls';
import type { DrawingDoc, DrawingState } from './DrawingDoc';
import { askingNow } from './leaveGuard';

/** The smallest side a canvas may have, px. */
export const CANVAS_MIN = 2;
/** The rules a place gives the canvas: its biggest side, and whether its shape is fixed. */
export interface CanvasRules {
  max: number;
  /** The place shows the picture in a box of its own shape (the guestbook, a sticker): only the scale changes. */
  lockAspect: boolean;
}

/**
 * «Размер» in «Фон и Холст»: how many pixels the picture has. The two numbers set each side; «Изменить» applies it — over a drawing it asks first whether to stretch the
 * drawing or to cut it (or give it room) around a point of the nine.
 */
export function CanvasSize(props: { doc: DrawingDoc; state: DrawingState; rules: CanvasRules }) {
  const { t } = useI18n();
  const { doc, state, rules } = props;
  const [want, setWant] = useState({ w: state.width, h: state.height });
  const [asking, setAsking] = useState(false);
  // The canvas changed (applied, or undone): the numbers follow it.
  useEffect(() => setWant({ w: state.width, h: state.height }), [state.width, state.height]);
  const clamp = (v: number) => Math.min(rules.max, Math.max(CANVAS_MIN, Math.round(v)));
  const same = want.w === state.width && want.h === state.height;
  const setW = (w: number) => setWant(rules.lockAspect ? { w: clamp(w), h: clamp((w * state.height) / state.width) } : { ...want, w: clamp(w) });
  const setH = (h: number) => setWant(rules.lockAspect ? { w: clamp((h * state.width) / state.height), h: clamp(h) } : { ...want, h: clamp(h) });
  const apply = () => {
    if (same) return;
    // Nothing drawn: nothing to ask about; a picture under it is fitted into the new canvas.
    if (!doc.paintEmpty()) return setAsking(true);
    doc.resize(want.w, want.h, 'crop', { x: 0.5, y: 0.5 });
    if (state.picture) doc.placePicture('fit');
  };
  return (
    <div className="draw-canvas-size stack-sm">
      <span className="draw-canvas-size-head small muted">{t('drawCanvasPixels')}</span>
      <div className="draw-canvas-size-row">
        <PxField label={t('drawCanvasW')} value={want.w} onChange={setW} onEnter={apply} />
        <span className="muted">×</span>
        <PxField label={t('drawCanvasH')} value={want.h} onChange={setH} onEnter={apply} />
        <span className="grow" />
        <Button size="sm" disabled={same} onClick={apply}>
          {t('drawCanvasApply')}
        </Button>
      </div>
      {asking && (
        <ResizeQuestion
          onAnswer={(a) => {
            setAsking(false);
            if (a) doc.resize(want.w, want.h, a.how, a.anchor);
          }}
        />
      )}
    </div>
  );
}

/** A side in px: just the number, typed and taken on Enter or when the field is left. */
function PxField(props: { label: string; value: number; onChange(v: number): void; onEnter(): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.replace(',', '.'));
    if (Number.isFinite(n) && n > 0) props.onChange(n);
    setDraft(null);
  };
  return (
    <input
      type="text"
      inputMode="numeric"
      className="input draw-px"
      aria-label={props.label}
      title={props.label}
      value={draft ?? String(props.value)}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        commit();
        // The applied value lands on the next render: apply after it.
        setTimeout(props.onEnter, 0);
      }}
    />
  );
}

const STOPS = [0, 0.5, 1] as const;
const ROW = ['t', 'm', 'b'] as const;
const COL = ['l', 'c', 'r'] as const;

/** «Что сделать с рисунком?»: stretch it, or cut it / give it room around one of nine points. Esc = no change. */
function ResizeQuestion(props: { onAnswer(a: { how: 'stretch' | 'crop'; anchor: { x: number; y: number } } | null): void }) {
  const { t } = useI18n();
  const [how, setHow] = useState<'stretch' | 'crop'>('stretch');
  const [anchor, setAnchor] = useState({ x: 0.5, y: 0.5 });
  const first = useRef<HTMLButtonElement>(null);
  const answer = useRef(props.onAnswer);
  answer.current = props.onAnswer;
  useEffect(() => {
    const release = askingNow();
    first.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      answer.current(null);
    };
    addEventListener('keydown', onKey, true);
    return () => {
      release();
      removeEventListener('keydown', onKey, true);
    };
  }, []);
  return createPortal(
    <div
      className="dialog-backdrop draw-discard"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.onAnswer(null);
      }}
    >
      <div className="card dialog float-in" role="alertdialog" aria-modal="true" aria-labelledby="draw-resize-title" style={{ width: 'min(380px, 100%)' }}>
        <div className="dialog-body stack">
          <h2 className="h2" id="draw-resize-title">
            {t('drawResizeTitle')}
          </h2>
          <Segmented<'stretch' | 'crop'>
            value={how}
            options={[
              { value: 'stretch', label: t('drawResizeStretch') },
              { value: 'crop', label: t('drawResizeCropOrExtend') },
            ]}
            onChange={setHow}
          />
          {how === 'crop' && (
            <div className="row draw-resize-anchor">
              <div className="pivot-grid" role="radiogroup" aria-label={t('drawResizeAnchor')}>
                {STOPS.map((y, r) =>
                  STOPS.map((x, c) => {
                    const on = anchor.x === x && anchor.y === y;
                    return (
                      <button
                        key={`${x}-${y}`}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        aria-label={t(`pivot_${ROW[r]}${COL[c]}` as MessageKey)}
                        className="pivot-dot"
                        data-on={on}
                        onClick={() => setAnchor({ x, y })}
                      />
                    );
                  }),
                )}
              </div>
              <span className="small muted">{t('drawResizeAnchorHint')}</span>
            </div>
          )}
          <div className="row-wrap" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary" ref={first} onClick={() => props.onAnswer({ how, anchor })}>
              {t('drawCanvasApply')}
            </button>
            <Button variant="ghost" onClick={() => props.onAnswer(null)}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
