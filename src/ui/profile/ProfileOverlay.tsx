import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../app/App';
import { shareLink } from '../../app/links';
import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE } from '../../config/character';
import { inspectImage } from '../../editor/imageValidation';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n } from '../../i18n';
import { fontRefAsset, MAX_FONT_BYTES, PANEL_STYLES, PIXEL_ART_MAX_SIDE, PROFILE_LIMITS, type FontRef, type ProfileData, type ProfileFontField, type ProfileView } from '../../model/profile';
import { spriteSourcePart } from '../../model/character';
import type { AssetStore } from '../../storage/AssetStore';
import { pickFile } from '../../utils/download';
import { copyText, useStore } from '../hooks';
import { MatiaAvatar } from '../MatiaAvatar';
import { Button, Note, Segmented, Slider, Toggle } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { fontStack, FONT_GROUPS, isUsableFont, loadPreset, registerFileFont, useProfileFonts } from './fonts';
import { backgroundStyle, hardToRead, PALETTES, panelVars, themeVars } from './looks';

type Loaded = { username: string; view: ProfileView | null | 'error' };

/** A picked picture: its asset id and whether it looks like pixel art. */
type Picked = { id: string; pixelated: boolean };

/** Editing in place: the draft and how to change it. */
interface Editing {
  onChange(p: ProfileData): void;
  pickImage(): Promise<Picked | null>;
  /** Picks a font file of your own: its asset id. */
  pickFont(): Promise<string | null>;
  uploading: boolean;
}

/**
 * A player's profile: a big window over whatever is on screen (the room under it keeps going).
 * Steam-like: their background under the whole window, the avatar (with a frame) on the left,
 * the name, @nick, status and "since" next to it, the rest below on see-through panels.
 * Your own is edited right where it is: the texts are typed in place, a click on the avatar or
 * on the background opens its little panel, and a bar at the bottom saves or cancels.
 */
