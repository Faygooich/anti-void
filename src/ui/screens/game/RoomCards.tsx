import { useEffect } from 'react';
import { AchievementBadge } from '../../../editor/object/AchievementsUI';
import type { GameSession } from '../../../game/GameSession';
import { useI18n } from '../../../i18n';
import type { AssetStore } from '../../../storage/AssetStore';
import { useStore } from '../../hooks';
import { Icon } from '../../icons';
import { Button } from '../../primitives/controls';
import { UserLink } from '../../profile/UserLink';

/** How long an achievement's card stays at the top, ms. */
const CARD_MS = 4200;

/**
 * "Достижение!": a card at the top of the screen for the player who earned it, one at a time;
 * the next waits until this one is gone.
 */
export function AchievementCards(props: { game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const cards = useStore(props.game.stores.achievementCards);
  const first = cards[0];
  useEffect(() => {
    if (!first) return;
    const timer = setTimeout(() => props.game.stores.achievementCards.update((list) => list.slice(1)), CARD_MS);
    return () => clearTimeout(timer);
  }, [first, props.game]);
  if (!first) return null;
  const a = first.achievement;
  return (
    <div className="ach-card-wrap" aria-live="polite">
      <div key={first.key} className="ach-card card float-in" role="status">
        <AchievementBadge assets={props.assets} achievement={a} size={52} />
        <div className="ach-card-text">
          <span className="small muted">{t('achEarned')}</span>
          <strong className="h2 ach-card-name">{a.name}</strong>
          {a.description && <span className="small ach-card-desc">{a.description}</span>}
        </div>
      </div>
    </div>
  );
}

/**
 * A leaderboard read up close (a click on it, or E beside it): its places in a card at the bottom
 * of the screen, each @name a link to that player's profile. Esc closes.
 */
export function BoardCard(props: { game: GameSession }) {
  const { t, lang } = useI18n();
  const { game } = props;
  const id = useStore(game.stores.board);
  const boards = useStore(game.session.client.boards);
  const obj = id ? game.session.client.state.getObject(id) : undefined;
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
  if (!id || !obj?.board) return null;
  const rows = boards[id] ?? [];
  const number = (v: number | string | boolean) => (typeof v === 'number' ? v.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { maximumFractionDigits: 2 }) : String(v));
  return (
    <div className="prompt-wrap">
      <div className="prompt-card board-card card float-in" role="dialog" aria-label={obj.board.title || obj.board.name}>
        <div className="row prompt-head">
          <h2 className="h2 grow prompt-title">{obj.board.title || obj.board.name}</h2>
          <Button variant="ghost" className="btn-icon" aria-label={t('close')} title={t('close')} onClick={() => game.stores.board.set(null)}>
            <Icon name="close" />
          </Button>
        </div>
        {rows.length === 0 ? (
          <p className="small muted">{t('boardEmpty')}</p>
        ) : (
          <ol className="board-rows">
            {rows.map((r, i) => (
              <li key={`${r.username}-${i}`} className="board-row">
                <span className="board-place">{i + 1}</span>
                <span className="board-who">
                  <span className="board-name">{r.name}</span>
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
