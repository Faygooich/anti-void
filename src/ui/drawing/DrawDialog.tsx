import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import { Icon } from '../icons';
import { Button, Note, NumberField, Segmented } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import type { DrawingCarry } from './DrawingDoc';
import { DrawingEditor, type DrawingEditorHandle } from './DrawingEditor';
import { askingNow, useLeaveGuard } from './leaveGuard';

type SizeKind = 'square' | 'wide' | 'tall' | 'own';

/** The ready sizes, px as shown (the PNG is twice that: see DRAWING_SCALE). */
const SIZES: Record<Exclude<SizeKind, 'own'>, { w: number; h: number }> = {
  square: { w: 200, h: 200 },
  wide: { w: 400, h: 200 },
  tall: { w: 200, h: 400 },
};
/** The smallest and the biggest side of an own size, px as shown. */
const OWN_MIN = 16;
const OWN_MAX = 512;

/** Where a place's picture comes from when the drawing is to start on it. */
export interface DrawBase {
  assets: AssetStore;
  assetId: string | null;
}

/**
 * The drawing editor in a window of its own, for a place that otherwise takes a picture file:
 * the player draws one instead. The place's picture lies under the drawing to draw over (or to
 * take away). The canvas is one of the ready sizes or the player's own; changing it over a drawing
 * asks whether to stretch the drawing or cut it. `fixed` is a size the place takes and no other
 * (a Матия's part: its frame) — no choice then, and the PNG is exactly that big. «Готово» hands
 * the PNG over as a file, the same way a chosen file would come.
 */
