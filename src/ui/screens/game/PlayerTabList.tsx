import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../../app/App';
import { IS_PAGES } from '../../../config/target';
import type { GameSession } from '../../../game/GameSession';
import type { PlayerListItem } from '../../../game/GameStores';
import { isActionKey } from '../../../game/input/keybinds';
import { phoneLand } from '../../../game/input/touch';
import { useI18n, type MessageKey } from '../../../i18n';
import { Store } from '../../../utils/emitter';
import { useStore } from '../../hooks';
import { Icon, type IconName } from '../../icons';
import { MatiaAvatar } from '../../MatiaAvatar';
import { TouchHit } from '../../primitives/controls';
import { BanDialog, hasPlayerMenu, PlayerActions } from './PlayerActions';
import { tabListGuide } from '../../../tutorial/startTutorial';
import { Pin } from '../../badges/Pin';
import { useRoleSigns, useTabBadges } from '../../badges/roleSigns';
import { badgeName, type RoleSign } from '../../../model/badges';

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
export function PlayerTabList(props: { game: GameSession; onCode?(): void }) {
  const { t, lang } = useI18n();
  const app = useApp();
  const client = props.game.session.client;
  const players = useStore(props.game.stores.players);
  const room = useStore(client.room);
  const pings = useStore(client.pings);
  const backend = useStore(app.backend);
  const roleSigns = useRoleSigns(backend, app.persistence.assets);
  const touchPinned = useStore(tabListPinned);
  // A phone on its side: the corner's chips are gone, so a row opens that player's menu under it.
  const phone = useStore(phoneLand);
  const [menuOf, setMenuOf] = useState<string | null>(null);
  const [banning, setBanning] = useState<PlayerListItem | null>(null);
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
    setMenuOf(null);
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

  // Each player's 1-3 chosen badges: asked as players come in, and again when the list opens.
  const chosenOf = useTabBadges(backend, app.persistence.assets, players.flatMap((p) => (p.username ? [p.username] : [])), open);
  if (!open) return <BanDialog game={props.game} player={banning} onClose={() => setBanning(null)} />;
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
      <BanDialog game={props.game} player={banning} onClose={() => setBanning(null)} />
      <div className="tab-list card" role="dialog" aria-label={t('tabListTitle')} data-pinned={pinned || touchPinned || undefined} onPointerDown={() => setPinned(true)}>
        <header className="tab-list-head">
          <strong className="tab-list-room">{room.name}</strong>
          {room.handle &&
            (phone && props.onCode ? (
              <button type="button" className="tab-list-code tiny muted mono" onClick={() => (close(), props.onCode?.())}>
                @{room.handle}
                <TouchHit />
              </button>
            ) : (
              <span className="tiny muted mono">@{room.handle}</span>
            ))}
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
            const signs: [IconName, MessageKey, RoleSign][] = [];
            if (rank) signs.push(['shield', rank === 'admin' ? 'rank_admin' : 'rank_moderator', rank]);
            if (p.role === 'owner') signs.push(['crown', 'rank_owner', 'owner']);
            if (p.role === 'editor') signs.push(['edit', 'rank_editor', 'editor']);
            const ms = pings[p.id];
            const bars = pingBars(ms);
            const clickable = phone ? p !== guide && hasPlayerMenu(p) : !!p.username && !IS_PAGES;
            return (
              <li key={p.id}>
                <button type="button" className="tab-row" data-self={p.isSelf || undefined} data-guide={p === guide || undefined} disabled={!clickable} title={clickable && !phone ? t('openProfile') : undefined} aria-expanded={phone && clickable ? menuOf === p.id : undefined} onClick={() => (phone ? setMenuOf(menuOf === p.id ? null : p.id) : openProfile(p))}>
                  <MatiaAvatar character={p.character} assets={app.persistence.assets} className="tab-row-avatar" />
                  <span className="tab-row-name matia-name">{p.name}</span>
                  {p.username && <span className="tab-row-nick mono">@{p.username}</span>}
                  <span className="tab-row-signs">
                    {signs.map(([icon, label, kind]) => {
                      // The admin's pin for the role, when there is one; the plain sign until it loads.
                      const pin = roleSigns?.[kind];
                      return (
                        <span key={kind} className="tab-sign" data-kind={kind} data-pin={pin ? '' : undefined} title={t(label)} aria-label={t(label)}>
                          {pin ? <Pin data={pin.data} assets={app.persistence.assets} size={22} still /> : <Icon name={icon} />}
                        </span>
                      );
                    })}
                    {p.username &&
                      chosenOf(p.username).map((b, i) => (
                        <span key={b.id} className="tab-sign" data-pin="" data-chosen={i === 0 || undefined} title={badgeName(b.data, lang)} aria-label={badgeName(b.data, lang)}>
                          <Pin data={b.data} assets={app.persistence.assets} size={22} still />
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
                {phone && menuOf === p.id && (
                  <div className="tab-row-menu">
                    <PlayerActions game={props.game} player={p} done={close} onBan={setBanning} />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        {!(pinned || touchPinned) && <span className="tab-list-hint tiny muted">{t('tabListHint')}</span>}
      </div>
    </div>
  );
}
