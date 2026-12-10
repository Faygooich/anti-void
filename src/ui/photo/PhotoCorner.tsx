import { useEffect, useRef } from 'react';
import { useApp } from '../../app/App';
import { seasonStore } from '../../app/season';
import { serverNow } from '../../app/serverClock';
import { ServerBackend } from '../../backend/ServerBackend';
import { useI18n } from '../../i18n';
import { NY2027_PHOTO } from '../../model/season';
import { useStore } from '../hooks';
import { CornerPill } from '../tutorial/CornerPill';
import { PhotoIcon } from './PhotoIcon';
import { ensureBackdrop, renderFinalPhoto } from './photoFinal';
import { loadPhoto, openGroupPhoto, photoData } from './photoStore';
import { backdropOf } from '../../model/groupPhoto';
import './photo.css';

/**
 * The home screen's third circle, right of «#?!»: «d;) Групповое Фото», for the holders of the badge
 * «2027» while the photo is open (31.12 to 4.01). From 5.01 it is gone; the photo lives in the badge.
 * The admin has it from now on (to copy the room and set the camera before 31.12), and on the
 * admin's home screen it also draws the final picture once, after the freeze.
 */
export function PhotoCorner() {
  const app = useApp();
  const { t } = useI18n();
  const backend = useStore(app.backend);
  const server = backend instanceof ServerBackend ? backend : null;
  const season = useStore(seasonStore);
  const data = useStore(photoData);
  const admin = backend?.account.role === 'admin';
  const drawing = useRef(false);
  const character = useStore(app.character);

  // Asked while it is open; on the admin's home screen at any time (before: the room and the camera; after: the final picture).
  const after = serverNow() >= NY2027_PHOTO.to;
  useEffect(() => {
    if (!server || !(season.photo || admin)) return;
    void loadPhoto(server).catch(() => undefined);
  }, [server, season.photo, admin, after]);

  // Nothing of the room runs behind the circle: the editor shows the backdrop picture (drawn once by
  // the admin's browser) with only the Матии over it. Its picture is fetched ahead, so it opens at once.
  const shownNow = !!server && !!data && !data.frozen && ((season.photo && data.member) || (admin && !after));
  const host = character ?? data?.entries[0]?.character ?? null;
  const backdrop = backdropOf(data?.scene)?.image ?? null;
  useEffect(() => {
    if (!shownNow || !backdrop || !app.persistence) return;
    void app.persistence.assets.ensure([backdrop]).catch(() => undefined);
  }, [shownNow, backdrop, app.persistence]);
  useEffect(() => {
    if (!server || !admin || !shownNow || !data || !host || !app.persistence) return;
    ensureBackdrop(server, app.persistence.assets, data, host);
  }, [server, admin, shownNow, data, host, app.persistence]);

  useEffect(() => {
    if (!server || !admin || !data?.frozen || data.finalImage || drawing.current || !app.persistence) return;
    drawing.current = true;
    void renderFinalPhoto(server, app.persistence.assets, data)
      .then(() => loadPhoto(server, true))
      .catch((err) => console.warn('[photo] the final picture was not drawn:', err))
      .finally(() => (drawing.current = false));
  }, [server, admin, data, app.persistence]);

  const shown = (season.photo && !!data?.member) || (admin && !after);
  if (!server || !data || !shown || data.frozen) return null;
  return <CornerPill className="photo-circle float-in" icon={<PhotoIcon width={22} />} label={t('photoTitle')} onClick={openGroupPhoto} />;
}
