import { useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import { shareLink } from '../../app/links';
import { useI18n } from '../../i18n';
import { PROFILE_LIMITS, type ProfileData, type ProfileView } from '../../model/profile';
import { copyText, useStore } from '../hooks';
import { MatiaAvatar } from '../MatiaAvatar';
import { Button, Note } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';

type Loaded = { username: string; view: ProfileView | null | 'error' };

/**
 * A player's profile: a big window over whatever is on screen (the room under it keeps going).
 * Steam-like: the avatar on the left, the name, @nick, status and "since" next to it, the rest
 * below. Your own has «Редактировать»: a panel on the right, the profile changing live on the left.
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
    <Dialog open={!!open} onClose={() => app.closeProfile()} label={t('profileTitle')} width={draft ? 1180 : 880}>
      <button type="button" className="profile-close" aria-label={t('close')} onClick={() => app.closeProfile()}>
        ✕
      </button>
      {view === undefined && <span className="muted">{t('loading')}</span>}
      {view === null && <Note>{t('profileMissing', { name: username ?? '' })}</Note>}
      {view === 'error' && <Note tone="error">{t('profileError')}</Note>}
      {view && view !== 'error' && (
        <div className={draft ? 'profile-layout editing' : 'profile-layout'}>
          <ProfileCard view={view} profile={draft ?? view.profile} own={own} editing={!!draft} onEdit={() => setDraft(structuredClone(view.profile))} />
          {draft && <ProfileEditor username={view.username} draft={draft} onChange={setDraft} busy={saving} onSave={() => void save()} onCancel={() => setDraft(null)} />}
        </div>
      )}
    </Dialog>
  );
}

function ProfileCard(props: { view: ProfileView; profile: ProfileData; own: boolean; editing: boolean; onEdit(): void }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const { view, profile } = props;
  const serverUrl = useStore(app.serverUrl);
  const [copied, setCopied] = useState(false);
  const since = new Date(view.createdAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  const copyLink = async () => {
    if (await copyText(shareLink(view.username, serverUrl))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  return (
    <article className="pf-card">
      <header className="profile-head">
        {app.persistence && <MatiaAvatar character={view.matia} assets={app.persistence.assets} className="profile-avatar" />}
        <div className="profile-id">
          <h2 className="profile-name">{profile.displayName || `@${view.username}`}</h2>
          {profile.displayName && <span className="mono muted small">@{view.username}</span>}
          {profile.status && <p className="profile-status">{profile.status}</p>}
          <span className="tiny muted">{t('profileSince', { date: since })}</span>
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
      <section className="profile-section">
        <h3 className="h3">{t('profileAbout')}</h3>
        {/* User text: always a text node, never HTML. */}
        {profile.about ? <p className="profile-about">{profile.about}</p> : <span className="muted small">{props.own ? t('profileAboutEmptyOwn') : t('profileAboutEmpty')}</span>}
      </section>
    </article>
  );
}

function ProfileEditor(props: { username: string; draft: ProfileData; onChange(p: ProfileData): void; busy: boolean; onSave(): void; onCancel(): void }) {
  const { t } = useI18n();
  const { draft } = props;
  const set = <K extends keyof ProfileData>(key: K, value: ProfileData[K]) => props.onChange({ ...draft, [key]: value });
  return (
    <aside className="profile-editor stack">
      <h3 className="h3">{t('profileEditTitle')}</h3>
      <Counted label={t('profileFieldName')} value={draft.displayName} max={PROFILE_LIMITS.displayName} placeholder={`@${props.username}`} onChange={(v) => set('displayName', v)} />
      <span className="tiny muted" style={{ marginTop: -6 }}>
        {t('profileFieldNameHint')}
      </span>
      <Counted label={t('profileFieldStatus')} value={draft.status} max={PROFILE_LIMITS.status} onChange={(v) => set('status', v)} />
      <Counted label={t('profileFieldAbout')} value={draft.about} max={PROFILE_LIMITS.about} multiline onChange={(v) => set('about', v)} />
      <div className="row-wrap">
        <Button variant="primary" disabled={props.busy} onClick={props.onSave}>
          {t('save')}
        </Button>
        <Button variant="ghost" disabled={props.busy} onClick={props.onCancel}>
          {t('cancel')}
        </Button>
      </div>
    </aside>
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
