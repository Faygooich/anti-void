import { useState } from 'react';
import { useApp } from '../../../app/App';
import { IS_PAGES } from '../../../config/target';
import type { GameSession } from '../../../game/GameSession';
import type { PlayerListItem } from '../../../game/GameStores';
import { compactHud, touchUI } from '../../../game/input/touch';
import { useI18n, type MessageKey } from '../../../i18n';
import { canManage } from '../../../types/player';
import { useStore } from '../../hooks';
import { usePresence } from '../../motion/usePresence';
import { Button } from '../../primitives/controls';
import { Dialog } from '../../primitives/Dialog';
import { Icon } from '../../icons';
import { tabListPinned } from './PlayerTabList';

/**
 * Who is in the subspace, with their role. Anyone can hide someone's chat for themselves; the
 * owner (and staff) can also mute them here, make them a co-editor, show them out or ban them.
 */
export function PlayersPanel(props: { game: GameSession }) {
  const { t } = useI18n();
  const app = useApp();
  const { game } = props;
  const client = game.session.client;
  const players = useStore(game.stores.players);
  const role = useStore(client.role);
  const settings = useStore(client.settings);
  const chatMutes = useStore(game.stores.chatMutes);
  const [open, setOpen] = useState<string | null>(null);
  const [banning, setBanning] = useState<PlayerListItem | null>(null);
  const isManager = canManage(role);
  // A screen standing up keeps the list folded behind one chip; on its side it is open as on a PC.
  const touch = useStore(compactHud);
  const finger = useStore(touchUI);
  const [listOpen, setListOpen] = useState(false);

  const label = (p: PlayerListItem) => (p.username ? `@${p.username}` : p.name);
  const target = (p: PlayerListItem) => ({ id: p.id, username: p.username || p.name });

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
              {p.username && !IS_PAGES && (
                <Button variant="ghost" onClick={() => (app.openProfile(p.username), setOpen(null))}>
                  {t('profileMenuItem')}
                </Button>
              )}
              {!p.isSelf && (
                <Button variant="ghost" onClick={() => (game.stores.toggleChatMute(p.id), setOpen(null))}>
                  {chatMutes.has(p.id) ? t('chatUnmuteLocal') : t('chatMuteLocal')}
                </Button>
              )}
              {isManager && !p.isSelf && p.role !== 'owner' && p.role !== 'admin' && (
                <>
                  <hr className="divider" />
                  {settings?.mutes.some((m) => m.id === p.id) ? (
                    <Button variant="ghost" onClick={() => (client.moderate('unmute', target(p)), setOpen(null))}>
                      {t('chatUnmuteRoom')}
                    </Button>
                  ) : (
                    <Button variant="ghost" onClick={() => (client.moderate('mute', target(p)), setOpen(null))}>
                      {t('chatMuteRoom')}
                    </Button>
                  )}
                  {p.role === 'editor' ? (
                    <Button variant="ghost" onClick={() => (client.moderate('removeEditor', target(p)), setOpen(null))}>
                      {t('removeEditor')}
                    </Button>
                  ) : (
                    <Button variant="ghost" onClick={() => (client.moderate('makeEditor', target(p)), setOpen(null))}>
                      {t('makeEditor')}
                    </Button>
                  )}
                  <Button variant="ghost" onClick={() => (client.moderate('kick', target(p)), setOpen(null))}>
                    {t('kick')}
                  </Button>
                  <Button
                    variant="ghost"
                    className="btn-quiet-danger"
                    onClick={() => {
                      setBanning(p);
                      setOpen(null);
                    }}
                  >
                    {t('ban')}
                  </Button>
                </>
              )}
            </PlayerChip>
          ))}
        </div>
      )}

      <Dialog open={banning !== null} onClose={() => setBanning(null)} label={t('ban')}>
        {banning && (
          <div className="stack">
            <h2 className="h2">{t('banTitle', { name: label(banning) })}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {t('banText')}
            </p>
            <div className="row-wrap">
              <Button
                className="btn-quiet-danger"
                onClick={() => {
                  client.moderate('ban', target(banning));
                  setBanning(null);
                }}
              >
                {t('ban')}
              </Button>
              <Button variant="ghost" onClick={() => setBanning(null)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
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
