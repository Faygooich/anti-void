import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { ServerBackend } from '../../backend/ServerBackend';
import { useI18n } from '../../i18n';
import { GROUP_PHOTO_MAX, restPhotoPose, type PhotoEntry } from '../../model/groupPhoto';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';
import { CrossIcon } from '../tutorial/PenIcons';
import { loadPhoto, photoData, photoWindowOpen } from './photoStore';
import { currentWarm, dropWarm, hideWarm, onWarmChange, showWarm, warmPhoto, type WarmStage } from './photoWarm';
import { PhotoStage, type PhotoDraft } from './PhotoStage';
import './photo.css';

/** How often the others' Матии are asked for while the window is open. */
const POLL_MS = 3000;
/** A move or a pose is saved this long after the finger lets go. */
const SAVE_AFTER_MS = 500;

type Save = 'idle' | 'saving' | 'saved' | 'failed';

/** The frame's size inside the space it has: 3:2 always, as big as fits. */
function fit(w: number, h: number): { w: number; h: number } {
  const byW = { w, h: (w * 2) / 3 };
  return byW.h <= h ? byW : { w: (h * 3) / 2, h };
}

/**
 * «Групповое Фото»: the one editor of the one shared photo, opened from the home screen's circle
 * and from the badge «2027». Every holder of the badge puts one Матия of theirs on it and poses
 * her; the server keeps each player's own row, so nobody can touch anyone else's.
 */
export function GroupPhotoWindow() {
  const open = useStore(photoWindowOpen);
  if (!open) return null;
  return <PhotoWindow onClose={() => photoWindowOpen.set(false)} />;
}

