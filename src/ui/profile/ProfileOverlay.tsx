import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { shareLink } from '../../app/links';
import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE } from '../../config/character';
import { inspectImage } from '../../editor/imageValidation';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n } from '../../i18n';
import { PROFILE_LIMITS, type ProfileData, type ProfileView } from '../../model/profile';
import type { AssetStore } from '../../storage/AssetStore';
import { pickFile } from '../../utils/download';
import { copyText, useStore } from '../hooks';
import { MatiaAvatar } from '../MatiaAvatar';
import { Button, Note, Section, Segmented, Slider } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { backgroundStyle, hardToRead, PALETTES, themeVars } from './looks';

type Loaded = { username: string; view: ProfileView | null | 'error' };

/**
 * A player's profile: a big window over whatever is on screen (the room under it keeps going).
 * Steam-like: their background under the whole window, the avatar (with a frame) on the left,
 * the name, @nick, status and "since" next to it, the rest below on see-through panels. Your
 * own has «Редактировать»: a panel on the right, the profile changing live on the left.
 */
export function ProfileOverlay() {
  const app = useApp();
  const { t } = useI18n();
  const open = useStore(app.profile);
  const backend = useStore(app.backend);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<ProfileData | null>(null);
  const [saving, setSaving] = useState(false);

  const username = open?.username ?? null;
  useEffect(() => {
    setDraft(null);
    if (!username) return;
    let alive = true;
    setLoaded(null);
    void app.loadProfile(username).then((view) => alive && setLoaded({ username, view }));
    return () => {
      alive = false;
    };
  }, [app, username]);

  const view = loaded && loaded.username === username ? loaded.view : undefined;
  const own = !!username && backend?.account.username === username;

  const save = async () => {
    if (!draft || !view || view === 'error') return;
    setSaving(true);
    const saved = await app.saveProfile(draft);
    setSaving(false);
    if (!saved) return;
    setLoaded({ username: view.username, view: { ...view, profile: saved } });
    setDraft(null);
    app.notify('profileSaved');
  };

  return (
    <Dialog open={!!open} onClose={() => app.closeProfile()} label={t('profileTitle')} width={draft ? 1220 : 900}>
      <button type="button" className="profile-close" aria-label={t('close')} onClick={() => app.closeProfile()}>
        ✕
      </button>
      {view === undefined && <span className="muted pf-pad">{t('loading')}</span>}
      {view === null && (
        <div className="pf-pad">
          <Note>{t('profileMissing', { name: username ?? '' })}</Note>
        </div>
      )}
      {view === 'error' && (
        <div className="pf-pad">
          <Note tone="error">{t('profileError')}</Note>
        </div>
      )}
      {view && view !== 'error' && app.persistence && (
        <div className={draft ? 'profile-layout editing' : 'profile-layout'}>
          <ProfilePage view={view} profile={draft ?? view.profile} assets={app.persistence.assets} own={own} editing={!!draft} onEdit={() => setDraft(structuredClone(view.profile))} />
          {draft && (
            <ProfileEditor username={view.username} draft={draft} assets={app.persistence.assets} onChange={setDraft} busy={saving} onSave={() => void save()} onCancel={() => setDraft(null)} />
          )}
        </div>
      )}
    </Dialog>
  );
}

