import { useState } from 'react';
import { IS_PAGES } from '../../../config/target';
import type { GameSession } from '../../../game/GameSession';
import type { PlayerListItem } from '../../../game/GameStores';
import { compactHud, phoneLand, touchUI } from '../../../game/input/touch';
import { useI18n, type MessageKey } from '../../../i18n';
import { useStore } from '../../hooks';
import { usePresence } from '../../motion/usePresence';
import { TouchHit } from '../../primitives/controls';
import { Icon } from '../../icons';
import { BanDialog, PlayerActions } from './PlayerActions';
import { tabListPinned } from './PlayerTabList';

/**
 * Who is in the subspace, with their role. Anyone can hide someone's chat for themselves; the
 * owner (and staff) can also mute them here, make them a co-editor, show them out or ban them.
 */
export function PlayersPanel(props: { game: GameSession }) {
  const { t } = useI18n();
  const { game } = props;
  const players = useStore(game.stores.players);
  const [open, setOpen] = useState<string | null>(null);
  const [banning, setBanning] = useState<PlayerListItem | null>(null);
  // A screen standing up keeps the list folded behind one chip; on its side it is open as on a PC.
  const touch = useStore(compactHud);
  const finger = useStore(touchUI);
  const [listOpen, setListOpen] = useState(false);

  const phone = useStore(phoneLand);

  const label = (p: PlayerListItem) => (p.username ? `@${p.username}` : p.name);

  // A phone on its side: one plate like «Ваша Матия», it opens the player list (with each one's menu there).
  if (phone) {
    return (
      <div className="hud-tr float-in">
        <button type="button" className="chip hud-your-matia hud-players" aria-label={t('tabListTitle')} onClick={() => tabListPinned.set(true)}>
          <Icon name="list" />
          <span className="muted">{t('touchPlayers')}:</span>
          <strong>{players.length}</strong>
          <TouchHit />
        </button>
      </div>
    );
  }

  return (
    <div className="hud-tr float-in">
      {touch ? (
        <div className="row" style={{ gap: 6 }}>
          <button type="button" className="chip" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}>
            {t('touchPlayers')} · {players.length} <span className="muted"><Icon name={listOpen ? 'chevronUp' : 'chevronDown'} /></span>
          </button>
          {/* The Tab list for phones: who is here, their signs and connection. */}
          <button type="button" className="chip" aria-label={t('tabListTitle')} title={t('tabListTitle')} onClick={() => tabListPinned.set(true)}>
            <Icon name="list" />
          </button>
        </div>
      ) : (
        <div className="row" style={{ gap: 6 }}>
          <span className="tiny muted">
            {t('playersInRoom')} · {players.length}
          </span>
          {/* No Tab key under a finger: the Tab list has its button here. */}
          {finger && (
            <button type="button" className="chip" aria-label={t('tabListTitle')} title={t('tabListTitle')} onClick={() => tabListPinned.set(true)}>
              <Icon name="list" />
            </button>
          )}
        </div>
      )}
      {(!touch || listOpen) && (
        <div className="players stagger">
          {players.map((p) => (
            <PlayerChip key={p.id} player={p} open={open === p.id} manageable={!p.isSelf || (!!p.username && !IS_PAGES)} onToggle={() => setOpen(open === p.id ? null : p.id)}>
              <span className="tiny muted" style={{ padding: '2px 10px' }}>
                {label(p)}
              </span>
              <PlayerActions game={game} player={p} done={() => setOpen(null)} onBan={setBanning} />
            </PlayerChip>
          ))}
        </div>
      )}

      <BanDialog game={game} player={banning} onClose={() => setBanning(null)} />
    </div>
  );
}

function PlayerChip(props: { player: PlayerListItem; open: boolean; manageable: boolean; onToggle(): void; children: React.ReactNode }) {
  const { t } = useI18n();
  const { player: p } = props;
  const presence = usePresence(props.open && props.manageable);
  return (
    <div style={{ position: 'relative' }}>
      <button type="button" className="chip" style={{ cursor: props.manageable ? 'pointer' : 'default' }} onClick={props.manageable ? props.onToggle : undefined} title={p.username ? `@${p.username}` : undefined}>
        <span className="dot" data-status="online" />
        <span className="matia-name">{p.name}</span>
        {p.isSelf && <span className="muted">· {t('you')}</span>}
        {p.role !== 'guest' && <span className="muted">· {t(`role_${p.role}` as MessageKey)}</span>}
        {p.hidden && <span className="muted">· {t('adminMode_hide').toLowerCase()}</span>}
      </button>
      {presence.mounted && (
        <div className={`card menu-pop menu-pop-down ${presence.className}`} style={{ width: 220 }}>
          <div className="sk-scroll menu-pop-body">{props.children}</div>
        </div>
      )}
    </div>
  );
}
