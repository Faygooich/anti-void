import { useApp } from '../../../app/App';
import { IS_PAGES } from '../../../config/target';
import type { GameSession } from '../../../game/GameSession';
import type { PlayerListItem } from '../../../game/GameStores';
import { useI18n } from '../../../i18n';
import { canManage } from '../../../types/player';
import { useStore } from '../../hooks';
import { Button } from '../../primitives/controls';
import { Dialog } from '../../primitives/Dialog';

const label = (p: PlayerListItem) => (p.username ? `@${p.username}` : p.name);
const target = (p: PlayerListItem) => ({ id: p.id, username: p.username || p.name });

/** Whether a player has anything in their menu: everyone but yourself, and yourself with an account (the profile). */
export const hasPlayerMenu = (p: PlayerListItem) => !p.isSelf || (!!p.username && !IS_PAGES);

/**
 * The rows of a player's menu: the profile, hiding their chat for yourself and, for the owner and
 * staff, muting, co-editing, showing out and banning. In the corner chips on a PC and under a row of
 * the player list on a phone on its side.
 */
export function PlayerActions(props: { game: GameSession; player: PlayerListItem; done(): void; onBan(p: PlayerListItem): void }) {
  const { t } = useI18n();
  const app = useApp();
  const { game, player: p, done } = props;
  const client = game.session.client;
  const role = useStore(client.role);
  const settings = useStore(client.settings);
  const chatMutes = useStore(game.stores.chatMutes);
  const isManager = canManage(role);
  return (
    <>
      {p.username && !IS_PAGES && (
        <Button variant="ghost" onClick={() => (app.openProfile(p.username), done())}>
          {t('profileMenuItem')}
        </Button>
      )}
      {!p.isSelf && (
        <Button variant="ghost" onClick={() => (game.stores.toggleChatMute(p.id), done())}>
          {chatMutes.has(p.id) ? t('chatUnmuteLocal') : t('chatMuteLocal')}
        </Button>
      )}
      {isManager && !p.isSelf && p.role !== 'owner' && p.role !== 'admin' && (
        <>
          <hr className="divider" />
          {settings?.mutes.some((m) => m.id === p.id) ? (
            <Button variant="ghost" onClick={() => (client.moderate('unmute', target(p)), done())}>
              {t('chatUnmuteRoom')}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => (client.moderate('mute', target(p)), done())}>
              {t('chatMuteRoom')}
            </Button>
          )}
          {p.role === 'editor' ? (
            <Button variant="ghost" onClick={() => (client.moderate('removeEditor', target(p)), done())}>
              {t('removeEditor')}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => (client.moderate('makeEditor', target(p)), done())}>
              {t('makeEditor')}
            </Button>
          )}
          <Button variant="ghost" onClick={() => (client.moderate('kick', target(p)), done())}>
            {t('kick')}
          </Button>
          <Button
            variant="ghost"
            className="btn-quiet-danger"
            onClick={() => {
              props.onBan(p);
              done();
            }}
          >
            {t('ban')}
          </Button>
        </>
      )}
    </>
  );
}

export function BanDialog(props: { game: GameSession; player: PlayerListItem | null; onClose(): void }) {
  const { t } = useI18n();
  const { player: banning, onClose } = props;
  return (
    <Dialog open={banning !== null} onClose={onClose} label={t('ban')}>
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
                props.game.session.client.moderate('ban', target(banning));
                onClose();
              }}
            >
              {t('ban')}
            </Button>
            <Button variant="ghost" onClick={onClose}>
              {t('cancel')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
