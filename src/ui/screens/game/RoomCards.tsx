import { liveText } from '../../../game/liveText';
import { useEffect } from 'react';
import { AchievementBadge } from '../../../editor/object/AchievementsUI';
import type { GameSession } from '../../../game/GameSession';
import { useI18n } from '../../../i18n';
import type { AssetStore } from '../../../storage/AssetStore';
import { useStore } from '../../hooks';
import { Icon } from '../../icons';
import { Button } from '../../primitives/controls';
import { UserLink } from '../../profile/UserLink';
import { useLookTheme } from '../../looks/LookTheme';
import type { Achievement } from '../../../types/subspace';
import { boardWindowLook } from '../../../model/look';

/** How long an achievement's card stays at the top, ms. */
const CARD_MS = 4200;

/**
 * "Достижение!": a card at the top of the screen for the player who earned it, one at a time;
 * the next waits until this one is gone.
 */
export function AchievementCards(props: { game: GameSession; assets: AssetStore }) {
  const cards = useStore(props.game.stores.achievementCards);
  const first = cards[0];
  useEffect(() => {
    if (!first) return;
    const timer = setTimeout(() => props.game.stores.achievementCards.update((list) => list.slice(1)), CARD_MS);
    return () => clearTimeout(timer);
  }, [first, props.game]);
  if (!first) return null;
  return (
    <div className="ach-card-wrap" aria-live="polite">
      <AchievementCardView key={first.key} achievement={first.achievement} assets={props.assets} />
    </div>
  );
}

/**
 * One achievement's card, in its look (its own, or the room's, sent with it): the card is one of
 * the look's panels, as a profile's block is, the badge on another, a font for the name, the line
 * and the caption. Without a look it is the interface's own card. The profile shows the same card
 * with the day it was earned under it.
 */
export function AchievementCardView(props: { achievement: Achievement; assets: AssetStore; still?: boolean; date?: string }) {
  const { t } = useI18n();
  const a = props.achievement;
  const theme = useLookTheme(a.look, props.assets);
  const badge = <AchievementBadge assets={props.assets} achievement={a} size={52} />;
  return (
    // A new element when the look comes or goes: the drawn outline of the plain card must not stay on a panel.
    <div key={theme ? 'look' : 'plain'} {...theme?.root} className={`ach-card${theme ? ` ${theme.root.className} lt-panel` : ' card'}${props.still ? '' : ' float-in'}`} role={props.still ? undefined : 'status'}>
      {theme ? <span className="ach-plate lt-panel">{badge}</span> : badge}
      <div className="ach-card-text">
        <span className="small muted ach-card-caption">{t('achEarned')}</span>
        <strong className="h2 ach-card-name">{a.name}</strong>
        {a.description && <span className="small ach-card-desc">{a.description}</span>}
        {props.date && <span className="small muted ach-card-caption">{props.date}</span>}
      </div>
    </div>
  );
}

/**
 * A leaderboard read up close (a click on it, or E beside it): its places in a card at the bottom
 * of the screen, each @name a link to that player's profile. Esc closes.
 */
export function BoardCard(props: { game: GameSession; assets: AssetStore }) {
  const { t, lang } = useI18n();
  const { game } = props;
  const id = useStore(game.stores.board);
  const boards = useStore(game.session.client.boards);
  const found = id ? game.session.client.state.getObject(id) : undefined;
  const obj = found?.kind === 'group' ? undefined : found;
  useEffect(() => {
    if (!id) return;
    const close = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.stopPropagation();
      game.stores.board.set(null);
    };
    window.addEventListener('keydown', close, true);
    return () => window.removeEventListener('keydown', close, true);
  }, [id, game]);
  const theme = useLookTheme(obj?.board && obj.sign ? boardWindowLook(obj.sign.look) : null, props.assets);
  if (!id || !obj?.board) return null;
  const rows = boards[id] ?? [];
  const title = liveText.fill(obj.board.title || obj.board.name, obj);
  const number = (v: number | string | boolean) => (typeof v === 'number' ? v.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { maximumFractionDigits: 2 }) : String(v));
  return (
    <div className="prompt-wrap">
      {/* With a look the window is one of its panels (as a menu's is), not the plain card's paper. */}
      <div key={theme ? 'look' : 'plain'} {...theme?.root} className={`prompt-card board-card float-in${theme ? ` ${theme.root.className} lt-panel` : ' card'}`} role="dialog" aria-label={title}>
        {theme?.layers}
        <div className="row prompt-head">
          <h2 className="h2 grow prompt-title">{title}</h2>
          <Button variant="ghost" className="btn-icon" aria-label={t('close')} title={t('close')} onClick={() => game.stores.board.set(null)}>
            <Icon name="close" />
          </Button>
        </div>
        {rows.length === 0 ? (
          <p className="small muted">{t('boardEmpty')}</p>
        ) : (
          <ol className={`board-rows${theme ? ' lt-panel' : ''}`}>
            {rows.map((r, i) => (
              <li key={`${r.username}-${i}`} className="board-row">
                <span className="board-place">{i + 1}</span>
                <span className="board-who">
                  <span className="board-name">{r.name || r.username || t('deletedPlayer')}</span>
                  <UserLink username={r.username} />
                </span>
                <span className="board-value">{number(r.value)}</span>
              </li>
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
