import { useEffect, useRef, useState } from 'react';
import type { GameSession } from '../../../game/GameSession';
import { GIF_HEIGHTS, GIF_SECONDS, SHOT_SCALES, type GifHeight, type ShotFormat, type ShotScale } from '../../../game/screenshot';
import { useApp } from '../../../app/App';
import { useI18n } from '../../../i18n';
import { downloadBlob, safeFileName } from '../../../utils/download';
import { Store } from '../../../utils/emitter';
import { useStore } from '../../hooks';
import { Button, Segmented, Slider, Toggle } from '../../primitives/controls';
import { InfoTip } from '../../primitives/InfoTip';
import { Dialog } from '../../primitives/Dialog';

/** The menu opens the dialog through this; it lives above the HUD so hiding the interface keeps a recording going. */
export const screenshotOpen = new Store(false);

type Kind = 'photo' | 'gif';

interface Settings {
  kind: Kind;
  scale: ShotScale;
  format: ShotFormat;
  gifHeight: GifHeight;
  gifSeconds: number;
  labels: boolean;
  hideMatias: boolean;
  /** «Размытие», 0..1. */
  blur: number;
}

const SETTINGS_KEY = 'anti-void.screenshot';
const DEFAULTS: Settings = { kind: 'photo', scale: 2, format: 'png', gifHeight: 480, gifSeconds: 4, labels: true, hideMatias: false, blur: 0 };

function loadSettings(): Settings {
  try {
    const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') as Partial<Settings>;
    const seconds = Number(s.gifSeconds);
    return {
      kind: s.kind === 'gif' ? 'gif' : 'photo',
      scale: SHOT_SCALES.includes(s.scale as ShotScale) ? (s.scale as ShotScale) : DEFAULTS.scale,
      format: s.format === 'jpeg' ? 'jpeg' : 'png',
      gifHeight: GIF_HEIGHTS.includes(s.gifHeight as GifHeight) ? (s.gifHeight as GifHeight) : DEFAULTS.gifHeight,
      gifSeconds: Number.isFinite(seconds) ? Math.min(GIF_SECONDS.max, Math.max(GIF_SECONDS.min, Math.round(seconds))) : DEFAULTS.gifSeconds,
      labels: typeof s.labels === 'boolean' ? s.labels : DEFAULTS.labels,
      hideMatias: typeof s.hideMatias === 'boolean' ? s.hideMatias : DEFAULTS.hideMatias,
      blur: typeof s.blur === 'number' && Number.isFinite(s.blur) ? Math.min(1, Math.max(0, s.blur)) : DEFAULTS.blur,
    };
  } catch {
    return DEFAULTS;
  }
}

function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* not critical */
  }
}