export function ProfileOverlay() {
  const app = useApp();
  const { t } = useI18n();
  const open = useStore(app.profile);
  const backend = useStore(app.backend);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [draft, setDraft] = useState<ProfileData | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [askClose, setAskClose] = useState(false);
  /** The bottom bar's open panel: background, colours or panels. */
  const [tab, setTab] = useState<BarTab | null>(null);

  const username = open?.username ?? null;
  useEffect(() => {
    setDraft(null);
    setAskClose(false);
    setTab(null);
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
  const dirty = !!draft && !!view && view !== 'error' && JSON.stringify(draft) !== JSON.stringify(view.profile);

  const save = async () => {
    if (!draft || !view || view === 'error') return;
    setSaving(true);
    const saved = await app.saveProfile(draft);
    setSaving(false);
    if (!saved) return;
    setLoaded({ username: view.username, view: { ...view, profile: saved } });
    setDraft(null);
    setAskClose(false);
    setTab(null);
    app.notify('profileSaved');
  };
  const cancel = () => {
    setDraft(null);
    setAskClose(false);
    setTab(null);
  };
  const close = () => {
    if (dirty) setAskClose(true);
    else app.closeProfile();
  };

  /** Picks a picture (PNG, WebP, JPEG or GIF): its asset id, and pixel art when it is small. */
  const pickImage = async (): Promise<Picked | null> => {
    if (!app.persistence) return null;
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
      const meta = await app.persistence.assets.importFile(file, file.name, 'image');
      return { id: meta.id, pixelated: Math.max(info.width, info.height) <= PIXEL_ART_MAX_SIDE };
    } finally {
      setUploading(false);
    }
  };

  /** Picks a font file (.ttf, .otf, .woff, .woff2) the browser can really use. */
  const pickFont = async (): Promise<string | null> => {
    if (!app.persistence) return null;
    const file = await pickFile('.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2');
    if (!file) return null;
    if (file.size > MAX_FONT_BYTES) {
      app.notify('fontTooBig', { mb: Math.round(MAX_FONT_BYTES / 1024 / 1024) }, 'error');
      return null;
    }
    setUploading(true);
    try {
      if (!(await isUsableFont(file))) {
        app.notify('fontUnreadable', undefined, 'error');
        return null;
      }
      const meta = await app.persistence.assets.importFile(file, file.name, 'font');
      await registerFileFont(app.persistence.assets, meta.id);
      return meta.id;
    } finally {
      setUploading(false);
    }
  };

  const editing: Editing | null = draft ? { onChange: setDraft, pickImage, pickFont, uploading } : null;

  return (
    <Dialog open={!!open} onClose={close} label={t('profileTitle')} width={900}>
      <button type="button" className="profile-close" aria-label={t('close')} onClick={close}>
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
        <>
          <ProfilePage
            view={view}
            profile={draft ?? view.profile}
            assets={app.persistence.assets}
            own={own}
            editing={editing}
            onEdit={() => setDraft(structuredClone(view.profile))}
          />
          {draft && (
            <div className="pf-savebar" role="toolbar">
              {askClose ? (
                <>
                  <span className="small grow">{t('profileUnsaved')}</span>
                  <Button size="sm" variant="primary" disabled={saving || uploading} onClick={() => void save()}>
                    {t('save')}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => (cancel(), app.closeProfile())}>
                    {t('profileDiscard')}
                  </Button>
                </>
              ) : (
                <>
                  {BAR_TABS.map((id) => (
                    <button key={id} type="button" className="pf-bar-tab" aria-pressed={tab === id} onClick={() => setTab(tab === id ? null : id)}>
                      {t(`profileBar_${id}`)}
                    </button>
                  ))}
                  <span className="grow" />
                  <Button size="sm" variant="primary" disabled={saving || uploading} onClick={() => void save()}>
                    {t('save')}
                  </Button>
                  <Button size="sm" variant="ghost" disabled={saving} onClick={cancel}>
                    {t('cancel')}
                  </Button>
                </>
              )}
              {tab && !askClose && (
                <Popover onClose={() => setTab(null)} className="pf-pop-bar">
                  {tab === 'background' && <BackgroundControls profile={draft} editing={editing!} />}
                  {tab === 'colors' && <ColorsControls profile={draft} editing={editing!} />}
                  {tab === 'panels' && <PanelControls profile={draft} editing={editing!} />}
                </Popover>
              )}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

type Pop = 'avatar' | `font:${ProfileFontField}` | null;

const BAR_TABS = ['background', 'colors', 'panels'] as const;
type BarTab = (typeof BAR_TABS)[number];

/** Where popovers of the page go: a layer over the whole card, so no panel clips or covers them. */
const PopLayer = createContext<HTMLElement | null>(null);

function ProfilePage(props: { view: ProfileView; profile: ProfileData; assets: AssetStore; own: boolean; editing: Editing | null; onEdit(): void }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const { view, profile, editing } = props;
  const serverUrl = useStore(app.serverUrl);
  const [copied, setCopied] = useState(false);
  const [pop, setPop] = useState<Pop>(null);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [avatarAnchor, setAvatarAnchor] = useState<HTMLElement | null>(null);
  const panelUrl = useAssetUrl(props.assets, profile.panels.image.asset);
  const bgUrl = useAssetUrl(props.assets, profile.background.kind === 'image' ? profile.background.asset : null);
  useProfileFonts(profile, props.assets);
  const bg = backgroundStyle(profile.background, bgUrl);
  const since = new Date(view.createdAt).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  useEffect(() => {
    if (!editing) setPop(null);
  }, [editing]);
  const copyLink = async () => {
    if (await copyText(shareLink(view.username, serverUrl))) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    }
  };
  const set = <K extends keyof ProfileData>(key: K, value: ProfileData[K]) => editing?.onChange({ ...profile, [key]: value });
  const panels = profile.panels;
  return (
    <PopLayer.Provider value={layer}>
    <div
      className="pf-theme"
      data-editing={!!editing || undefined}
      data-panel-style={panels.style}
      data-panel-image={panels.image.asset && panelUrl ? '' : undefined}
      data-panel-blur={panels.blur ? undefined : 'off'}
      style={{ ...themeVars(profile), ...fontVars(profile), ...panelVars(panels, panelUrl) }}
    >
      {bg && <div className="pf-bg" style={bg} aria-hidden />}
      {profile.background.kind === 'image' && profile.background.dim > 0 && <div className="pf-dim" style={{ opacity: profile.background.dim }} aria-hidden />}
      <article className="pf-card">
        <header className="profile-head pf-panel">
          <div className="pf-avatar-anchor" ref={setAvatarAnchor}>
            <ProfileAvatar view={view} profile={profile} assets={props.assets} editing={editing} onOpen={() => setPop(pop === 'avatar' ? null : 'avatar')} />
            {editing && pop === 'avatar' && (
              <Popover onClose={() => setPop(null)} className="pf-pop-avatar" anchor={avatarAnchor}>
                <AvatarControls profile={profile} editing={editing} />
              </Popover>
            )}
          </div>
          <div className="profile-id">
            {editing ? (
              <FontRow field="name" pop={pop} setPop={setPop} profile={profile} editing={editing}>
                <InlineText className="profile-name" value={profile.displayName} max={PROFILE_LIMITS.displayName} placeholder={`@${view.username}`} title={t('profileFieldNameHint')} onChange={(v) => set('displayName', v)} />
              </FontRow>
            ) : (
              <h2 className="profile-name">{profile.displayName || `@${view.username}`}</h2>
            )}
            {profile.displayName && <span className="pf-caption pf-muted small">@{view.username}</span>}
            {editing ? (
              <FontRow field="status" pop={pop} setPop={setPop} profile={profile} editing={editing}>
                <InlineText className="profile-status" value={profile.status} max={PROFILE_LIMITS.status} placeholder={t('profileStatusPlaceholder')} onChange={(v) => set('status', v)} />
              </FontRow>
            ) : (
              profile.status && <p className="profile-status">{profile.status}</p>
            )}
            {editing ? (
              <FontRow field="caption" pop={pop} setPop={setPop} profile={profile} editing={editing}>
                <span className="pf-caption tiny pf-muted">{t('profileSince', { date: since })}</span>
              </FontRow>
            ) : (
              <span className="pf-caption tiny pf-muted">{t('profileSince', { date: since })}</span>
            )}
            {editing ? (
              <FontRow field="buttons" pop={pop} setPop={setPop} profile={profile} editing={editing}>
                {/* A preview for the font: while editing, these buttons do nothing. */}
                <div className="row-wrap profile-actions" aria-hidden>
                  <Button size="sm" tabIndex={-1}>
                    {t('profileCopyLink')}
                  </Button>
                  <Button size="sm" variant="primary" tabIndex={-1}>
                    {t('profileEdit')}
                  </Button>
                </div>
              </FontRow>
            ) : (
              <div className="row-wrap profile-actions">
                <Button size="sm" onClick={() => void copyLink()}>
                  {copied ? t('copied') : t('profileCopyLink')}
                </Button>
                {props.own && (
                  <Button size="sm" variant="primary" onClick={props.onEdit}>
                    {t('profileEdit')}
                  </Button>
                )}
              </div>
            )}
          </div>
        </header>
        <section className="profile-section pf-panel">
          {editing ? (
            <FontRow field="heading" pop={pop} setPop={setPop} profile={profile} editing={editing}>
              <h3 className="h3 pf-heading">{t('profileAbout')}</h3>
            </FontRow>
          ) : (
            <h3 className="h3 pf-heading">{t('profileAbout')}</h3>
          )}
          {editing ? (
            <FontRow field="about" pop={pop} setPop={setPop} profile={profile} editing={editing}>
              <InlineText className="profile-about" multiline value={profile.about} max={PROFILE_LIMITS.about} placeholder={t('profileAboutPlaceholder')} onChange={(v) => set('about', v)} />
            </FontRow>
          ) : profile.about ? (
            /* User text: always a text node, never HTML. */
            <p className="profile-about">{profile.about}</p>
          ) : (
            <span className="pf-muted small">{props.own ? t('profileAboutEmptyOwn') : t('profileAboutEmpty')}</span>
          )}
        </section>
        <div className="pf-pop-layer" ref={setLayer} />
      </article>
    </div>
    </PopLayer.Provider>
  );
}

/** Text typed right where it shows, in the same look; the count appears while typing. */
function InlineText(props: { className: string; value: string; max: number; placeholder: string; multiline?: boolean; title?: string; onChange(v: string): void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  // The field grows with its text, like the paragraph it stands in for.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return (
    <span className="pf-inline-wrap">
      {props.multiline ? (
        <textarea ref={area} className={`pf-inline ${props.className}`} value={props.value} maxLength={props.max} placeholder={props.placeholder} rows={1} onChange={(e) => props.onChange(e.target.value)} />
      ) : (
        <input className={`pf-inline ${props.className}`} size={1} value={props.value} maxLength={props.max} placeholder={props.placeholder} title={props.title} onChange={(e) => props.onChange(e.target.value.replace(/\n/g, ' '))} />
      )}
      <span className="pf-count tiny">
        {props.value.length}/{props.max}
      </span>
    </span>
  );
}

/**
 * A small panel next to what it edits; a click elsewhere or Esc closes it (not the window). With
 * an `anchor` it goes into the page's popover layer just below it (`align` 'end': right edges
 * lined up); without one it stays where it is rendered (the bottom bar) and opens upwards.
 */
function Popover(props: { onClose(): void; className: string; anchor?: HTMLElement | null; align?: 'start' | 'end'; children: React.ReactNode }) {
  const layer = useContext(PopLayer);
  const root = useRef<HTMLDivElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;
  useEffect(() => {
    const away = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      // Its own opener toggles it; a click inside keeps it.
      if (root.current?.contains(el) || el.closest('.pf-avatar, .pf-font-chip, .pf-bar-tab')) return;
      close.current();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      close.current();
    };
    // Registered after the opening click has finished.
    const id = setTimeout(() => addEventListener('pointerdown', away), 0);
    addEventListener('keydown', esc, true);
    return () => {
      clearTimeout(id);
      removeEventListener('pointerdown', away);
      removeEventListener('keydown', esc, true);
    };
  }, []);
  // It fits between its top and the save bar (or the window's bottom): the window scrolls to
  // show it, and what doesn't fit scrolls inside it.
  const anchored = !!props.anchor && !!layer;
  useLayoutEffect(() => {
    const pop = root.current;
    const win = pop?.closest('.dialog');
    if (!pop || !win) return;
    const place = () => {
      if (!anchored || !props.anchor || !layer) return;
      const a = props.anchor.getBoundingClientRect();
      const l = layer.getBoundingClientRect();
      const left = props.align === 'end' ? a.right - l.left - pop.offsetWidth : a.left - l.left;
      pop.style.left = `${Math.max(0, Math.min(left, l.width - pop.offsetWidth))}px`;
      pop.style.top = `${a.bottom - l.top + 10}px`;
    };
    const fit = () => {
      const bar = win.querySelector('.pf-savebar');
      const w = win.getBoundingClientRect();
      if (!anchored) {
        // Opens upwards from the bar: as tall as the window above it allows.
        pop.style.maxHeight = `${Math.max(160, (bar ? bar.getBoundingClientRect().top : w.bottom) - w.top - 18)}px`;
        return;
      }
      const bottom = Math.min(w.bottom, bar ? bar.getBoundingClientRect().top : Infinity) - 10;
      pop.style.maxHeight = `${Math.max(160, bottom - pop.getBoundingClientRect().top)}px`;
    };
    place();
    if (anchored) {
      const top = pop.getBoundingClientRect().top - win.getBoundingClientRect().top;
      if (top > win.clientHeight * 0.45) win.scrollBy({ top: top - 24 });
    }
    fit();
    win.addEventListener('scroll', fit);
    addEventListener('resize', fit);
    // The anchor can grow while it is open (a frame added to the avatar): follow it.
    const follow = new ResizeObserver(() => (place(), fit()));
    if (anchored && props.anchor) follow.observe(props.anchor);
    return () => {
      win.removeEventListener('scroll', fit);
      removeEventListener('resize', fit);
      follow.disconnect();
    };
  }, [anchored, layer, props.anchor, props.align]);
  const node = (
    <div ref={root} className={`card pf-pop ${props.className}`} data-anchored={anchored || undefined} role="dialog" onClick={(e) => e.stopPropagation()}>
      {props.children}
    </div>
  );
  return anchored && layer ? createPortal(node, layer) : node;
}

/**
 * The avatar: a picture of their own (square or round, zoomed and moved) or the Матия's
 * portrait, with the frame over it. While editing, the picture is dragged and zoomed with the
 * wheel or two fingers, the frame resized by its corner, and a click opens its panel.
 */
function ProfileAvatar(props: { view: ProfileView; profile: ProfileData; assets: AssetStore; editing: Editing | null; onOpen(): void }) {
  const { avatar, frame } = props.profile;
  const url = useAssetUrl(props.assets, avatar.asset);
  const frameUrl = useAssetUrl(props.assets, frame.asset);
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const origin = `${50 + avatar.x * 50}% ${50 + avatar.y * 50}%`;
  const frameExtra = frame.asset ? (frame.scale - 1) / 2 : 0;

  const patchAvatar = (v: Partial<ProfileData['avatar']>) => {
    const p = latest.current.profile;
    latest.current.editing?.onChange({ ...p, avatar: { ...p.avatar, ...v } });
  };

  // Wheel zoom needs a listener that may cancel the page's scroll.
  useEffect(() => {
    const el = box.current;
    if (!el || !props.editing || !avatar.asset) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const z = latest.current.profile.avatar.zoom;
      patchAvatar({ zoom: Math.min(4, Math.max(1, z * Math.exp(-e.deltaY * 0.0015))) });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!props.editing, avatar.asset]);

  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ moved: boolean; startX: number; startY: number; x: number; y: number; zoom: number; dist: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    if (!props.editing) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    const dist = pts.length === 2 ? Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y) : 0;
    gesture.current = { moved: gesture.current?.moved ?? false, startX: e.clientX, startY: e.clientY, x: avatar.x, y: avatar.y, zoom: avatar.zoom, dist };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const g = gesture.current;
    if (!g || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length === 2 && g.dist > 0) {
      g.moved = true;
      const d = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      if (avatar.asset) patchAvatar({ zoom: Math.min(4, Math.max(1, (g.zoom * d) / g.dist)) });
      return;
    }
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    if (!avatar.asset) return;
    const half = (box.current?.clientWidth ?? 148) / 2;
    // Dragging right shows more of the left: the picture follows the finger.
    patchAvatar({ x: Math.min(1, Math.max(-1, g.x - dx / half / g.zoom)), y: Math.min(1, Math.max(-1, g.y - dy / half / g.zoom)) });
  };
  const onPointerUp = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) return;
    const g = gesture.current;
    gesture.current = null;
    if (g && !g.moved) props.onOpen();
  };

  /** The frame's corner handle: its distance from the middle sets the size. */
  const resizeFrame = (e: React.PointerEvent) => {
    e.stopPropagation();
    const el = box.current;
    if (!el) return;
    const handle = e.currentTarget as HTMLElement;
    handle.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const move = (ev: PointerEvent) => {
      const half = Math.max(Math.abs(ev.clientX - cx), Math.abs(ev.clientY - cy));
      const p = latest.current.profile;
      latest.current.editing?.onChange({ ...p, frame: { ...p.frame, scale: Math.min(1.6, Math.max(1, (half * 2) / r.width)) } });
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  };

  return (
    <div
      ref={box}
      className="pf-avatar"
      data-shape={avatar.shape}
      data-editing={!!props.editing || undefined}
      style={{ ['--frame-extra' as string]: frameExtra }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <div className="pf-avatar-clip">
        {avatar.asset ? (
          url && <img src={url} alt="" draggable={false} data-pixelated={avatar.pixelated || undefined} style={{ objectPosition: origin, transformOrigin: origin, transform: `scale(${avatar.zoom})` }} />
        ) : (
          <MatiaAvatar character={props.view.matia} assets={props.assets} className={props.view.matia && spriteSourcePart(props.view.matia, 'head').sprite.pixelArt ? 'pf-avatar-matia pixelated' : 'pf-avatar-matia'} />
        )}
      </div>
      {frameUrl && <img className="pf-frame" src={frameUrl} alt="" draggable={false} data-pixelated={frame.pixelated || undefined} style={{ width: `${frame.scale * 100}%`, height: `${frame.scale * 100}%` }} />}
      {props.editing && frameUrl && <span className="pf-frame-handle" style={{ right: `${-frameExtra * 100}%`, bottom: `${-frameExtra * 100}%` }} onPointerDown={resizeFrame} aria-hidden />}
      {props.editing && <span className="pf-avatar-edit" aria-hidden>✎</span>}
    </div>
  );
}

function AvatarControls(props: { profile: ProfileData; editing: Editing }) {
  const { t } = useI18n();
  const { profile, editing } = props;
  const patch = <K extends 'avatar' | 'frame'>(key: K, value: Partial<ProfileData[K]>) => editing.onChange({ ...profile, [key]: { ...profile[key], ...value } });
  const upload = (apply: (picked: Picked) => void) => async () => {
    const picked = await editing.pickImage();
    if (picked) apply(picked);
  };
  return (
    <div className="stack-sm">
      <span className="h3">{t('profileSecAvatar')}</span>
      <div className="row-wrap">
        <Button size="sm" disabled={editing.uploading} onClick={upload(({ id, pixelated }) => patch('avatar', { asset: id, zoom: 1, x: 0, y: 0, pixelated }))}>
          {profile.avatar.asset ? t('profileReplacePicture') : t('profilePickPicture')}
        </Button>
        {profile.avatar.asset && (
          <Button size="sm" variant="ghost" onClick={() => patch('avatar', { asset: null })}>
            {t('profileUseMatia')}
          </Button>
        )}
      </div>
      <Segmented
        value={profile.avatar.shape}
        options={[
          { value: 'square', label: t('profileShapeSquare') },
          { value: 'circle', label: t('profileShapeCircle') },
        ]}
        onChange={(v) => patch('avatar', { shape: v })}
      />
      {profile.avatar.asset && (
        <>
          <span className="tiny muted">{t('profileAvatarDragHint')}</span>
          <Toggle label={t('profilePixelated')} checked={profile.avatar.pixelated} onChange={(v) => patch('avatar', { pixelated: v })} />
          <Slider label={t('profileZoom')} value={profile.avatar.zoom} min={1} max={4} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => patch('avatar', { zoom: v })} />
        </>
      )}
      <hr className="divider" />
      <span className="h3">{t('profileSecFrame')}</span>
      <div className="row-wrap">
        <Button size="sm" disabled={editing.uploading} onClick={upload(({ id, pixelated }) => patch('frame', { asset: id, pixelated }))}>
          {profile.frame.asset ? t('profileReplacePicture') : t('profilePickPicture')}
        </Button>
        {profile.frame.asset && (
          <Button size="sm" variant="ghost" onClick={() => patch('frame', { asset: null })}>
            {t('remove')}
          </Button>
        )}
      </div>
      <span className="tiny muted">{profile.frame.asset ? t('profileFrameDragHint') : t('profileFrameHint')}</span>
      {profile.frame.asset && <Toggle label={t('profilePixelated')} checked={profile.frame.pixelated} onChange={(v) => patch('frame', { pixelated: v })} />}
      {profile.frame.asset && <Slider label={t('profileFrameSize')} value={profile.frame.scale} min={1} max={1.6} step={0.01} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => patch('frame', { scale: v })} />}
    </div>
  );
}

