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
import { renderFinalPhoto } from './photoFinal';
import { loadPhoto, openGroupPhoto, photoData } from './photoStore';
import { dropWarm, warmPhoto } from './photoWarm';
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

  // The room is made ready behind the circle, so the window opens at once with every picture in it.
  const shownNow = !!server && !!data && !data.frozen && ((season.photo && data.member) || (admin && !after));
  const host = character ?? data?.entries[0]?.character ?? null;
  useEffect(() => {
    if (!server || !app.persistence || !shownNow) return;
    warmPhoto(app.persistence.assets, host, server.account.username, admin);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server, shownNow, data?.scene?.takenMs, JSON.stringify(data?.scene?.camera ?? null), !!host, admin]);
  useEffect(() => () => dropWarm(), []);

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
