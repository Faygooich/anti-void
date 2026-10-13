import { useEffect, useRef, useState } from 'react';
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
      <button type="button" className="btn btn-sm draw-chat-btn" aria-expanded={open} onClick={() => setOpen(!open)} title={unread ? t('drawChatUnread', { count: unread }) : t('drawChat')}>
        <Icon name="chat" /> {t('drawChat')}
        {unread > 0 && <span className="draw-chat-count">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="card draw-chat-panel float-in">
          <div className="draw-chat-log scroll" ref={log}>
            {shown.length ? shown.slice(-40).map(line) : <div className="chat-line chat-system">{t('drawChatQuiet')}</div>}
          </div>
          <input
            ref={input}
            className="input"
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
        </div>
      )}
    </div>
  );
}
