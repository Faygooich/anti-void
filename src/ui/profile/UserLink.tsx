import { useApp } from '../../app/App';
import { IS_PAGES } from '../../config/target';
import { useI18n } from '../../i18n';

/**
 * A player's @name as a small chip that opens their profile (plain text where there are no
 * accounts). `nested`: inside another button (a row in a list), where a button can't go.
 */
export function UserLink(props: { username: string; nested?: boolean }) {
  const app = useApp();
  const { t } = useI18n();
  if (!props.username) return null;
  if (IS_PAGES) return <span className="tiny muted mono">@{props.username}</span>;
  const open = (e: React.SyntheticEvent) => {
    // Inside a clickable row the chip is its own control.
    e.stopPropagation();
    app.openProfile(props.username);
  };
  if (props.nested) {
    return (
      <span
        role="link"
        tabIndex={0}
        className="chip user-chip mono"
        title={t('openProfile')}
        onClick={open}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open(e);
          }
        }}
      >
        @{props.username}
      </span>
    );
  }
  return (
    <button type="button" className="chip user-chip mono" title={t('openProfile')} onClick={open}>
      @{props.username}
    </button>
  );
}
