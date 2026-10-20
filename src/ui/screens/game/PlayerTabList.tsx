import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/App';
import { IS_PAGES } from '../../../config/target';
import type { GameSession } from '../../../game/GameSession';
import type { PlayerListItem } from '../../../game/GameStores';
import { isActionKey } from '../../../game/input/keybinds';
import { useI18n, type MessageKey } from '../../../i18n';
import { Store } from '../../../utils/emitter';
import { useStore } from '../../hooks';
import { Icon, type IconName } from '../../icons';
import { MatiaAvatar } from '../../MatiaAvatar';
import { tabListGuide } from '../../../tutorial/startTutorial';

/** Opened from the touch button: shown and held open until closed. */
export const tabListPinned = new Store(false);

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** Bars like Minecraft's: 5 under 150 ms, 4 under 300, 3 under 600, 2 under 1000, else 1. */
export function pingBars(ms: number | undefined): number {
  if (ms === undefined) return 0;
  return ms < 150 ? 5 : ms < 300 ? 4 : ms < 600 ? 3 : ms < 1000 ? 2 : 1;
}

const ORDER: Record<PlayerListItem['role'], number> = { owner: 0, admin: 1, editor: 2, guest: 3 };

/**
 * Who is here, like Minecraft's Tab list: held Tab shows it over the game, letting go hides it.
 * On top the subspace's name and @id; each row the Матия, the real @nick, small signs for the
 * owner, co-editors and staff, and the connection as bars. A click keeps it open and a click on
 * a row opens that player's profile; Tab again or Esc closes it.
 */
export function PlayerTabList(props: { game: GameSession }) {
  const { t } = useI18n();
  const app = useApp();
  const client = props.game.session.client;
  const players = useStore(props.game.stores.players);
  const room = useStore(client.room);
  const pings = useStore(client.pings);
  const backend = useStore(app.backend);
  const touchPinned = useStore(tabListPinned);
  // The tutorial: Церетэл is «here» too, at the bottom.
  const guide = useStore(tabListGuide);
  const [held, setHeld] = useState(false);
  const [pinned, setPinned] = useState(false);
  const pinnedRef = useRef(pinned);
  pinnedRef.current = pinned || touchPinned;
  const open = held || pinned || touchPinned;
  const close = () => {
    setHeld(false);
    setPinned(false);
    tabListPinned.set(false);
  };

  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pinnedRef.current) {
        e.stopImmediatePropagation();
        close();
        return;
      }
      if (!isActionKey(e, 'playerList') || isTyping(e.target) || e.repeat) {
        // Held: the browser must not move the focus on repeats either.
        if (isActionKey(e, 'playerList') && !isTyping(e.target)) e.preventDefault();
        return;
      }
      e.preventDefault();
      if (pinnedRef.current) close();
      else setHeld(true);
    };
    const up = (e: KeyboardEvent) => {
      if (isActionKey(e, 'playerList')) setHeld(false);
    };
    // Switching away while it is held: no keyup will come.
    const blur = () => setHeld(false);
    addEventListener('keydown', down, true);
    addEventListener('keyup', up);
    addEventListener('blur', blur);
    return () => {
      removeEventListener('keydown', down, true);
      removeEventListener('keyup', up);
      removeEventListener('blur', blur);
    };
  }, []);

  if (!open) return null;
  const selfRank = backend?.account.role === 'admin' || backend?.account.role === 'moderator' ? backend.account.role : undefined;
  const sorted = [...players].sort((a, b) => Number(b.isSelf) - Number(a.isSelf) || ORDER[a.role] - ORDER[b.role] || a.name.localeCompare(b.name));
  if (guide) sorted.push(guide);
  const openProfile = (p: PlayerListItem) => {
    if (!p.username || IS_PAGES) return;
    close();
    app.openProfile(p.username);
  };
  return (
    <div className="tab-list-wrap">
      <div className="tab-list card" role="dialog" aria-label={t('tabListTitle')} data-pinned={pinned || touchPinned || undefined} onPointerDown={() => setPinned(true)}>
        <header className="tab-list-head">
          <strong className="tab-list-room">{room.name}</strong>
          {room.handle && <span className="tiny muted mono">@{room.handle}</span>}
          <span className="grow" />
          <span className="tiny muted">{t('tabListCount', { n: sorted.length })}</span>
          {(pinned || touchPinned) && (
            <button type="button" className="tab-list-close" aria-label={t('close')} onClick={close}>
              <Icon name="close" />
            </button>
          )}
        </header>
        <ul className="tab-list-rows">
          {sorted.map((p) => {
            const rank = p.isSelf ? selfRank : p.rank;
            const signs: [IconName, MessageKey, string][] = [];
            if (rank) signs.push(['shield', rank === 'admin' ? 'rank_admin' : 'rank_moderator', rank]);
            if (p.role === 'owner') signs.push(['crown', 'rank_owner', 'owner']);
            if (p.role === 'editor') signs.push(['edit', 'rank_editor', 'editor']);
            const ms = pings[p.id];
            const bars = pingBars(ms);
            const clickable = !!p.username && !IS_PAGES;
            return (
              <li key={p.id}>
                <button type="button" className="tab-row" data-self={p.isSelf || undefined} data-guide={p === guide || undefined} disabled={!clickable} title={clickable ? t('openProfile') : undefined} onClick={() => openProfile(p)}>
                  <MatiaAvatar character={p.character} assets={app.persistence.assets} className="tab-row-avatar" />
                  <span className="tab-row-name matia-name">{p.name}</span>
                  {p.username && <span className="tab-row-nick mono">@{p.username}</span>}
                  <span className="tab-row-signs">
                    {signs.map(([icon, label, kind]) => (
                      <span key={kind} className="tab-sign" data-kind={kind} title={t(label)} aria-label={t(label)}>
                        <Icon name={icon} />
                      </span>
                    ))}
                  </span>
                  <span className="grow" />
                  <span className="tab-ping" title={ms === undefined ? t('tabPingUnknown') : t('tabPing', { ms })} aria-label={ms === undefined ? t('tabPingUnknown') : t('tabPing', { ms })}>
                    {[1, 2, 3, 4, 5].map((i) => (
                      <i key={i} data-on={i <= bars || undefined} style={{ height: `${4 + i * 2}px` }} />
                    ))}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {!(pinned || touchPinned) && <span className="tab-list-hint tiny muted">{t('tabListHint')}</span>}
      </div>
    </div>
  );
}
