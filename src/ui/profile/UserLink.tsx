import { IS_PAGES } from '../../config/target';
import { useI18n } from '../../i18n';
import { AtLink } from '../links/AtLink';

/**
 * A player's @name that opens their profile, drawn like every other @link (plain text where
 * there are no accounts). `nested`: inside another button (a row in a list), where a button can't go.
 */
export function UserLink(props: { username: string; nested?: boolean }) {
  const { t } = useI18n();
  if (!props.username) return null;
  if (IS_PAGES) return <span className="tiny muted mono">@{props.username}</span>;
  return <AtLink name={props.username} user nested={props.nested} title={t('openProfile')} />;
}
