import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { Button } from '../primitives/controls';

/** What would be lost: a drawing (or a picture under it), a guestbook entry's text, a sticker's caption, the frames set up in «Анимация». */
export type Unsent = 'drawing' | 'entry' | 'sticker' | 'animation';

/** How many "throw it away?" questions are open: the editors behind leave the keys alone meanwhile. */
let asking = 0;
export function discardAsked(): boolean {
  return asking > 0;
}
/** Another question of the kind is open (a card over the editor): the editors leave the keys alone until it is answered. */
export function askingNow(): () => void {
  asking++;
  return () => void asking--;
}

/**
 * Guards leaving a form with something unsent in it. `unsent()` says what would be lost right
 * now (null: nothing). `leave(then)` runs `then` at once when nothing is, or asks first — a small
 * card over everything, «Вернуться» (focused: Enter and Esc keep the work) or «Выбросить». While
 * something is unsent, reloading or closing the tab asks too (the browser's own question).
 */
export function useLeaveGuard(unsent: () => Unsent | null): { leave(then: () => void): void; dialog: ReactNode } {
  const { t } = useI18n();
  const [pending, setPending] = useState<{ what: Unsent; then: () => void } | null>(null);
  const check = useRef(unsent);
  check.current = unsent;
  const keep = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const before = (e: BeforeUnloadEvent) => {
      if (!check.current()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    addEventListener('beforeunload', before);
    return () => removeEventListener('beforeunload', before);
  }, []);

  // Esc keeps the work; nothing behind the card (the dialog, the editor) hears it. «Вернуться» has the focus, so Enter keeps it too.
  useEffect(() => {
    if (!pending) return;
    asking++;
    keep.current?.focus();
    // Again a frame later, should the card still be coming in.
    const focus = requestAnimationFrame(() => keep.current?.focus());
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPending(null);
    };
    addEventListener('keydown', onKey, true);
    return () => {
      cancelAnimationFrame(focus);
      asking--;
      removeEventListener('keydown', onKey, true);
    };
  }, [pending]);

  const leave = (then: () => void) => {
    const what = check.current();
    if (!what) then();
    else setPending({ what, then });
  };

  const dialog =
    pending &&
    createPortal(
      <div
        className="dialog-backdrop draw-discard"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) setPending(null);
        }}
      >
        <div className="card dialog float-in" role="alertdialog" aria-modal="true" aria-labelledby="draw-discard-title" style={{ width: 'min(360px, 100%)' }}>
          <div className="dialog-body stack">
            <div className="stack-sm">
              <h2 className="h2" id="draw-discard-title">
                {t(`discardTitle_${pending.what}`)}
              </h2>
              <span className="small muted">{t(`discardText_${pending.what}`)}</span>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn btn-primary" ref={keep} onClick={() => setPending(null)}>
                {t('discardKeep')}
              </button>
              <Button
                variant="ghost"
                className="btn-quiet-danger"
                onClick={() => {
                  const { then } = pending;
                  setPending(null);
                  then();
                }}
              >
                {t('discardDrop')}
              </Button>
            </div>
          </div>
        </div>
      </div>,
      document.body,
    );

  return { leave, dialog };
}
