import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/App';
import { isActionKey } from '../../../game/input/keybinds';
import { compactHud } from '../../../game/input/touch';
import { useI18n } from '../../../i18n';
import { temperamentName } from '../../../model/profiles';
import type { CharacterData } from '../../../types/character';
import { useStore } from '../../hooks';
import { Icon } from '../../icons';
import { MatiaAvatar } from '../../MatiaAvatar';
import { usePresence } from '../../motion/usePresence';
import { Button } from '../../primitives/controls';

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/**
 * «Ваша Матия: [аватар] Имя ›» over the game: it opens the player's Матии (M opens it too), and
 * one of them is put on at once, with «Перерисовка». Under the list: edit this one, or make a new
 * one, and come back into the same subspace.
 */
export function MatiaSwitch(props: { fallback: CharacterData }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const list = useStore(app.matias);
  const current = useStore(app.character) ?? props.fallback;
  const touch = useStore(compactHud);
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  const box = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  /** Opened from the keyboard: the current Матия takes the focus, so the arrows walk the list. */
  const byKey = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (open && e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (!isActionKey(e, 'switchMatia') || isTyping(e.target) || e.repeat) return;
      e.preventDefault();
      byKey.current = true;
      setOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  // A click anywhere else closes it.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [open]);

  useEffect(() => {
    if (!open || !byKey.current) return;
    byKey.current = false;
    const rows = listRef.current?.querySelectorAll<HTMLButtonElement>('.matia-switch-row');
    const at = [...(rows ?? [])].find((r) => r.getAttribute('aria-pressed') === 'true') ?? rows?.[0];
    at?.focus();
  }, [open]);

  const walk = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    e.stopPropagation();
    const rows = [...(listRef.current?.querySelectorAll<HTMLButtonElement>('.matia-switch-row') ?? [])];
    const i = rows.indexOf(document.activeElement as HTMLButtonElement);
    rows[(i + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length]?.focus();
  };

  const choose = (id: string) => {
    setOpen(false);
    void app.switchMatia(id);
  };

  return (
    <div ref={box} style={{ position: 'relative' }}>
      <button type="button" className="chip hud-your-matia" aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(!open)}>
        {!touch && <span className="muted">{t('yourMatia')}:</span>}
        <MatiaAvatar character={current} assets={app.persistence.assets} className="hud-matia-avatar" />
        <strong className="matia-name" style={{ fontWeight: 500 }}>
          {current.name}
        </strong>
        <span className="muted">
          <Icon name="chevron" size={12} className="subs-pick-chev" />
        </span>
      </button>
      {presence.mounted && (
        <div className={`card menu-pop menu-pop-down matia-switch-pop ${presence.className}`}>
          <div className="sk-scroll menu-pop-body" ref={listRef} onKeyDown={walk}>
            {/* Rows like «Мои Матии»: the one she is now is the chosen (lavender) one. */}
            {list.map((m) => (
              <button key={m.id} type="button" className="world-row matia-switch-row" aria-pressed={m.id === current.id} onClick={() => (m.id === current.id ? setOpen(false) : choose(m.id))}>
                <MatiaAvatar character={m} assets={app.persistence.assets} className="matia-switch-avatar" />
                <span className="matia-switch-text">
                  <span className="matia-name ellipsis">{m.name}</span>
                  <span className="tiny muted ellipsis">{temperamentName(m, lang)}</span>
                </span>
              </button>
            ))}
            <hr className="divider" />
            <Button variant="ghost" onClick={() => app.editMatiaFromGame(current.id)}>
              {t('matiaSwitchEdit')}
            </Button>
            <Button variant="ghost" onClick={() => app.editMatiaFromGame(null)}>
              {t('matiaSwitchNew')}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
