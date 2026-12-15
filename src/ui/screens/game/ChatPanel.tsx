import { leftText } from '../../timeLeft';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/App';
import { hideTrackNames } from '../../../app/hideTrackNames';
import { IS_PAGES } from '../../../config/target';
import type { GameSession } from '../../../game/GameSession';
import type { ChatLine } from '../../../game/GameStores';
import { isActionKey, keybinds, primaryLabel } from '../../../game/input/keybinds';
import { compactHud, phoneLand, touchUI } from '../../../game/input/touch';
import { Icon } from '../../icons';
import { useI18n, type MessageKey } from '../../../i18n';
import { LIMITS } from '../../../model/schemas';
import { chatContrast } from '../../chatContrast';
import { useBusy, useStore } from '../../hooks';
import { MentionText } from '../../links/AtLink';
import { Button } from '../../primitives/controls';
import { ReportFlag } from '../../report/ReportDialog';
import { ChatDown, countText, useChatPlace } from './chatPlace';

/** The window goes quiet this long after the last line when you're not typing. */
const QUIET_MS = 8000;

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/**
 * Roblox-style chat: a translucent log in the corner that fades when nothing happens, `/` to
 * type, Enter to send, Esc to leave. Only what is said while you're here — nothing is stored.
 */
export function ChatPanel(props: { game: GameSession; enabled: boolean }) {
  const { t, lang } = useI18n();
  const app = useApp();
  const { game } = props;
  const lines = useStore(game.stores.chat);
  const mutes = useStore(game.stores.chatMutes);
  const touch = useStore(touchUI);
  const compact = useStore(compactHud);
  const contrast = useStore(chatContrast);
  const hideTracks = useStore(hideTrackNames);
  const binds = useStore(keybinds);
  const backend = useStore(app.backend);
  const roomId = useStore(game.session.client.room).id;
  const chatKey = primaryLabel('chat', lang, binds);
  const [open, setOpen] = useState(false);
  const phone = useStore(phoneLand);
  const [text, setText] = useState('');
  const [quiet, setQuiet] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const selfId = game.session.client.selfId;
  // Scrolled up, the log stays where it was left; on a phone the folded card shows the latest meanwhile.
  const viewing = !phone || open;
  const place = useChatPlace({
    lines,
    viewing,
    feed: true,
    keep: game.stores.chat,
    shows: (l) => (l.kind === 'system' ? !(hideTracks && l.system === 'music') : !mutes.has(l.authorId)),
    counts: (l) => l.kind === 'chat' && l.authorId !== selfId,
  });
  const reading = viewing && place.away;
  // Something typed and not sent yet: the Матия is seen typing.
  useBusy(game, 'type', open && text.trim() !== '');

  // "/" (or its new key) opens the chat from anywhere in the game.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActionKey(e, 'chat') || isTyping(e.target) || !props.enabled) return;
      e.preventDefault();
      setOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.enabled]);

  // On a phone the card opens to be read: the keyboard comes up when the field is tapped.
  useEffect(() => {
    if (open && !phone) input.current?.focus();
  }, [open, phone]);

  // With the phone's keyboard up the same narrow card keeps above it: how much of the page is covered.
  const [typing, setTyping] = useState(false);
  const [covered, setCovered] = useState({ top: 0, bottom: 0 });
  const keyboard = phone && open && typing;
  useEffect(() => {
    const vv = window.visualViewport;
    if (!keyboard || !vv) return;
    const fit = () => {
      setCovered({ top: Math.round(vv.offsetTop), bottom: Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop)) });
    };
    fit();
    vv.addEventListener('resize', fit);
    vv.addEventListener('scroll', fit);
    return () => {
      vv.removeEventListener('resize', fit);
      vv.removeEventListener('scroll', fit);
      setCovered({ top: 0, bottom: 0 });
    };
  }, [keyboard]);

  useEffect(() => {
    setQuiet(false);
    if (open) return;
    const timer = setTimeout(() => setQuiet(true), QUIET_MS);
    return () => clearTimeout(timer);
  }, [lines, open, reading]);
  // A folded card scrolled by a finger goes back to the latest before it melts.
  const { settle } = place;
  useEffect(() => {
    if (quiet && !viewing) settle();
  }, [quiet, viewing, settle]);

  const close = () => {
    setOpen(false);
    setTyping(false);
    setText('');
    input.current?.blur();
  };

  const send = () => {
    if (text.trim()) {
      game.sendChat(text);
      // What you say yourself is at the end: the log goes down to it.
      place.toEnd(false);
    }
    // On a phone the card stays for the answer; «Чат» closes it.
    if (phone) setText('');
    else close();
  };

  /** The admin's notes name a mode by its name, and a command by its line from /help. */
  const systemWho = (l: ChatLine) =>
    l.system === 'adminOn' || l.system === 'adminOff' ? t(`adminMode_${l.text}` as MessageKey) : l.system === 'staffMuted' ? leftText(Number(l.title) - Date.now(), t) : l.text;
  const adminHelp = (l: ChatLine) =>
    l.system === 'adminHelp' || l.system === 'adminUsage'
      ? t(`adminHelp_${l.text}` as MessageKey, {
          up: primaryLabel('jump', lang, binds) ?? '-',
          down: primaryLabel('flyDown', lang, binds) ?? '-',
        })
      : '';

  const render = (l: ChatLine) => {
    if (l.kind === 'system') {
      if (hideTracks && l.system === 'music') return null;
      return (
        <div key={l.id} data-line={l.id} className="chat-line chat-system">
          {t(`chatSystem_${l.system}` as MessageKey, {
            who: systemWho(l),
            track: l.text,
            desc: adminHelp(l),
            title: l.title ?? '',
          })}
        </div>
      );
    }
    if (mutes.has(l.authorId)) return null;
    return (
      <div key={l.id} data-line={l.id} className="chat-line">
        {l.username && !IS_PAGES ? (
          <button type="button" className="chat-name matia-name" title={`@${l.username}`} onClick={() => app.openProfile(l.username)}>
            {l.name}:
          </button>
        ) : (
          <strong className="matia-name" title={l.username ? `@${l.username}` : undefined}>
            {l.name}:
          </strong>
        )}{' '}
        <MentionText text={l.text} />
        {/* A complaint goes to the staff, so only with an account on a server, and not about your own words. */}
        {!IS_PAGES && backend && l.username && l.authorId !== backend.account.id && (
          <ReportFlag
            className="chat-flag"
            ask={{
              ref: {
                kind: 'chat',
                authorId: l.authorId,
                text: l.text.slice(0, 400),
                room: roomId || null,
              },
              name: l.username,
            }}
          />
        )}
      </div>
    );
  };

  const field = (
    <label className="chat-field">
      <input
        ref={input}
        className="chat-input"
        value={text}
        maxLength={LIMITS.maxChat}
        placeholder={t(phone ? 'chatPlaceholderShort' : 'chatPlaceholder')}
        aria-label={t(phone ? 'chatPlaceholderShort' : 'chatPlaceholder')}
        onChange={(e) => setText(e.target.value)}
        onFocus={() => setTyping(true)}
        onBlur={() => {
          setTyping(false);
          if (!phone && !text) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') send();
          if (e.key === 'Escape') close();
          e.stopPropagation();
        }}
      />
    </label>
  );

  const plate = (
    <div className="chat-plate">
      <div className="chat-log scroll" ref={place.ref}>
        {lines.length === 0 ? (
          <div className="chat-line chat-system">{props.enabled ? (touch ? t('chatHintTouch') : t('chatHint', { key: chatKey ?? '-' })) : t('chatDisabled')}</div>
        ) : (
          lines.map(render)
        )}
      </div>
      {reading && place.more && <ChatDown unread={place.unread} onClick={() => place.toEnd(true)} />}
      {/* On a phone on its side the field lives inside the card, with a button to send. */}
      {phone && open && (
        <>
          {field}
          {/* The press keeps the field's focus, so the keyboard stays up. */}
          <Button variant="primary" size="sm" className="btn-icon chat-send" aria-label={t('chatSend')} onPointerDown={(e) => e.preventDefault()} onClick={send}>
            <Icon name="up" />
          </Button>
        </>
      )}
    </div>
  );

  return (
    <div
      className="chat"
      data-quiet={quiet && !open && !reading}
      data-open={(phone && open) || undefined}
      data-typing={keyboard || undefined}
      style={{ ['--chat-contrast' as string]: String(contrast), ['--kb-top' as string]: `${covered.top}px`, ['--kb-bottom' as string]: `${covered.bottom}px` }}
      onMouseEnter={() => setQuiet(false)}
      onPointerDown={() => setQuiet(false)}
    >
      {plate}
      {phone ? (
        // One button that opens and closes the card, as plain as «Эмоции».
        props.enabled && (
          <Button variant="ghost" className="chat-open" aria-expanded={open} onPointerDown={(e) => e.preventDefault()} onClick={() => (open ? close() : setOpen(true))}>
            <Icon name="chat" /> {t('chat')}
            {!open && place.away && place.unread > 0 && <span className="chat-count">{countText(place.unread)}</span>}
          </Button>
        )
      ) : open ? (
        field
      ) : (
        props.enabled && (
          // Standing up, with no key to show, the word alone needs a plate to read as a button up top.
          <button type="button" className={compact ? 'chat-open chip' : 'chat-open tiny'} title={chatKey ? `${t('chatOpen')} (${chatKey})` : undefined} onClick={() => setOpen(true)}>
            <Icon name="chat" /> {t('chatOpen')}
          </button>
        )
      )}
    </div>
  );
}
