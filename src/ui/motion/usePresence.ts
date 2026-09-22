import { useEffect, useState } from 'react';
import { softEase } from './tokens';

/**
 * Keeps an element mounted while it plays its exit animation.
 * Returns whether to render it and which motion class to apply.
 */
export function usePresence(open: boolean, exitMs: number = softEase.durationMs): { mounted: boolean; className: string } {
  const [mounted, setMounted] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      return;
    }
    const t = setTimeout(() => setMounted(false), exitMs);
    return () => clearTimeout(t);
  }, [open, exitMs]);
  return { mounted: open || mounted, className: open ? 'float-in' : 'float-out' };
}