function BackgroundControls(props: { profile: ProfileData; editing: Editing }) {
  const { t } = useI18n();
  const { profile, editing } = props;
  const patch = (value: Partial<ProfileData['background']>) => editing.onChange({ ...profile, background: { ...profile.background, ...value } });
  const bg = profile.background;
  return (
    <div className="stack-sm">
      <span className="h3">{t('profileSecBackground')}</span>
      <Segmented
        value={bg.kind}
        options={[
          { value: 'none', label: t('profileBgNone') },
          { value: 'color', label: t('profileBgColor') },
          { value: 'gradient', label: t('profileBgGradient') },
          { value: 'image', label: t('profileBgImage') },
        ]}
        onChange={(v) => patch({ kind: v })}
      />
      {(bg.kind === 'color' || bg.kind === 'gradient') && (
        <div className="row-wrap">
          <ColorField label={bg.kind === 'gradient' ? t('profileColorFrom') : t('profileBgColor')} value={bg.color} onChange={(v) => v && patch({ color: v })} />
          {bg.kind === 'gradient' && <ColorField label={t('profileColorTo')} value={bg.color2} onChange={(v) => v && patch({ color2: v })} />}
        </div>
      )}
      {bg.kind === 'gradient' && <Slider label={t('profileAngle')} value={bg.angle} min={0} max={360} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => patch({ angle: v })} />}
      {bg.kind === 'image' && (
        <>
          <div className="row-wrap">
            <Button
              size="sm"
              disabled={editing.uploading}
              onClick={async () => {
                const picked = await editing.pickImage();
                if (picked) patch({ asset: picked.id, pixelated: picked.pixelated });
              }}
            >
              {bg.asset ? t('profileReplacePicture') : t('profilePickPicture')}
            </Button>
          </div>
          <span className="tiny muted">{t('profileBgHint')}</span>
          {bg.asset && <Toggle label={t('profilePixelated')} checked={bg.pixelated} onChange={(v) => patch({ pixelated: v })} />}
          <Segmented
            value={bg.fit}
            options={[
              { value: 'cover', label: t('profileFitCover') },
              { value: 'tile', label: t('profileFitTile') },
            ]}
            onChange={(v) => patch({ fit: v })}
          />
          <Slider label={t('profileDim')} value={bg.dim} min={0} max={0.8} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch({ dim: v })} />
          <Slider label={t('profileBlur')} value={bg.blur} min={0} max={20} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patch({ blur: v })} />
        </>
      )}
    </div>
  );
}

