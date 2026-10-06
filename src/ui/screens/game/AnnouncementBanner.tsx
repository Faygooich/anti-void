import { useEffect, useRef, useState } from 'react';
import type { GameSession } from '../../../game/GameSession';
import type { Announcement } from '../../../network/protocol';
import { useI18n } from '../../../i18n';
import { useStore } from '../../hooks';
import { usePresence } from '../../motion/usePresence';
import { MentionText } from '../../links/AtLink';
import { UserLink } from '../../profile/UserLink';

/** Long enough to read it twice: a base plus a little per letter, never forever. */
const shownFor = (text: string) => Math.min(15_000, 6000 + text.length * 60);

/**
 * The admin's /say and /sayall: a banner at the top of the game, over everything, that goes
 * away by itself (a click puts it away sooner). It stays in the chat too.
 */
export function AnnouncementBanner(props: { game: GameSession }) {
  const { t } = useI18n();
  const latest = useStore(props.game.stores.announcement);
  const [shown, setShown] = useState<Announcement | null>(null);
  const last = useRef<Announcement | null>(null);
  const open = shown !== null && shown === latest;
  const presence = usePresence(open);

  useEffect(() => {
    if (!latest) return;
    setShown(latest);
    last.current = latest;
    const timer = setTimeout(() => setShown(null), shownFor(latest.text));
    return () => clearTimeout(timer);
  }, [latest]);

  const a = shown ?? last.current;
  if (!presence.mounted || !a) return null;
  return (
    <div className="announce-wrap" role="status" aria-live="polite">
      <button type="button" className={`announce card ${presence.className}`} key={a.id} onClick={() => setShown(null)}>
        <span className="tiny muted">
          {t(a.all ? 'announceAll' : 'announceRoom')} · {a.from.username ? <UserLink username={a.from.username} nested /> : a.from.name}
        </span>
        <span className="announce-text"><MentionText text={a.text} nested /></span>
      </button>
    </div>
  );
}