function ProfilePage(props: { view: ProfileView; profile: ProfileData; assets: AssetStore; own: boolean; editing: boolean; onEdit(): void }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const { view, profile } = props;
  const serverUrl = useStore(app.serverUrl);
  const [copied, setCopied] = useState(false);
  const bgUrl = useAssetUrl(props.assets, profile.background.kind === 'image' ? profile.background.asset : null);
  const bg = backgroundStyle(profile.background, bgUrl);
  const since = new Date(view.createdAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const copyLink = async () => {
    if (await copyText(shareLink(view.username, serverUrl))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <div className="pf-theme" style={themeVars(profile)}>
      {bg && <div className="pf-bg" style={bg} aria-hidden />}
      {profile.background.kind === 'image' && profile.background.dim > 0 && <div className="pf-dim" style={{ opacity: profile.background.dim }} aria-hidden />}
      <article className="pf-card">
        <header className="profile-head pf-panel">
          <ProfileAvatar view={view} profile={profile} assets={props.assets} />
          <div className="profile-id">
            <h2 className="profile-name">{profile.displayName || `@${view.username}`}</h2>
            {profile.displayName && <span className="mono pf-muted small">@{view.username}</span>}
            {profile.status && <p className="profile-status">{profile.status}</p>}
            <span className="tiny pf-muted">{t('profileSince', { date: since })}</span>
            <div className="row-wrap profile-actions">
              <Button size="sm" onClick={() => void copyLink()}>
                {copied ? t('copied') : t('profileCopyLink')}
              </Button>
              {props.own && !props.editing && (
                <Button size="sm" variant="primary" onClick={props.onEdit}>
                  {t('profileEdit')}
                </Button>
              )}
            </div>
          </div>
        </header>
        <section className="profile-section pf-panel">
          <h3 className="h3">{t('profileAbout')}</h3>
          {/* User text: always a text node, never HTML. */}
          {profile.about ? <p className="profile-about">{profile.about}</p> : <span className="pf-muted small">{props.own ? t('profileAboutEmptyOwn') : t('profileAboutEmpty')}</span>}
        </section>
      </article>
    </div>
  );
}

/** The avatar: a picture of their own (square or round, zoomed and moved) or the Матия's portrait, with the frame over it. */
function ProfileAvatar(props: { view: ProfileView; profile: ProfileData; assets: AssetStore }) {
  const { avatar, frame } = props.profile;
  const url = useAssetUrl(props.assets, avatar.asset);
  const frameUrl = useAssetUrl(props.assets, frame.asset);
  const origin = `${50 + avatar.x * 50}% ${50 + avatar.y * 50}%`;
  return (
    <div className="pf-avatar" data-shape={avatar.shape}>
      <div className="pf-avatar-clip">
        {avatar.asset ? (
          url && <img src={url} alt="" style={{ objectPosition: origin, transformOrigin: origin, transform: `scale(${avatar.zoom})` }} />
        ) : (
          <MatiaAvatar character={props.view.matia} assets={props.assets} className="pf-avatar-matia" />
        )}
      </div>
      {frameUrl && <img className="pf-frame" src={frameUrl} alt="" style={{ width: `${frame.scale * 100}%`, height: `${frame.scale * 100}%` }} />}
    </div>
  );
}

function ProfileEditor(props: { username: string; draft: ProfileData; assets: AssetStore; onChange(p: ProfileData): void; busy: boolean; onSave(): void; onCancel(): void }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const { draft } = props;
  const [uploading, setUploading] = useState(false);
  const set = <K extends keyof ProfileData>(key: K, value: ProfileData[K]) => props.onChange({ ...draft, [key]: value });
  const patch = <K extends 'avatar' | 'frame' | 'background' | 'colors'>(key: K, value: Partial<ProfileData[K]>) => props.onChange({ ...draft, [key]: { ...draft[key], ...value } });

  /** Picks a picture (PNG, WebP, JPEG or GIF) and returns its asset id. */
  const pickImage = async (): Promise<string | null> => {
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    if (!file) return null;
    setUploading(true);
    try {
      const info = await inspectImage(file);
      if (!info.ok) {
        if (info.reason === 'tooBig') app.notify('fileTooBig', { mb: Math.round(MAX_IMAGE_BYTES / 1024 / 1024) }, 'error');
        else if (info.reason === 'tooLarge') app.notify('imageTooLarge', { max: MAX_IMAGE_SIDE }, 'error');
        else app.notify('imageUnreadable', undefined, 'error');
        return null;
      }
      return (await props.assets.importFile(file, file.name, 'image')).id;
    } finally {
      setUploading(false);
    }
  };
  const upload = (apply: (id: string) => void) => async () => {
    const id = await pickImage();
    if (id) apply(id);
  };

  const bg = draft.background;
  const colors = draft.colors;
  return (
    <aside className="profile-editor stack">
      <h3 className="h3">{t('profileEditTitle')}</h3>
      <div className="profile-editor-scroll stack">
        <Section title={t('profileSecText')} defaultOpen>
          <div className="stack">
            <Counted label={t('profileFieldName')} value={draft.displayName} max={PROFILE_LIMITS.displayName} placeholder={`@${props.username}`} onChange={(v) => set('displayName', v)} />
            <span className="tiny muted" style={{ marginTop: -6 }}>
              {t('profileFieldNameHint')}
            </span>
            <Counted label={t('profileFieldStatus')} value={draft.status} max={PROFILE_LIMITS.status} onChange={(v) => set('status', v)} />
            <Counted label={t('profileFieldAbout')} value={draft.about} max={PROFILE_LIMITS.about} multiline onChange={(v) => set('about', v)} />
          </div>
        </Section>

        <Section title={t('profileSecAvatar')}>
          <div className="stack">
            <div className="row-wrap">
              <Button size="sm" disabled={uploading} onClick={upload((id) => patch('avatar', { asset: id, zoom: 1, x: 0, y: 0 }))}>
                {draft.avatar.asset ? t('profileReplacePicture') : t('profilePickPicture')}
              </Button>
              {draft.avatar.asset && (
                <Button size="sm" variant="ghost" onClick={() => patch('avatar', { asset: null })}>
                  {t('profileUseMatia')}
                </Button>
              )}
            </div>
            <span className="tiny muted">{t('profileAvatarHint')}</span>
            <Segmented
              value={draft.avatar.shape}
              options={[
                { value: 'square', label: t('profileShapeSquare') },
                { value: 'circle', label: t('profileShapeCircle') },
              ]}
              onChange={(v) => patch('avatar', { shape: v })}
            />
            {draft.avatar.asset && (
              <>
                <Slider label={t('profileZoom')} value={draft.avatar.zoom} min={1} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => patch('avatar', { zoom: v })} />
                <Slider label={t('profileShiftX')} value={draft.avatar.x} min={-1} max={1} step={0.01} onChange={(v) => patch('avatar', { x: v })} />
                <Slider label={t('profileShiftY')} value={draft.avatar.y} min={-1} max={1} step={0.01} onChange={(v) => patch('avatar', { y: v })} />
              </>
            )}
          </div>
        </Section>

        <Section title={t('profileSecFrame')}>
          <div className="stack">
            <div className="row-wrap">
              <Button size="sm" disabled={uploading} onClick={upload((id) => patch('frame', { asset: id }))}>
                {draft.frame.asset ? t('profileReplacePicture') : t('profilePickPicture')}
              </Button>
              {draft.frame.asset && (
                <Button size="sm" variant="ghost" onClick={() => patch('frame', { asset: null })}>
                  {t('remove')}
                </Button>
              )}
            </div>
            <span className="tiny muted">{t('profileFrameHint')}</span>
            {draft.frame.asset && <Slider label={t('profileFrameSize')} value={draft.frame.scale} min={1} max={1.6} step={0.01} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => patch('frame', { scale: v })} />}
          </div>
        </Section>

        <Section title={t('profileSecBackground')}>
          <div className="stack">
            <Segmented
              value={bg.kind}
              options={[
                { value: 'none', label: t('profileBgNone') },
                { value: 'color', label: t('profileBgColor') },
                { value: 'gradient', label: t('profileBgGradient') },
                { value: 'image', label: t('profileBgImage') },
              ]}
              onChange={(v) => patch('background', { kind: v })}
            />
            {(bg.kind === 'color' || bg.kind === 'gradient') && (
              <div className="row-wrap">
                <ColorField label={bg.kind === 'gradient' ? t('profileColorFrom') : t('profileBgColor')} value={bg.color} onChange={(v) => v && patch('background', { color: v })} />
                {bg.kind === 'gradient' && <ColorField label={t('profileColorTo')} value={bg.color2} onChange={(v) => v && patch('background', { color2: v })} />}
              </div>
            )}
            {bg.kind === 'gradient' && <Slider label={t('profileAngle')} value={bg.angle} min={0} max={360} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => patch('background', { angle: v })} />}
            {bg.kind === 'image' && (
              <>
                <div className="row-wrap">
                  <Button size="sm" disabled={uploading} onClick={upload((id) => patch('background', { asset: id }))}>
                    {bg.asset ? t('profileReplacePicture') : t('profilePickPicture')}
                  </Button>
                </div>
                <Segmented
                  value={bg.fit}
                  options={[
                    { value: 'cover', label: t('profileFitCover') },
                    { value: 'tile', label: t('profileFitTile') },
                  ]}
                  onChange={(v) => patch('background', { fit: v })}
                />
                <Slider label={t('profileDim')} value={bg.dim} min={0} max={0.8} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch('background', { dim: v })} />
                <Slider label={t('profileBlur')} value={bg.blur} min={0} max={20} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patch('background', { blur: v })} />
              </>
            )}
          </div>
        </Section>

        <Section title={t('profileSecColors')}>
          <div className="stack">
            <span className="tiny muted">{t('profilePalettes')}</span>
            <div className="pf-palettes">
              {PALETTES.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="pf-palette"
                  style={{
                    background: p.background.kind === 'gradient' ? `linear-gradient(${p.background.angle}deg, ${p.background.color}, ${p.background.color2})` : (p.background.color ?? '#f4f3f0'),
                    color: p.colors.text ?? '#2c2a27',
                  }}
                  onClick={() => props.onChange({ ...draft, background: { ...draft.background, ...p.background }, colors: { ...p.colors } })}
                >
                  <span className="pf-palette-dot" style={{ background: p.colors.accent ?? '#7482ee' }} />
                  {p.name[lang]}
                </button>
              ))}
            </div>
            <div className="row-wrap">
              <ColorField label={t('profileColorText')} value={colors.text} fallback="#2c2a27" onChange={(v) => patch('colors', { text: v })} />
              <ColorField label={t('profileColorAccent')} value={colors.accent} fallback="#7482ee" onChange={(v) => patch('colors', { accent: v })} />
              <ColorField label={t('profileColorPanel')} value={colors.panel} fallback="#ffffff" onChange={(v) => patch('colors', { panel: v })} />
            </div>
            <Slider label={t('profilePanelOpacity')} value={colors.panelOpacity} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch('colors', { panelOpacity: v })} />
            {hardToRead(draft) && <Note tone="error">{t('profileHardToRead')}</Note>}
          </div>
        </Section>
      </div>
      <div className="row-wrap">
        <Button variant="primary" disabled={props.busy || uploading} onClick={props.onSave}>
          {t('save')}
        </Button>
        <Button variant="ghost" disabled={props.busy} onClick={props.onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </aside>
  );
}

/** A colour swatch; with `fallback`, null means "the game's own colour" (shown as that, with a reset). */
function ColorField(props: { label: string; value: string | null; fallback?: string; onChange(v: string | null): void }) {
  const { t } = useI18n();
  return (
    <span className="pf-color">
      <label className="pf-color-pick">
        <input type="color" value={props.value ?? props.fallback ?? '#000000'} onChange={(e) => props.onChange(e.target.value)} />
        <span className="tiny">{props.label}</span>
      </label>
      {props.fallback && props.value && (
        <button type="button" className="link-btn tiny" onClick={() => props.onChange(null)}>
          {t('profileColorReset')}
        </button>
      )}
    </span>
  );
}

/** A text field with "12/80" under it. */
function Counted(props: { label: string; value: string; max: number; placeholder?: string; multiline?: boolean; onChange(v: string): void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      {props.multiline ? (
        <textarea className="input profile-textarea" value={props.value} maxLength={props.max} rows={7} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input className="input" value={props.value} maxLength={props.max} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value.replace(/\n/g, ' '))} />
      )}
      <span className="tiny muted profile-count">
        {props.value.length}/{props.max}
      </span>
    </label>
  );
}