export function DrawDialog(props: { open: boolean; onClose(): void; onDone(file: File): void; base?: DrawBase; fixed?: { w: number; h: number } }) {
  const { t } = useI18n();
  const pad = useRef<DrawingEditorHandle>(null);
  const [kind, setKind] = useState<SizeKind>('square');
  const [own, setOwn] = useState(SIZES.square);
  const [from, setFrom] = useState<{ carry: DrawingCarry; how: 'stretch' | 'crop' } | undefined>();
  const [asking, setAsking] = useState<{ kind: SizeKind; own: { w: number; h: number } } | null>(null);
  const [base, setBase] = useState<Blob | null>(null);
  const [empty, setEmpty] = useState(false);
  /** A new editor each time the window opens or the size changes. */
  const [round, setRound] = useState(0);

  useEffect(() => {
    if (!props.open) return;
    setKind('square');
    setOwn(SIZES.square);
    setFrom(undefined);
    setAsking(null);
    setEmpty(false);
    setRound((r) => r + 1);
    setBase(null);
    const b = props.base;
    if (!b?.assetId) return;
    let alive = true;
    void b.assets.getBlob(b.assetId).then((blob) => alive && setBase(blob));
    return () => {
      alive = false;
    };
    // Only on opening: what the place shows is read then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  const size = props.fixed ?? (kind === 'own' ? own : SIZES[kind]);
  /** Something is drawn: in this editor, or carried over from one of another size. */
  const drawn = () => !!from || !!pad.current?.edited();

  /** A new size: at once over a clean canvas, or after asking what to do with the drawing. */
  const resize = (nextKind: SizeKind, nextOwn: { w: number; h: number }) => {
    const next = nextKind === 'own' ? nextOwn : SIZES[nextKind];
    const same = next.w === size.w && next.h === size.h;
    if (same || !drawn()) {
      setKind(nextKind);
      setOwn(nextOwn);
      if (same) return;
      setFrom(undefined);
      setRound((r) => r + 1);
      return;
    }
    setAsking({ kind: nextKind, own: nextOwn });
  };
  const answer = (how: 'stretch' | 'crop' | null) => {
    const a = asking;
    setAsking(null);
    if (!a || !how || !pad.current) return;
    setFrom({ carry: pad.current.carry(), how });
    setKind(a.kind);
    setOwn(a.own);
    setRound((r) => r + 1);
  };

  const guard = useLeaveGuard(() => (drawn() ? 'drawing' : null));
  const close = () => guard.leave(props.onClose);
  const done = async () => {
    const blob = await pad.current?.toBlob();
    if (!blob) return setEmpty(true);
    props.onDone(new File([blob], 'drawing.png', { type: 'image/png' }));
    props.onClose();
  };

  return (
    <Dialog open={props.open} onClose={close} label={t('drawDialogTitle')} width={560}>
      <div className="stack draw-dialog">
        <span className="h3">{t('drawDialogTitle')}</span>
        {!props.fixed && (
          <div className="row-wrap draw-dialog-size">
            <Segmented<SizeKind>
              value={kind}
              options={[
                { value: 'square', label: t('drawSize_square') },
                { value: 'wide', label: t('drawSize_wide') },
                { value: 'tall', label: t('drawSize_tall') },
                { value: 'own', label: t('drawSize_own') },
              ]}
              onChange={(k) => resize(k, k === 'own' ? size : own)}
            />
            {kind === 'own' && (
              <div className="row draw-dialog-own">
                <NumberField label={t('drawSizeW')} value={own.w} min={OWN_MIN} max={OWN_MAX} step={1} onChange={(w) => resize('own', { ...own, w: Math.round(w) })} />
                <span className="muted">×</span>
                <NumberField label={t('drawSizeH')} value={own.h} min={OWN_MIN} max={OWN_MAX} step={1} onChange={(h) => resize('own', { ...own, h: Math.round(h) })} />
              </div>
            )}
          </div>
        )}
        <div onPointerDown={() => setEmpty(false)}>
          {props.open && (
            <DrawingEditor key={round} ref={pad} width={size.w} height={size.h} scale={props.fixed ? 1 : undefined} base={from ? null : base} from={from} />
          )}
        </div>
        {empty && <Note tone="error">{t('stickerEmpty')}</Note>}
        <div className="row" style={{ gap: 8 }}>
          <Button variant="primary" onClick={() => void done()}>
            {t('drawDialogDone')}
          </Button>
          <Button variant="ghost" onClick={close}>
            {t('cancel')}
          </Button>
        </div>
      </div>
      {asking && <ResizeQuestion onAnswer={answer} />}
      {guard.dialog}
    </Dialog>
  );
}

/** «Что сделать с рисунком?» over everything: stretch it, cut it, or keep the size as it was (Esc too). */
function ResizeQuestion(props: { onAnswer(how: 'stretch' | 'crop' | null): void }) {
  const { t } = useI18n();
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
      <div className="card dialog float-in" role="alertdialog" aria-modal="true" aria-labelledby="draw-resize-title" style={{ width: 'min(360px, 100%)' }}>
        <div className="dialog-body stack">
          <h2 className="h2" id="draw-resize-title">
            {t('drawResizeTitle')}
          </h2>
          <div className="row-wrap" style={{ gap: 8 }}>
            <button type="button" className="btn btn-primary" ref={first} onClick={() => props.onAnswer('stretch')}>
              {t('drawResizeStretch')}
            </button>
            <Button onClick={() => props.onAnswer('crop')}>{t('drawResizeCrop')}</Button>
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

/**
 * The pencil beside a place's «Загрузить»: opens the drawing editor, and the drawing comes to
 * `onFile` as if the player had chosen it as a file.
 */
export function DrawButton(props: { onFile(file: File): void; base?: DrawBase; fixed?: { w: number; h: number }; disabled?: boolean; size?: 'sm' | 'md' }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size={props.size ?? 'sm'}
        className="btn-icon draw-open-btn"
        disabled={props.disabled}
        title={t('drawDialogTitle')}
        aria-label={t('drawDialogTitle')}
        onClick={(e) => {
          // Inside a label or a picture slot the click is the pencil's alone.
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Icon name="crayon" />
      </Button>
      <DrawDialog open={open} onClose={() => setOpen(false)} onDone={props.onFile} base={props.base} fixed={props.fixed} />
    </>
  );
}
