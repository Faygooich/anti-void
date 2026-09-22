import { useEffect, type ReactNode } from 'react';
import { usePresence } from '../motion/usePresence';

/** A small, light dialog that floats in and out; Escape closes it when `onClose` is given. */
export function Dialog(props: { open: boolean; onClose?: () => void; children: ReactNode; width?: number; label?: string }) {
  const { mounted, className } = usePresence(props.open);
  const { onClose, open } = props;
  useEffect(() => {
    if (!open || !onClose) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!mounted) return null;
  return (
    <div
      className="dialog-backdrop"
      style={props.open ? undefined : { opacity: 0, transition: 'opacity var(--dur-soft) var(--ease-soft)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) props.onClose?.();
      }}
    >
      <div className={`card dialog ${className}`} role="dialog" aria-modal="true" aria-label={props.label} style={props.width ? { width: `min(${props.width}px, 100%)` } : undefined}>
        {props.children}
      </div>
    </div>
  );
}