function stamp(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

interface Shot {
  file: File;
  url: string;
}

/** What the dialog is doing: choosing, drawing a picture, recording a GIF, or encoding one. */
type Phase = { kind: 'idle' } | { kind: 'busy' } | { kind: 'recording'; seconds: number } | { kind: 'encoding' };

/**
 * "Take a screenshot": a picture drawn again on this device at the chosen sharpness (so a phone
 * gets a crisp picture, not a copy of its screen), or a GIF of 1–10 seconds recorded while you
 * play; then a preview with Download and Share. Nothing is uploaded anywhere.
 */
export function ScreenshotDialog(props: { game: GameSession; roomName: string; canCover?: boolean }) {
  const { t } = useI18n();
  const app = useApp();
  const { game } = props;
  const open = useStore(screenshotOpen);
  const [settings, setSettings] = useState(loadSettings);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const [failed, setFailed] = useState(false);
  const [shot, setShot] = useState<Shot | null>(null);
  const recording = useRef<{ stop(): void } | null>(null);

  useEffect(() => () => (shot ? URL.revokeObjectURL(shot.url) : undefined), [shot]);
  // Leaving the room mid-recording: the worker still gets its "finish" and shuts down.
  useEffect(() => () => recording.current?.stop(), []);

  const close = () => {
    screenshotOpen.set(false);
    setShot(null);
    setFailed(false);
  };

  const change = (patch: Partial<Settings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveSettings(next);
  };

  const deliver = (blob: Blob, ext: string) => {
    const file = new File([blob], `${safeFileName(props.roomName, 'Anti-void')} ${stamp(new Date())}.${ext}`, { type: blob.type });
    setShot({ file, url: URL.createObjectURL(blob) });
    setPhase({ kind: 'idle' });
    screenshotOpen.set(true);
  };
  const fail = () => {
    setFailed(true);
    setPhase({ kind: 'idle' });
    screenshotOpen.set(true);
  };

  const takePhoto = () => {
    setPhase({ kind: 'busy' });
    setFailed(false);
    // A beat for "Taking…" to paint: a big picture holds the page for a moment.
    setTimeout(() => {
      game
        .screenshot({ scale: settings.scale, format: settings.format, labels: settings.labels, hideMatias: settings.hideMatias, blur: settings.blur })
        .then((blob) => deliver(blob, settings.format === 'jpeg' ? 'jpg' : 'png'))
        .catch(fail);
    }, 50);
  };

  /** This view, with these settings (names, Матии), becomes the subspace's cover. */
  const makeCover = async () => {
    setPhase({ kind: 'busy' });
    try {
      await app.snapshotRoomCover({ labels: settings.labels, hideMatias: settings.hideMatias });
      screenshotOpen.set(false);
    } finally {
      setPhase({ kind: 'idle' });
    }
  };

  const recordGif = () => {
    setFailed(false);
    screenshotOpen.set(false);
    setPhase({ kind: 'recording', seconds: 0 });
    let shown = -1;
    try {
      const rec = game.recordGif({ height: settings.gifHeight, seconds: settings.gifSeconds, labels: settings.labels, hideMatias: settings.hideMatias, blur: settings.blur }, (s) => {
        const tenth = Math.floor(s * 10);
        if (tenth === shown) return;
        shown = tenth;
        setPhase((p) => (p.kind === 'recording' ? { kind: 'recording', seconds: s } : p));
        if (s >= settings.gifSeconds) setPhase({ kind: 'encoding' });
      });
      recording.current = rec;
      rec.done
        .then((blob) => deliver(blob, 'gif'))
        .catch(fail)
        .finally(() => (recording.current = null));
    } catch {
      fail();
    }
  };

  const stopGif = () => {
    setPhase({ kind: 'encoding' });
    recording.current?.stop();
  };

  const canShare = !!shot && typeof navigator.canShare === 'function' && navigator.canShare({ files: [shot.file] });
  const share = () => {
    if (shot) void navigator.share({ files: [shot.file] }).catch(() => undefined);
  };

  const busy = phase.kind !== 'idle';
  const size = settings.kind === 'photo' ? game.screenshotSize(settings.scale) : { ...game.gifSize(settings.gifHeight), limited: false };

  return (
    <>
      {(phase.kind === 'recording' || phase.kind === 'encoding') && (
        <div className="rec-pill float-in" role="status">
          <span className="rec-dot" data-on={phase.kind === 'recording'} aria-hidden />
          <span className="small">{phase.kind === 'recording' ? t('gifRecording', { s: phase.seconds.toFixed(1), n: settings.gifSeconds }) : t('gifEncoding')}</span>
          {phase.kind === 'recording' && (
            <Button size="sm" onClick={stopGif}>
              {t('gifStop')}
            </Button>
          )}
        </div>
      )}
      <Dialog open={open} onClose={busy ? undefined : close} label={t('takeScreenshot')} width={440} phone="pin">
        <div className="stack">
          <h2 className="h2 field-label">
            {t('takeScreenshot')}
            <InfoTip id={['shotLocal']} title={t('takeScreenshot')} />
          </h2>
          {shot ? (
            <>
              <img className="shot-preview" src={shot.url} alt="" />
              <div className="row-wrap">
                <Button variant="primary" onClick={() => downloadBlob(shot.file, shot.file.name)}>
                  {t('shotDownload')}
                </Button>
                {canShare && <Button onClick={share}>{t('shotShare')}</Button>}
                <Button variant="ghost" onClick={() => setShot(null)}>
                  {t('shotAgain')}
                </Button>
              </div>
            </>
          ) : (
            <>
              <Segmented<Kind>
                value={settings.kind}
                options={[
                  { value: 'photo', label: t('shotKind_photo') },
                  { value: 'gif', label: t('shotKind_gif') },
                ]}
                onChange={(kind) => change({ kind })}
              />
              {settings.kind === 'photo' ? (
                <>
                  <div className="stack-sm">
                    <span className="tiny muted">{t('shotQuality')}</span>
                    <Segmented value={String(settings.scale)} options={SHOT_SCALES.map((s) => ({ value: String(s), label: `×${s}` }))} onChange={(v) => change({ scale: Number(v) as ShotScale })} />
                  </div>
                  <div className="stack-sm">
                    <span className="tiny muted">{t('shotFormat')}</span>
                    <Segmented<ShotFormat>
                      value={settings.format}
                      options={[
                        { value: 'png', label: 'PNG' },
                        { value: 'jpeg', label: 'JPG' },
                      ]}
                      onChange={(format) => change({ format })}
                    />
                    <span className="tiny muted">{t(settings.format === 'png' ? 'shotPngHint' : 'shotJpgHint')}</span>
                  </div>
                </>
              ) : (
                <>
                  <Slider
                    label={t('gifLength')}
                    value={settings.gifSeconds}
                    min={GIF_SECONDS.min}
                    max={GIF_SECONDS.max}
                    step={1}
                    format={(v) => t('gifSeconds', { n: v })}
                    onChange={(v) => change({ gifSeconds: Math.round(v) })}
                  />
                  <div className="stack-sm">
                    <span className="tiny muted">{t('gifHeight')}</span>
                    <Segmented value={String(settings.gifHeight)} options={GIF_HEIGHTS.map((h) => ({ value: String(h), label: `${h}p` }))} onChange={(v) => change({ gifHeight: Number(v) as GifHeight })} />
                  </div>
                </>
              )}
              <span className="tiny muted">
                {t('shotSize', { w: size.width, h: size.height })}
                {size.limited ? ` · ${t('shotLimited')}` : ''}
              </span>
              <Toggle label={t('shotLabels')} checked={settings.labels} onChange={(labels) => change({ labels })} />
              <Toggle label={t('shotHideMatias')} checked={settings.hideMatias} onChange={(hideMatias) => change({ hideMatias })} />
              <div className="stack-sm">
                <Slider label={t('shotBlur')} value={settings.blur} min={0} max={1} step={0.05} format={(v) => (v > 0 ? `${Math.round(v * 100)}%` : t('shotBlurOff'))} onChange={(blur) => change({ blur })} />
                <span className="tiny muted">{t('shotBlurHint')}</span>
              </div>
              {failed ? <span className="tiny muted">{t('shotFailed')}</span> : settings.kind === 'gif' && <span className="tiny muted">{t('gifRecordHint')}</span>}
              <div className="row-wrap">
                {settings.kind === 'photo' ? (
                  <>
                    <Button variant="primary" onClick={takePhoto} disabled={busy}>
                      {busy ? t('shotTaking') : t('shotTake')}
                    </Button>
                    {props.canCover && (
                      <Button onClick={() => void makeCover()} disabled={busy} title={t('snapshotCoverHint')}>
                        {t('snapshotCover')}
                      </Button>
                    )}
                  </>
                ) : (
                  <Button variant="primary" onClick={recordGif} disabled={busy}>
                    {t('gifRecord')}
                  </Button>
                )}
                <Button variant="ghost" onClick={close} disabled={busy}>
                  {t('cancel')}
                </Button>
              </div>
            </>
          )}
        </div>
      </Dialog>
    </>
  );
}
