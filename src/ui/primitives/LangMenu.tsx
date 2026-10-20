import { useEffect, useRef, useState } from 'react';
import { useI18n, type Lang } from '../../i18n';
import { usePresence } from '../motion/usePresence';
import { Button } from './controls';

/** Each language is named in itself, whatever the interface speaks now. */
export const LANGS: readonly { value: Lang; name: string }[] = [
  { value: 'ru', name: 'Русский' },
  { value: 'en', name: 'English' },
];

/**
 * «Язык»: a button that opens a list of the languages. `inline` is for a menu that scrolls (the list
 * unfolds under the button instead of floating over it, where the menu would clip it).
 */
export function LangMenu(props: { inline?: boolean; ghost?: boolean }) {
  const { t, lang, setLang } = useI18n();
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  const root = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open || props.inline) return;
    const away = (e: PointerEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    addEventListener('pointerdown', away);
    addEventListener('keydown', esc);
    return () => {
      removeEventListener('pointerdown', away);
      removeEventListener('keydown', esc);
    };
  }, [open, props.inline]);
  const pick = (next: Lang) => {
    setOpen(false);
    setLang(next);
  };
  const items = LANGS.map((l) => (
    <Button key={l.value} variant="ghost" size="sm" role="menuitemradio" aria-checked={l.value === lang} onClick={() => pick(l.value)}>
      {l.name}
      {l.value === lang && <span aria-hidden> ✓</span>}
    </Button>
  ));
  if (props.inline) {
    return (
      <>
        <Button variant="ghost" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t('language')}
        </Button>
        {open && <div className="lang-inline" role="menu">{items}</div>}
      </>
    );
  }
  return (
    <span ref={root} className="nick-menu">
      <button type="button" className="link-btn" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {t('language')}
      </button>
      {presence.mounted && (
        <div className={`card menu-pop nick-menu-pop ${presence.className}`} role="menu">
          {items}
        </div>
      )}
    </span>
  );
}