function ColorsControls(props: { profile: ProfileData; editing: Editing }) {
  const { t, lang } = useI18n();
  const { profile, editing } = props;
  const patch = (value: Partial<ProfileData['colors']>) => editing.onChange({ ...profile, colors: { ...profile.colors, ...value } });
  const colors = profile.colors;
  return (
    <div className="stack-sm">
      <span className="h3">{t('profileSecColors')}</span>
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
            onClick={() => editing.onChange({ ...profile, background: { ...profile.background, ...p.background }, colors: { ...p.colors } })}
          >
            <span className="pf-palette-dot" style={{ background: p.colors.accent ?? '#7482ee' }} />
            {p.name[lang]}
          </button>
        ))}
      </div>
      <div className="row-wrap">
        <ColorField label={t('profileColorText')} value={colors.text} fallback="#2c2a27" onChange={(v) => patch({ text: v })} />
        <ColorField label={t('profileColorAccent')} value={colors.accent} fallback="#7482ee" onChange={(v) => patch({ accent: v })} />
        <ColorField label={t('profileColorPanel')} value={colors.panel} fallback="#ffffff" onChange={(v) => patch({ panel: v })} />
      </div>
      <Slider label={t('profilePanelOpacity')} value={colors.panelOpacity} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch({ panelOpacity: v })} />
      {hardToRead(profile) && <Note tone="error">{t('profileHardToRead')}</Note>}
    </div>
  );
}

