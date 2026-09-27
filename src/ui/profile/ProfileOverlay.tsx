import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';

/** A player's profile: a big window over whatever is on screen (the room under it keeps going). */
export function ProfileOverlay() {
  const app = useApp();
  const { t } = useI18n();
  const profile = useStore(app.profile);
  return (
    <Dialog open={!!profile} onClose={() => app.closeProfile()} label={t('profileTitle')} width={880}>
      {profile && (
        <div className="stack">
          <h2 className="h2">@{profile.username}</h2>
          <span className="muted">{t('profileSoon')}</span>
          <div className="row-wrap">
            <Button variant="ghost" onClick={() => app.closeProfile()}>
              {t('close')}
            </Button>
          </div>
        </div>
      )}
    </Dialog>
  );
}
