import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import type { GameSession } from '../../../game/GameSession';
import type { ChatLine } from '../../../game/GameStores';
import { useI18n } from '../../../i18n';
import { LIMITS } from '../../../model/schemas';
import { useBusy, useStore } from '../../hooks';
import { Icon } from '../../icons';
import { MentionText } from '../../links/AtLink';

/**
 * The room's chat while a guestbook drawing is open over the whole screen: a button with the
 * number of messages come since it was last opened; it opens a small panel with the latest lines
 * and a field to answer.
 */
export function DrawingChat(props: { game: GameSession }) {
  const { t } = useI18n();
  const { game } = props;
  const lines = useStore(game.stores.chat);
  const mutes = useStore(game.stores.chatMutes);
  const selfId = game.session.client.selfId;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  /** The last line seen: what came after it is new. */
  const [seen, setSeen] = useState(() => lines[lines.length - 1]?.id ?? null);
  const log = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  /** Where the panel stands on the screen: centred on the button, opening to the side with more room, never past an edge. */
  const [at, setAt] = useState<CSSProperties | null>(null);
  useLayoutEffect(() => {
    if (!open) return setAt(null);
    let raf = 0;
    const place = () => {
      const b = btn.current?.getBoundingClientRect();
      const p = panel.current;
      if (b && p) {
        const w = p.offsetWidth;
        const h = p.offsetHeight;
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const left = Math.round(Math.min(Math.max(8, b.left + b.width / 2 - w / 2), vw - w - 8));
        const up = b.top - 8 >= h || b.top > vh - b.bottom;
        const next = up ? { left, bottom: Math.round(vh - b.top + 8) } : { left, top: Math.round(b.bottom + 8) };
        setAt((old) => (old && old.left === next.left && old.top === (next as { top?: number }).top && old.bottom === (next as { bottom?: number }).bottom ? old : next));
      }
      raf = requestAnimationFrame(place);
    };
    place();
    return () => cancelAnimationFrame(raf);
  }, [open]);
  useBusy(game, 'type', open && text.trim() !== '');

  const shown = lines.filter((l) => l.kind === 'chat' && !mutes.has(l.authorId));
  const from = seen === null ? 0 : lines.findIndex((l) => l.id === seen) + 1;
  const unread = open ? 0 : lines.slice(from).filter((l) => l.kind === 'chat' && l.authorId !== selfId && !mutes.has(l.authorId)).length;

  useEffect(() => {
    if (!open) return;
    setSeen(lines[lines.length - 1]?.id ?? null);
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [open, lines]);
  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  const send = () => {
    if (text.trim()) game.sendChat(text);
    setText('');
  };
  const line = (l: ChatLine) => (
    <div key={l.id} className="chat-line">
      <strong className="matia-name">{l.name}:</strong> <MentionText text={l.text} />
    </div>
  );

  return (
    <div className="draw-chat">
      <button ref={btn} type="button" className="btn btn-sm draw-chat-btn" aria-expanded={open} onClick={() => setOpen(!open)} title={unread ? t('drawChatUnread', { count: unread }) : t('drawChat')}>
        <Icon name="chat" /> {t('drawChat')}
        {unread > 0 && <span className="draw-chat-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open &&
        createPortal(
        <div ref={panel} className="card draw-chat-panel float-in" style={at ?? { left: 0, top: 0, visibility: 'hidden' }}>
          <div className="draw-chat-log scroll" ref={log}>
            {shown.length ? shown.slice(-40).map(line) : <div className="chat-line chat-system">{t('drawChatQuiet')}</div>}
          </div>
          <label className="chat-field">
            <input
              ref={input}
              className="chat-input"
              value={text}
              maxLength={LIMITS.maxChat}
              placeholder={t('chatPlaceholder')}
              aria-label={t('chatPlaceholder')}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') send();
                if (e.key === 'Escape') {
                  // Closes the chat, not the drawing or the book.
                  e.stopPropagation();
                  setOpen(false);
                }
              }}
            />
          </label>
        </div>,
          document.body,
        )}
    </div>
  );
}

/**
 * The chat button of the game's editor, centred between the left edge and the editor's panel, or
 * between the logic window and the panel while that is open. It slides there as they come and go.
 */
export function EditorChat(props: { game: GameSession }) {
  const [x, setX] = useState<number | null>(null);
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const panel = document.querySelector('.object-panel');
      const logic = document.querySelector('.logic-window');
      const right = panel ? panel.getBoundingClientRect().left : window.innerWidth;
      const left = logic ? logic.getBoundingClientRect().right : 0;
      // Never past the screen's edge (on a phone the panel covers almost all of it).
      const half = (document.querySelector('.editor-chat')?.getBoundingClientRect().width ?? 80) / 2;
      const next = Math.round(Math.min(Math.max((left + right) / 2, half + 8), window.innerWidth - half - 8));
      setX((old) => (old === next ? old : next));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className="editor-chat" style={x === null ? { visibility: 'hidden' } : ({ ['--chat-x' as string]: `${x}px` } as CSSProperties)}>
      <DrawingChat game={props.game} />
    </div>
  );
}