/** How the panels look: a style, its fine tuning, and a 9-slice picture of your own. */
function PanelControls(props: { profile: ProfileData; editing: Editing }) {
  const { t } = useI18n();
  const { profile, editing } = props;
  const panels = profile.panels;
  const patch = (value: Partial<ProfileData['panels']>) => editing.onChange({ ...profile, panels: { ...panels, ...value } });
  const patchImage = (value: Partial<ProfileData['panels']['image']>) => patch({ image: { ...panels.image, ...value } });
  const img = panels.image;
  const tunable = panels.style === 'modern' || panels.style === 'notebook' || panels.style === 'outline';
  return (
    <div className="stack-sm">
      <span className="h3">{t('profileSecPanels')}</span>
      <div className="pf-panel-styles">
        {PANEL_STYLES.map((style) => (
          <button key={style} type="button" className="pf-panel-style" aria-pressed={panels.style === style} onClick={() => patch({ style })}>
            <span className="pf-panel-sample" data-panel-style={style} aria-hidden />
            {t(`profilePanelStyle_${style}`)}
          </button>
        ))}
      </div>
      {tunable && !img.asset && <Slider label={t('profilePanelRadius')} value={panels.radius} min={0} max={32} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patch({ radius: v })} />}
      {panels.style !== 'none' && !img.asset && (
        <>
          <Slider label={t('profilePanelBorder')} value={panels.borderWidth} min={0} max={8} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patch({ borderWidth: v })} />
          <div className="row-wrap">
            <ColorField label={t('profilePanelBorderColor')} value={panels.borderColor} fallback="#2c2a27" onChange={(v) => patch({ borderColor: v })} />
          </div>
        </>
      )}
      {panels.style !== 'none' && (
        <>
          <span className="tiny muted">{t('profilePanelShadow')}</span>
          <Segmented
            value={panels.shadow}
            options={[
              { value: 'none', label: t('profileShadowNone') },
              { value: 'soft', label: t('profileShadowSoft') },
              { value: 'hard', label: t('profileShadowHard') },
            ]}
            onChange={(v) => patch({ shadow: v })}
          />
          <Toggle label={t('profilePanelBlur')} checked={panels.blur} onChange={(v) => patch({ blur: v })} />
        </>
      )}
      <hr className="divider" />
      <span className="h3">{t('profilePanelImage')}</span>
      <div className="row-wrap">
        <Button
          size="sm"
          disabled={editing.uploading}
          onClick={async () => {
            const picked = await editing.pickImage();
            if (picked) patchImage({ asset: picked.id, pixelated: picked.pixelated });
          }}
        >
          {img.asset ? t('profileReplacePicture') : t('profilePickPicture')}
        </Button>
        {img.asset && (
          <Button size="sm" variant="ghost" onClick={() => patchImage({ asset: null })}>
            {t('remove')}
          </Button>
        )}
      </div>
      <span className="tiny muted">{t('profilePanelImageHint')}</span>
      {img.asset && (
        <>
          <Slider label={t('profilePanelSlice')} value={img.slice} min={1} max={128} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patchImage({ slice: v })} />
          <Slider label={t('profilePanelSliceWidth')} value={img.width} min={1} max={96} step={1} format={(v) => `${Math.round(v)} px`} onChange={(v) => patchImage({ width: v })} />
          <Segmented
            value={img.repeat}
            options={[
              { value: 'stretch', label: t('profileRepeatStretch') },
              { value: 'repeat', label: t('profileRepeatRepeat') },
              { value: 'round', label: t('profileRepeatRound') },
            ]}
            onChange={(v) => patchImage({ repeat: v })}
          />
          <Toggle label={t('profilePanelFill')} checked={img.fill} onChange={(v) => patchImage({ fill: v })} />
          <Toggle label={t('profilePixelated')} checked={img.pixelated} onChange={(v) => patchImage({ pixelated: v })} />
        </>
      )}
    </div>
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