function PhotoWindow(props: { onClose(): void }) {
  const app = useApp();
  const { t } = useI18n();
  const backend = useStore(app.backend);
  const server = backend instanceof ServerBackend ? backend : null;
  const character = useStore(app.character);
  const data = useStore(photoData);
  const admin = backend?.account.role === 'admin';
  const myName = backend?.account.username ?? '';

  const box = useRef<HTMLDivElement>(null);
  const mount = useRef<HTMLDivElement>(null);
  const stage = useRef<PhotoStage | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [phase, setPhase] = useState<'loading' | 'ready' | 'noScene' | 'error'>('loading');
  const [save, setSave] = useState<Save>('idle');
  const [refusal, setRefusal] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [hasMine, setHasMine] = useState(false);
  const version = useRef<number | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [reopen, setReopen] = useState(0);

  // Esc closes; the page under it does not scroll.
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [props]);

  // The frame keeps 3:2 in whatever room the window has.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize(fit(el.clientWidth, el.clientHeight)));
    ro.observe(el);
    setSize(fit(el.clientWidth, el.clientHeight));
    return () => ro.disconnect();
  }, []);

  // The photo from the server, then every few seconds what changed.
  useEffect(() => {
    if (!server) return;
    let live = true;
    void loadPhoto(server, true).catch(() => live && setPhase('error'));
    const id = setInterval(() => void loadPhoto(server).catch(() => undefined), POLL_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [server]);

  const mineOf = (entries: readonly PhotoEntry[]) => entries.find((e) => e.username === myName) ?? null;

  // The stage is kept ready in the background (photoWarm.ts); here it is only made sure of (it may not
  // be built yet when the window is opened from the badge) and followed when built anew.
  const latest = useRef(data);
  latest.current = data;
  const [warm, setWarm] = useState<WarmStage | null>(currentWarm());
  useEffect(() => onWarmChange(() => setWarm(currentWarm())), []);
  const host = character ?? data?.entries[0]?.character ?? null;
  const sceneKey = data ? (data.scene ? data.scene.takenMs : -1) : null;
  const camKey = data?.scene?.camera ? JSON.stringify(data.scene.camera) : '';
  useEffect(() => {
    if (!data || !server || !app.persistence) return;
    if (!data.scene || !host) {
      setPhase('noScene');
      return;
    }
    warmPhoto(app.persistence.assets, host, myName, admin);
    setWarm(currentWarm());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneKey, camKey, !!host, server, reopen]);

  // The stage moves into the frame; what the player has on it is put back as she left it.
  useLayoutEffect(() => {
    const el = mount.current;
    if (!warm || !el) return;
    let live = true;
    showWarm(warm, el);
    stage.current = warm.stage;
    warm.stage.onEdit = (draft) => queueSave(draft);
    const attach = () => {
      const now = latest.current;
      if (!live || !now) return;
      const mine = mineOf(now.entries);
      version.current = mine?.version ?? null;
      warm.stage.setEntries(now.entries, myName);
      if (mine) warm.stage.setMine({ character: mine.character, x: mine.x, z: mine.z, facing: mine.facing, pose: mine.pose }, now.entries);
      setHasMine(!!mine);
      setPhase('ready');
    };
    if (warm.ready) attach();
    else {
      setPhase('loading');
      warm.opened.then(attach, () => live && setPhase('error'));
    }
    return () => {
      live = false;
      if (stage.current === warm.stage) stage.current = null;
      hideWarm(warm);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [warm]);

  // The others move: their figures follow (hers stays as the player has her).
  useEffect(() => {
    const s = stage.current;
    if (!s || !data || phase !== 'ready') return;
    s.setEntries(data.entries, myName);
    const mine = mineOf(data.entries);
    if (mine && !s.draft) {
      version.current = mine.version;
      s.setMine({ character: mine.character, x: mine.x, z: mine.z, facing: mine.facing, pose: mine.pose }, data.entries);
      setHasMine(true);
    }
    if (data.frozen) s.setMine(null, data.entries);
    // the admin may have set the camera anew meanwhile (a cut room is built again for it instead)
    if (data.scene?.camera && !choosing && warm?.whole) s.fixCamera(data.scene.camera);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, phase]);

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (savedTimer.current) clearTimeout(savedTimer.current);
    },
    [],
  );

  const send = useCallback(
    async (d: PhotoDraft, retried = false): Promise<void> => {
      if (!server) return;
      setSave('saving');
      let r;
      try {
        r = await server.photoPut({ characterId: d.character.id, x: d.x, z: d.z, facing: d.facing, pose: d.pose, baseVersion: version.current });
      } catch {
        setSave('failed');
        return;
      }
      if (r.ok) {
        version.current = r.version;
        setRefusal(null);
        setSave('saved');
        if (savedTimer.current) clearTimeout(savedTimer.current);
        savedTimer.current = setTimeout(() => setSave('idle'), 1600);
        void loadPhoto(server).catch(() => undefined);
        return;
      }
      // Another tab of the same player saved first: this tab's newest move wins, on top of it.
      if (r.code === 'photo_conflict' && !retried) {
        version.current = r.version ?? null;
        return send(d, true);
      }
      setSave('failed');
      setRefusal(r.code);
      if (r.code === 'photo_full' && version.current === null) {
        stage.current?.setMine(null, photoData.get()?.entries ?? []);
        setHasMine(false);
      }
      if (r.code === 'photo_frozen' || r.code === 'photo_closed') void loadPhoto(server, true).catch(() => undefined);
    },
    [server],
  );

  const queueSave = (d: PhotoDraft) => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    const copy = { ...d, pose: { ...d.pose } };
    saveTimer.current = setTimeout(() => void send(copy), SAVE_AFTER_MS);
  };

  const place = () => {
    const s = stage.current;
    if (!s || !character) return;
    const spot = s.spotInMiddle();
    const d: PhotoDraft = { character, x: spot.x, z: spot.z, facing: 1, pose: restPhotoPose() };
    s.setMine(d, data?.entries ?? []);
    setHasMine(true);
    version.current = null;
    void send(d);
  };

  const remove = async () => {
    if (!server) return;
    try {
      await server.photoRemove();
      stage.current?.setMine(null, (data?.entries ?? []).filter((e) => e.username !== myName));
      setHasMine(false);
      version.current = null;
      void loadPhoto(server).catch(() => undefined);
    } catch {
      setSave('failed');
    }
  };

  const adminScene = async () => {
    if (!server) return;
    await server.photoTakeScene().catch(() => setRefusal('server'));
    await loadPhoto(server, true).catch(() => undefined);
  };
  const adminChoose = () => {
    setChoosing(true);
    stage.current?.fixCamera(null);
  };
  const adminKeep = async () => {
    const g = stage.current?.game;
    if (!server || !g) return;
    const cam = g.photoCameraNow();
    await server.photoSetCamera(cam).catch(() => setRefusal('server'));
    stage.current?.fixCamera(cam);
    setChoosing(false);
    await loadPhoto(server, true).catch(() => undefined);
  };

  const frozen = !!data?.frozen;
  const member = !!data?.member;
  const canEdit = member && !!data?.open && !frozen && phase === 'ready';
  const count = data?.entries.length ?? 0;
  useEffect(() => {
    warm?.layer.classList.toggle('photo-editable', canEdit);
    warm?.layer.classList.toggle('photo-pass', choosing);
  }, [warm, canEdit, choosing]);
  const message =
    phase === 'loading'
      ? t('photoLoading')
      : phase === 'noScene'
        ? t('photoNoScene')
        : phase === 'error'
          ? t('photoError')
          : null;
  const note = frozen
    ? t('photoFrozen')
    : refusal === 'photo_full' || (!hasMine && count >= GROUP_PHOTO_MAX)
      ? t('photoFull')
      : !member
        ? t('photoNotMember')
        : !character && !hasMine
          ? t('photoNoMatia')
          : hasMine
            ? t('photoHint')
            : null;

  return (
    <div className="photo-window" role="dialog" aria-modal="true" aria-label={t('photoTitle')}>
      <header className="photo-head">
        <h2 className="h3 photo-title">
          {t('photoTitle')} <span className="photo-smile">d;)</span>
        </h2>
        <span className="photo-count tiny muted">{t('photoCount', { n: String(count), max: String(GROUP_PHOTO_MAX) })}</span>
        <button type="button" className="photo-close" aria-label={t('photoClose')} onClick={props.onClose}>
          <CrossIcon size={20} />
        </button>
      </header>
      <div ref={box} className="photo-box">
        <div className="photo-frame" style={{ width: size.w, height: size.h }}>
          <div ref={mount} className="photo-mount" />
          {message && (
            <div className="photo-message">
              <span>{message}</span>
              {phase === 'error' && server && (
                <Button size="sm" onClick={() => (dropWarm(), setWarm(null), setReopen((n) => n + 1), void loadPhoto(server, true).catch(() => setPhase('error')))}>
                  {t('photoRetry')}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <footer className="photo-bar">
        <span className="photo-note tiny" aria-live="polite">
          {save === 'saving' ? t('photoSaving') : save === 'saved' ? <span className="photo-saved">✓ {t('photoSaved')}</span> : save === 'failed' ? t('photoSaveFailed') : note}
        </span>
        <span className="photo-actions">
          {canEdit && !hasMine && character && count < GROUP_PHOTO_MAX && (
            <Button variant="primary" onClick={place}>
              {t('photoPlace')}
            </Button>
          )}
          {canEdit && !hasMine && !character && (
            <Button onClick={() => (props.onClose(), app.openMatias())}>{t('photoToMatias')}</Button>
          )}
          {canEdit && hasMine && (
            <>
              <Button onClick={() => stage.current?.mirror()}>{t('photoMirror')}</Button>
              <Button onClick={() => stage.current?.resetPose()}>{t('photoResetPose')}</Button>
              <Button variant="ghost" onClick={() => void remove()}>
                {t('photoRemove')}
              </Button>
            </>
          )}
          <Button variant={hasMine ? 'primary' : 'default'} onClick={props.onClose}>
            {t('photoDone')}
          </Button>
        </span>
        {admin && !frozen && (
          <span className="photo-admin">
            <Button size="sm" onClick={() => void adminScene()}>
              {t('photoAdminScene')}
            </Button>
            {phase === 'ready' &&
              (choosing ? (
                <>
                  <span className="tiny muted">{t('photoAdminCameraHint')}</span>
                  <Button size="sm" variant="primary" onClick={() => void adminKeep()}>
                    {t('photoAdminKeep')}
                  </Button>
                </>
              ) : (
                <Button size="sm" onClick={adminChoose}>
                  {t('photoAdminCamera')}
                </Button>
              ))}
          </span>
        )}
      </footer>
    </div>
  );
}
