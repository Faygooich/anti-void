import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { coverScreen } from '../../game/graphics';
import { usePresence } from '../motion/usePresence';

/** Open dialogs that close on Escape, oldest first: only the top one hears it. */
const escapeStack: number[] = [];
let nextDialogId = 0;

/**
 * A small, light dialog that floats in and out, drawn over the whole page; Escape closes it when `onClose` is given — only
 * the topmost one, so a dialog opened over another (a guide over the profile) closes alone.
 */
export function Dialog(props: { open: boolean; onClose?: () => void; children: ReactNode; width?: number; label?: string; phone?: 'tall' | 'pin' | 'own' }) {
  const { mounted, className } = usePresence(props.open);
  const { open } = props;
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const closable = !!props.onClose;
  // Saving the battery: the room under an open window is drawn seldom (graphics.ts, COVERED_FPS).
  useEffect(() => (open ? coverScreen() : undefined), [open]);
  useEffect(() => {
    if (!open || !closable) return;
    const id = ++nextDialogId;
    escapeStack.push(id);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && escapeStack[escapeStack.length - 1] === id) onClose.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      escapeStack.splice(escapeStack.indexOf(id), 1);
    };
  }, [open, closable]);
  if (!mounted) return null;
  // Straight into the page, so a dialog opened from inside something small (a popover, a
  // moving panel) still covers the whole screen.
  return createPortal(
    <div
      className="dialog-backdrop"
      style={props.open ? undefined : { opacity: 0, transition: 'opacity var(--dur-soft) var(--ease-soft)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.onClose?.();
      }}
    >
      <div className={`card dialog ${props.phone === 'own' ? '' : 'dialog-ph'}${props.phone === 'tall' ? ' dialog-tall' : props.phone === 'pin' ? ' dialog-pin' : ''} ${className}`} role="dialog" aria-modal="true" aria-label={props.label} style={props.width ? { width: `min(${props.width}px, 100%)` } : undefined}>
        {/* The card carries the outline, this scrolls inside it. */}
        <div className="dialog-body">{props.children}</div>
      </div>
    </div>,
    document.body,
  );
}