/** Each text's font as a CSS variable on the profile (unset: the game's own). */
function fontVars(p: ProfileData): React.CSSProperties {
  const out: Record<string, string> = {};
  for (const [field, ref] of Object.entries(p.fonts)) {
    const stack = fontStack(ref);
    if (stack) out[`--pf-font-${field}`] = stack;
  }
  return out;
}

/** A text being edited with its «Аа» button, which opens the font list for that text. */
function FontRow(props: { field: ProfileFontField; pop: Pop; setPop(p: Pop): void; profile: ProfileData; editing: Editing; children: React.ReactNode }) {
  const { t } = useI18n();
  const key = `font:${props.field}` as const;
  const open = props.pop === key;
  const [chip, setChip] = useState<HTMLElement | null>(null);
  return (
    <div className="pf-font-row" data-field={props.field} data-open={open || undefined}>
      {props.children}
      <button ref={setChip} type="button" className="pf-font-chip" title={t(`profileFont_${props.field}`)} aria-expanded={open} onClick={() => props.setPop(open ? null : key)}>
        Аа
      </button>
      {open && (
        <Popover onClose={() => props.setPop(null)} className="pf-pop-font" anchor={chip} align="end">
          <FontPicker field={props.field} profile={props.profile} editing={props.editing} />
        </Popover>
      )}
    </div>
  );
}

