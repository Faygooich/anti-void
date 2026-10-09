import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../icons';

/** info is a plain note, done says something worked (saved, loaded, back online), error that it did not. */
export type ToastTone = 'info' | 'done' | 'error';

const TONE_ICON: Partial<Record<ToastTone, IconName>> = { done: 'check', error: 'alert' };

interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  leaving: boolean;
}

type Push = (text: string, tone?: ToastTone) => void;

const Ctx = createContext<Push | null>(null);

const SHOW_MS = 3600;
const EXIT_MS = 320;

/** Quiet notifications at the bottom centre. Calm by design — even errors are not red boxes. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback<Push>((text, tone = 'info') => {
    const id = Date.now() + Math.random();
    setItems((list) => [...list.slice(-3), { id, text, tone, leaving: false }]);
    // A long message stays long enough to be read (about 15 characters a second).
    const ms = Math.max(tone === 'error' ? SHOW_MS * 1.6 : SHOW_MS, text.length * 65);
    setTimeout(() => setItems((list) => list.map((t) => (t.id === id ? { ...t, leaving: true } : t))), ms);
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), ms + EXIT_MS);
  }, []);
  const value = useMemo(() => push, [push]);
  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="toasts" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast ${t.leaving ? 'float-out' : 'float-in'}`} data-tone={t.tone}>
            {TONE_ICON[t.tone] && <Icon name={TONE_ICON[t.tone]!} className="toast-icon" />}
            {t.text}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): Push {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useToast outside ToastProvider');
  return ctx;
}
