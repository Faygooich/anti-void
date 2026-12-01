import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HELP_KEYS, helpText, type HelpRef } from '../../i18n/help';
import { useI18n } from '../../i18n';
import { useStore } from '../hooks';
import { Icon } from '../icons';
import { Store } from '../../utils/emitter';

const SHOWN_KEY = 'anti-void.helpBadges';

function loadShown(): boolean {
  try {
    return localStorage.getItem(SHOWN_KEY) !== 'off';
  } catch {
    return true;
  }
}

/** Whether the help badges show at all: a player who knows the game can turn them off (in the editor's menu). */
export const helpBadgesShown = new Store<boolean>(loadShown());

export function setHelpBadgesShown(on: boolean): void {
  helpBadgesShown.set(on);
  try {
    localStorage.setItem(SHOWN_KEY, on ? 'on' : 'off');
  } catch {
    /* private mode: the choice lasts until the tab closes */
  }
}

/** Only one help card is open at a time: opening another closes the first. */
const openTip = new Store<string | null>(null);

/**
 * The card a help badge opens: a small paper card by the badge (below it, or above when there's
 * no room), over everything. A press anywhere else or Esc closes it.
 */
function InfoCard(props: { anchor: HTMLElement; id: string; title: string; text: string[]; onClose(): void }) {
  const card = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const { anchor } = props;

  useLayoutEffect(() => {
    const place = () => {
      const el = card.current;
      if (!el) return;
      const a = anchor.getBoundingClientRect();
      const c = el.getBoundingClientRect();
      const m = 8;
      const vv = window.visualViewport;
      const bottom = (vv ? vv.offsetTop + vv.height : innerHeight) - m;
      let top = a.bottom + 6;
      if (top + c.height > bottom) top = Math.max(m, a.top - 6 - c.height);
      // Starts at the badge and runs right; near the right edge it runs left instead.
      const left = Math.min(Math.max(m, a.left - 12), innerWidth - c.width - m);
      setPos({ left, top });
    };
    place();
    addEventListener('resize', place);
    addEventListener('scroll', place, true);
    return () => {
      removeEventListener('resize', place);
      removeEventListener('scroll', place, true);
    };
  }, [anchor]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (card.current?.contains(t) || anchor.contains(t)) return;
      onClose.current();
    };
    // Esc closes the card and nothing else (not the dialog or the editor's selection under it).
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      onClose.current();
      anchor.focus();
    };
    document.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key, true);
    };
  }, [anchor]);

  return createPortal(
    <div ref={card} id={props.id} role="dialog" aria-label={props.title} className="card info-card float-in" style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}>
      {props.title && <strong className="info-card-title">{props.title}</strong>}
      {props.text.flatMap((p) => p.split('\n')).map((p, i) => (
        <p key={i} className="info-card-text">
          {p}
        </p>
      ))}
    </div>,
    document.body,
  );
}

/**
 * A help badge «i»: pressed, it shows what the thing beside it is for. The text comes from
 * `i18n/help.ts`; `title` names the thing when the help entry has no title of its own.
 */
export function InfoTip(props: { id: HelpRef; title?: string; className?: string; more?: readonly string[]; /** Shown even with the «i» badges turned off in «Настройки». */ always?: boolean }) {
  const { t, lang } = useI18n();
  const uid = useId();
  const open = useStore(openTip) === uid;
  const shown = useStore(helpBadgesShown);
  const btn = useRef<HTMLButtonElement>(null);
  const lines = typeof props.id === 'string' ? null : props.id;
  const entry = lines ? { text: '' } : helpText(lang, props.id as Exclude<HelpRef, readonly unknown[]>);
  const title = entry.title ?? props.title ?? '';
  const keys = lines ?? HELP_KEYS[props.id as string] ?? [];
  const text = [entry.text, ...keys.map((k) => t(k)), ...(props.more ?? [])].filter(Boolean);

  // A badge that goes away takes its card along.
  useEffect(() => () => {
    if (openTip.get() === uid) openTip.set(null);
  }, [uid]);

  if (!shown && !props.always) return null;
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`info-tip${props.className ? ` ${props.className}` : ''}`}
        aria-expanded={open}
        aria-controls={open ? `${uid}card` : undefined}
        aria-label={title ? t('helpAbout', { what: title }) : t('help')}
        data-help={lines ? lines[0] : (props.id as string)}
        onClick={(e) => {
          // Inside a <label> a press must not also toggle or focus the field.
          e.preventDefault();
          e.stopPropagation();
          openTip.set(open ? null : uid);
        }}
      >
        <Icon name="info" />
      </button>
      {open && btn.current && <InfoCard anchor={btn.current} id={`${uid}card`} title={title} text={text} onClose={() => openTip.set(null)} />}
    </>
  );
}