/** Every font shown in itself; a click picks it for this one text. */
function FontPicker(props: { field: ProfileFontField; profile: ProfileData; editing: Editing }) {
  const { t } = useI18n();
  const { field, profile, editing } = props;
  const current = profile.fonts[field];
  useEffect(() => {
    for (const g of FONT_GROUPS) for (const f of g.fonts) void loadPreset(f.id);
  }, []);
  const choose = (ref: FontRef) => editing.onChange({ ...profile, fonts: { ...profile.fonts, [field]: ref } });
  const own = fontRefAsset(current);
  const item = (ref: FontRef, label: string, stack: string | null) => (
    <button key={ref} type="button" className="pf-font-item" aria-pressed={current === ref} style={{ fontFamily: stack ?? 'var(--font)' }} onClick={() => choose(ref)}>
      <span className="pf-font-name">{label}</span>
      <span className="pf-font-sample">Абв 12</span>
    </button>
  );
  return (
    <div className="stack-sm">
      <span className="h3">{t(`profileFont_${field}`)}</span>
      <div className="pf-font-list">
        {item('default', t('profileFontDefault'), null)}
        {own && item(current, t('profileFontOwn'), fontStack(current))}
        {FONT_GROUPS.map((g) => (
          <div key={g.id} className="pf-font-group">
            <span className="tiny muted">{t(`profileFontGroup_${g.id}`)}</span>
            {g.fonts.map((f) => item(`p:${f.id}`, f.family, fontStack(`p:${f.id}`)))}
          </div>
        ))}
      </div>
      <Button
        size="sm"
        disabled={editing.uploading}
        onClick={async () => {
          const id = await editing.pickFont();
          if (id) choose(`f:${id}`);
        }}
      >
        {t('profileFontUpload')}
      </Button>
      <span className="tiny muted">{t('profileFontUploadHint')}</span>
    </div>
  );
}
