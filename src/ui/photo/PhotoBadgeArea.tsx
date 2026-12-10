import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { ServerBackend } from '../../backend/ServerBackend';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n } from '../../i18n';
import type { BadgeData } from '../../model/badges';
import type { AssetStore } from '../../storage/AssetStore';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { PhotoIcon } from './PhotoIcon';
import { loadPhoto, openGroupPhoto, photoData } from './photoStore';
import './photo.css';

/** Whether a badge is the New Year one, whose card carries the group photo. */
export const isPhotoBadge = (d: BadgeData): boolean => d.rule.kind === 'event' && d.rule.event === 'ny2027';

/**
 * Under the badge «2027»'s description, like a donation badge's thanks: until 5.01 an empty area
 * with «d;) Групповое Фото» (the same editor as the home screen's circle), then the final photo.
 */
export function PhotoBadgeArea(props: { assets: AssetStore; onOpen(): void }) {
  const app = useApp();
  const { t } = useI18n();
  const backend = useStore(app.backend);
  const server = backend instanceof ServerBackend ? backend : null;
  const data = useStore(photoData);
  const [big, setBig] = useState(false);
  const url = useAssetUrl(props.assets, data?.finalImage ?? null);

  useEffect(() => {
    if (server) void loadPhoto(server).catch(() => undefined);
  }, [server]);

  if (!server) return null;
  if (data?.frozen) {
    if (!url)
      return (
        <div className="bcard-photo">
          <span className="tiny muted">{t('photoDeveloping')}</span>
        </div>
      );
    return (
      <>
        <div className="bcard-photo bcard-photo-done">
          <button type="button" className="bcard-photo-img" aria-label={t('photoTitle')} onClick={() => setBig(true)}>
            <img src={url} alt={t('photoTitle')} />
          </button>
        </div>
        <Dialog open={big} onClose={() => setBig(false)} label={t('photoTitle')} width={1100} phone="own">
          <img className="photo-big" src={url} alt={t('photoTitle')} />
        </Dialog>
      </>
    );
  }
  return (
    <div className="bcard-photo">
      <Button
        onClick={() => {
          props.onOpen();
          openGroupPhoto();
        }}
      >
        <PhotoIcon width={18} /> {t('photoTitle')}
      </Button>
    </div>
  );
}
