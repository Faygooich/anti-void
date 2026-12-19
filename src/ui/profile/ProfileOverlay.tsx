import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../app/App';
import { shareLink } from '../../app/links';
import { MAX_IMAGE_BYTES, MAX_IMAGE_SIDE } from '../../config/character';
import { inspectImage } from '../../editor/imageValidation';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n } from '../../i18n';
import { BADGES_OPTIONAL_FOR, BLOCKS_MAX, IMAGES_MAX, MAX_FONT_BYTES, PIXEL_ART_MAX_SIDE, PROFILE_LIMITS, SHOWCASE_MAX, STAGE_MAX, TEXT_BLOCK_MAX, type ImagesBlock, type MatiasBlock, type ProfileBlock, type ProfileData, type ProfileFontField, type ProfileView, type RoomsBlock, type ShowcaseRoom, type StatsBlock, type TextBlock, type BadgeBlock, achievementKey, type AchievementsBlock, type EarnedAchievement } from '../../model/profile';
import { parseMarks } from '../../model/marks';
import { AtLink, MentionText } from '../links/AtLink';
import { temperamentName } from '../../model/profiles';
import type { CharacterData } from '../../types/character';
import { MatiaStage } from './MatiaStage';
import { spriteSourcePart } from '../../model/character';
import type { AssetStore } from '../../storage/AssetStore';
import { pickFile } from '../../utils/download';
import { copyText, useBusy, useStore } from '../hooks';
import { MatiaAvatar } from '../MatiaAvatar';
import { Button, Note, Segmented, Slider, Toggle } from '../primitives/controls';
import { InfoTip } from '../primitives/InfoTip';
import { Dialog } from '../primitives/Dialog';
import { fontStack, isUsableFont, registerFileFont, useProfileFonts } from './fonts';
import { AvatarPicture, frameExtra } from './AvatarPicture';
import { FrameGuide } from './guides';
import { BackgroundControls, ColorField, ColorsControls, FontList, PanelControls, type LookEditing, type Picked } from '../looks/LookControls';
import { AchievementCardView } from '../screens/game/RoomCards';
import { backgroundStyle, panelShape, panelVars, themeVars } from './looks';
import { DrawButton } from '../drawing/DrawDialog';
import { avatarFrameTemplate, frameScaleFor } from '../drawing/templates';
import { changeSticker, diffStickers, StickerComposer, StickerControls, StickerLayer, type StickerDraftState, type StickerToPlace } from './Stickers';
import { HEAD_ANCHOR, type Sticker, type StickerPlace } from '../../model/stickers';
import { Icon } from '../icons';
import { openReport } from '../report/reportStore';
import { ReportFlag } from '../report/ReportDialog';
import { BadgePlate } from '../badges/BadgePlate';
import { hangingIds } from '../../model/badges';
import { guideSticker } from '../../tutorial/startTutorial';

type Loaded = { username: string; view: ProfileView | null | 'error' };

/** As in profile-phone.css: a phone standing up gets a page of its own laid out for a finger; on its side, the PC window. */
const PHONE_QUERY = '(max-width: 760px) and (orientation: portrait)';
function usePhone(): boolean {
  const [phone, setPhone] = useState(() => matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const m = matchMedia(PHONE_QUERY);
    const on = () => setPhone(m.matches);
    on();
    m.addEventListener('change', on);
    return () => m.removeEventListener('change', on);
  }, []);
  return phone;
}

/** Editing in place: the draft and how to change it. */
interface Editing extends LookEditing {
  onChange(p: ProfileData): void;
}

/**
 * A player's profile: a big window over whatever is on screen (the room under it keeps going).
 * Steam-like: their background under the whole window, the avatar (with a frame) on the left,
 * the name, @nick, status and "since" next to it, the rest below on see-through panels.
 * Your own is edited right where it is: the texts are typed in place, a click on the avatar or
 * on the background opens its little panel, and a bar at the bottom saves or cancels.
 */
/** The save bar floats over the page's bottom; the page keeps as much room under its last block as the bar is tall (it wraps and grows on a narrow screen, a fixed number was too little). */
function padUnderBar(bar: HTMLDivElement | null) {
  if (!bar) return;
  const page = bar.previousElementSibling as HTMLElement | null;
  if (!page) return;
  const set = () => page.style.setProperty('--pf-bar-h', `${Math.ceil(bar.getBoundingClientRect().height)}px`);
  set();
  const ro = new ResizeObserver(set);
  ro.observe(bar);
}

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
  /** Stickers can be moved: from choosing «Стикеры» till another tab (its panel may be closed meanwhile). */
  const [arranging, setArranging] = useState(false);

  const username = open?.username ?? null;
  useEffect(() => {
    setDraft(null);
    setStickerDraft(null);
    setAskClose(false);
    setTab(null);
    setArranging(false);
    if (!username) return;
    let alive = true;
    // One fetched ahead (a player in the room) shows at once; the fresh one replaces it when it comes.
    const cached = app.cachedProfile(username);
    setLoaded(cached ? { username, view: cached } : null);
    void app.loadProfile(username).then((view) => alive && !(cached && view === 'error') && setLoaded({ username, view }));
    return () => {
      alive = false;
    };
  }, [app, username]);

  const view = loaded && loaded.username === username ? loaded.view : undefined;
  const own = !!username && backend?.account.username === username;
  // The tutorial: Церетэл's kiss lands on your own profile while it is open.
  const kiss = useStore(guideSticker);
  useEffect(() => {
    if (!kiss || !own || !loaded || !loaded.view || loaded.view === 'error' || loaded.view.stickers.some((s) => s.id === kiss.id)) return;
    setLoaded({ username: loaded.username, view: { ...loaded.view, stickers: [...loaded.view.stickers, kiss] } });
  }, [kiss, own, loaded]);
  // Opened in a room, the Матия reads the page meanwhile, or writes while the owner edits it.
  useBusy(app.game, draft ? 'write' : 'read', !!username);
  const closeRef = useRef<HTMLButtonElement>(null);
  useMoreBelow(closeRef, view);
  /** The owner's stickers while editing: those hanging, the archive (loaded when first needed), those removed. */
  const [stickerDraft, setStickerDraft] = useState<StickerDraftState | null>(null);
  const stickerChanges = stickerDraft && view && view !== 'error' ? diffStickers(view.stickers, stickerDraft) : null;
  const stickersDirty = !!stickerChanges && (stickerChanges.changed.length > 0 || stickerChanges.removed.length > 0);
  const dirty = (!!draft && !!view && view !== 'error' && JSON.stringify(draft) !== JSON.stringify(view.profile)) || stickersDirty;

  const save = async () => {
    if (!draft || !view || view === 'error') return;
    setSaving(true);
    let stickers = view.stickers;
    if (stickersDirty && stickerChanges) {
      const hanging = await app.saveStickers(stickerChanges);
      if (!hanging) return setSaving(false);
      stickers = hanging;
    }
    const saved = await app.saveProfile(draft);
    setSaving(false);
    if (!saved) {
      if (stickers !== view.stickers) setLoaded({ username: view.username, view: { ...view, stickers } });
      return;
    }
    setLoaded({ username: view.username, view: { ...view, profile: saved, stickers } });
    setStickerDraft(null);
    setDraft(null);
    setAskClose(false);
    setTab(null);
    setArranging(false);
    app.notify('profileSaved', undefined, 'done');
  };
  const cancel = () => {
    setDraft(null);
    setStickerDraft(null);
    setAskClose(false);
    setTab(null);
    setArranging(false);
  };
  const close = () => {
    if (dirty) setAskClose(true);
    else app.closeProfile();
  };

  /** Picks a picture (PNG, WebP, JPEG or GIF): its asset id, and pixel art when it is small. */
  const pickImage = async (): Promise<Picked | null> => {
    if (!app.persistence) return null;
    const file = await pickFile('image/png,image/webp,image/jpeg,image/gif');
    return file ? takeImage(file) : null;
  };
  /** Takes a picture file (a picked one or a drawing): its asset id, and pixel art when it is small. */
  const takeImage = async (file: File): Promise<Picked | null> => {
    if (!app.persistence) return null;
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

  const editing: Editing | null = draft ? { onChange: setDraft, pickImage, takeImage, assets: app.persistence?.assets ?? null, pickFont, uploading } : null;

  return (
    <Dialog open={!!open} onClose={close} label={t('profileTitle')} width={900} phone="own">
      <button ref={closeRef} type="button" className="profile-close" aria-label={t('close')} onClick={close}>
        <Icon name="close" />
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
            onRoomsChange={(rooms) => setLoaded({ username: view.username, view: { ...view, rooms } })}
            onMatiasChange={(matias) => setLoaded({ username: view.username, view: { ...view, matias } })}
            onStickersChange={(stickers) => setLoaded({ username: view.username, view: { ...view, stickers } })}
            view={view}
            profile={draft ?? view.profile}
            assets={app.persistence.assets}
            own={own}
            editing={editing}
            onEdit={() => {
              setDraft(structuredClone(view.profile));
              setStickerDraft({ hanging: structuredClone(view.stickers), archive: null, archiveBefore: [], removed: [] });
            }}
            arrange={
              draft && stickerDraft && arranging
                ? {
                    stickers: stickerDraft.hanging,
                    onChange: (st) => setStickerDraft(changeSticker(stickerDraft, st)),
                    onArchive: (st) => setStickerDraft({ ...stickerDraft, hanging: stickerDraft.hanging.filter((o) => o.id !== st.id), archive: [st, ...(stickerDraft.archive ?? [])] }),
                    onRemove: (st) => setStickerDraft({ ...stickerDraft, hanging: stickerDraft.hanging.filter((o) => o.id !== st.id), removed: [...stickerDraft.removed, st.id] }),
                  }
                : null
            }
          />
          {draft && (
            <div className="pf-savebar" role="toolbar" ref={padUnderBar}>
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
                    <button
                      key={id}
                      type="button"
                      className="pf-bar-tab"
                      aria-pressed={tab === id || (id === 'stickers' && arranging)}
                      onClick={() => {
                        setTab(tab === id ? null : id);
                        if (id === 'stickers') setArranging(true);
                        else if (tab !== id) setArranging(false);
                      }}
                    >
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
                  {tab === 'background' && <BackgroundControls look={draft} onChange={(l: ProfileData) => setDraft(l)} editing={editing!} />}
                  {tab === 'colors' && <ColorsControls look={draft} onChange={(l: ProfileData) => setDraft(l)} editing={editing!} />}
                  {tab === 'panels' && <PanelControls look={draft} onChange={(l: ProfileData) => setDraft(l)} editing={editing!} />}
                  {tab === 'stickers' && stickerDraft && <StickerControls profile={draft} editing={editing!} stickers={stickerDraft} onStickers={setStickerDraft} assets={app.persistence.assets} />}
                </Popover>
              )}
            </div>
          )}
        </>
      )}
    </Dialog>
  );
}

/** What popover of the page is open: the avatar's, a text's fonts, a block's pickers. */
type Pop = 'avatar' | 'more' | 'add-block' | `font:${ProfileFontField}` | `font:${ProfileFontField}:${string}` | `room-add:${string}` | `room-cover:${string}` | `matia-add:${string}` | `block-settings:${string}` | null;

const BAR_TABS = ['background', 'colors', 'panels', 'stickers'] as const;
type BarTab = (typeof BAR_TABS)[number];

/** Where popovers of the page go: a layer over the whole card, so no panel clips or covers them. */
const PopLayer = createContext<HTMLElement | null>(null);

function ProfilePage(props: {
  view: ProfileView;
  profile: ProfileData;
  assets: AssetStore;
  own: boolean;
  editing: Editing | null;
  onEdit(): void;
  arrange: React.ComponentProps<typeof StickerLayer>['arrange'];
  onRoomsChange(rooms: Record<string, ShowcaseRoom>): void;
  onMatiasChange(matias: Record<string, CharacterData>): void;
  onStickersChange(stickers: Sticker[]): void;
}) {
  const app = useApp();
  const { t, lang } = useI18n();
  const { view, profile, editing } = props;
  const serverUrl = useStore(app.serverUrl);
  const backend = useStore(app.backend);
  const [composing, setComposing] = useState(false);
  const [placing, setPlacing] = useState<StickerToPlace | null>(null);
  const [posting, setPosting] = useState(false);
  const [stickersHidden, setStickersHidden] = useState(false);
  useBusy(app.game, 'write', composing || !!placing);
  const me = backend?.account;
  const canSticker = props.own || view.profile.stickers.open;
  const stickTo = async (place: StickerPlace) => {
    if (!placing) return;
    setPosting(true);
    try {
      const meta = await props.assets.importFile(placing.blob, 'sticker.png', 'image');
      const r = await app.postSticker(view.username, { drawing: meta.id, caption: placing.caption, style: placing.style, place });
      if (!r) return;
      props.onStickersChange([...view.stickers.filter((s) => !r.archived.includes(s.id)), r.sticker]);
      setPlacing(null);
      setStickersHidden(false);
      app.notify('stickerStuck', undefined, 'done');
    } finally {
      setPosting(false);
    }
  };
  const togglePin = async (s: Sticker) => {
    const hanging = await app.saveStickers({ changed: [{ id: s.id, place: s.place, pinned: !s.pinned, hanging: true }], removed: [] });
    if (hanging) props.onStickersChange(hanging);
  };
  const removeSticker = async (s: Sticker) => {
    if (await app.deleteSticker(view.username, s.id)) props.onStickersChange(view.stickers.filter((o) => o.id !== s.id));
  };
  const [copied, setCopied] = useState(false);
  const [pop, setPop] = useState<Pop>(null);
  const [layer, setLayer] = useState<HTMLElement | null>(null);
  const [avatarAnchor, setAvatarAnchor] = useState<HTMLElement | null>(null);
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const phone = usePhone();
  const canReport = !props.own && !!me;
  const report = () => openReport({ ref: { kind: 'matia', username: view.username }, name: view.username });
  // On a phone the owner's sticker button and these two rarer ones wait behind «...».
  const stickerInMore = phone && props.own && canSticker;
  const hasMore = phone && (stickerInMore || canReport || view.stickers.length > 0);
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
      data-panel-shape={panelShape(panels)}
      data-panel-image={panels.image.asset && panelUrl ? '' : undefined}
      data-panel-blur={panels.blur ? undefined : 'off'}
      style={{ ...themeVars(profile), ...fontVars(profile), ...panelVars(panels, panelUrl) }}
    >
      {bg && <div className="pf-bg" style={bg} aria-hidden />}
      {profile.background.kind === 'image' && profile.background.dim > 0 && <div className="pf-dim" style={{ opacity: profile.background.dim }} aria-hidden />}
      <article className="pf-card">
        <header className="profile-head pf-panel" data-anchor={HEAD_ANCHOR}>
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
              profile.status && <p className="profile-status"><MentionText text={profile.status} /></p>
            )}
            {editing ? (
              <FontRow field="caption" pop={pop} setPop={setPop} profile={profile} editing={editing}>
                <span className="pf-caption tiny pf-muted">{t('profileSince', { date: since })}</span>
              </FontRow>
            ) : (
              <span className="pf-caption tiny pf-muted pf-since">{t('profileSince', { date: since })}</span>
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
                  {/* The same buttons as when looking, so nothing moves. */}
                  {canSticker && (
                    <Button size="sm" tabIndex={-1}>
                      {t('profileStickerAdd')}
                    </Button>
                  )}
                  {view.stickers.length > 0 && (
                    <Button size="sm" variant="ghost" tabIndex={-1}>
                      {t(stickersHidden ? 'profileStickersShow' : 'profileStickersHide', { n: view.stickers.length })}
                    </Button>
                  )}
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
                {canSticker && !stickerInMore && (
                  <Button size="sm" disabled={!!placing} onClick={() => setComposing(true)}>
                    {t('profileStickerAdd')}
                  </Button>
                )}
                {/* A complaint about their Матия (the pictures it is drawn from) goes to the staff. */}
                {canReport && !phone && (
                  <Button size="sm" variant="ghost" onClick={report}>
                    <Icon name="flag" /> {t('reportFlag')}
                  </Button>
                )}
                {view.stickers.length > 0 && !phone && (
                  <Button size="sm" variant="ghost" onClick={() => setStickersHidden(!stickersHidden)}>
                    {t(stickersHidden ? 'profileStickersShow' : 'profileStickersHide', { n: view.stickers.length })}
                  </Button>
                )}
                {hasMore && (
                  <span className="pf-more" ref={setMoreAnchor}>
                    <Button size="sm" variant="ghost" aria-label={t('moreActions')} aria-expanded={pop === 'more'} onClick={() => setPop(pop === 'more' ? null : 'more')}>
                      ...
                    </Button>
                  </span>
                )}
                {hasMore && pop === 'more' && (
                  <Popover onClose={() => setPop(null)} className="pf-pop-more" anchor={moreAnchor}>
                    <div className="stack-sm">
                      {stickerInMore && (
                        <button type="button" className="pf-block-kind" disabled={!!placing} onClick={() => (setPop(null), setComposing(true))}>
                          <strong>{t('profileStickerAdd')}</strong>
                        </button>
                      )}
                      {view.stickers.length > 0 && (
                        <button type="button" className="pf-block-kind" onClick={() => (setPop(null), setStickersHidden(!stickersHidden))}>
                          <strong>{t(stickersHidden ? 'profileStickersShow' : 'profileStickersHide', { n: view.stickers.length })}</strong>
                        </button>
                      )}
                      {canReport && (
                        <button type="button" className="pf-block-kind" onClick={() => (setPop(null), report())}>
                          <strong>{t('reportFlag')}</strong>
                        </button>
                      )}
                    </div>
                  </Popover>
                )}
              </div>
            )}
          </div>
        </header>
        <Blocks
          profile={profile}
          view={view}
          assets={props.assets}
          own={props.own}
          editing={editing}
          pop={pop}
          setPop={setPop}
          onRoomsChange={props.onRoomsChange}
          onMatiasChange={props.onMatiasChange}
        />
        <StickerLayer
          stickers={view.stickers}
          assets={props.assets}
          hidden={stickersHidden || !!editing}
          placing={editing ? null : placing}
          busy={posting}
          canDelete={(s) => props.own || s.authorId === me?.id || (!!me && me.role !== 'user')}
          onDelete={(s) => void removeSticker(s)}
          onPlace={(p) => void stickTo(p)}
          onCancelPlacing={() => setPlacing(null)}
          arrange={props.arrange}
          onTogglePin={props.own ? (st) => void togglePin(st) : undefined}
        />
        <div className="pf-pop-layer" ref={setLayer} />
      </article>
      <StickerComposer
        open={composing}
        onClose={() => setComposing(false)}
        onDone={(s) => {
          setComposing(false);
          setPlacing(s);
        }}
      />
    </div>
    </PopLayer.Provider>
  );
}

/**
 * Text typed right where it shows, in the same look; the count appears while typing. With
 * `fallback`, an empty field shows that text (what will be seen) until it is focused.
 */
function InlineText(props: { className: string; value: string; max: number; placeholder: string; multiline?: boolean; wrap?: boolean; title?: string; fallback?: string; onChange(v: string): void }) {
  const area = useRef<HTMLTextAreaElement>(null);
  const [focused, setFocused] = useState(false);
  const shown = !focused && !props.value && props.fallback ? props.fallback : props.value;
  // The field grows with its text, like the paragraph it stands in for.
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [props.value]);
  return (
    <span className="pf-inline-wrap">
      {props.multiline || props.wrap ? (
        <textarea
          ref={area}
          className={`pf-inline ${props.className}`}
          value={props.value}
          maxLength={props.max}
          placeholder={props.placeholder}
          aria-label={props.title ?? props.placeholder}
          rows={1}
          // `wrap`: one line of text that wraps like the words it stands for; Enter adds no line.
          onKeyDown={props.wrap ? (e) => e.key === 'Enter' && e.preventDefault() : undefined}
          onChange={(e) => props.onChange(props.wrap ? e.target.value.replace(/\s*\n\s*/g, ' ') : e.target.value)}
        />
      ) : (
        <input
          className={`pf-inline ${props.className}`}
          size={1}
          value={shown}
          maxLength={props.max}
          placeholder={props.placeholder}
          title={props.title}
          aria-label={props.title ?? props.placeholder}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => props.onChange(e.target.value.replace(/\n/g, ' '))}
        />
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
      if (root.current?.contains(el) || el.closest('.pf-avatar, .pf-font-chip, .pf-bar-tab, .pf-sticker, .pf-more')) return;
      // A window opened from it (a guide) is its own: clicks there leave it open.
      if (el.closest('.dialog-backdrop') !== root.current?.closest('.dialog-backdrop')) return;
      close.current();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc in a guide closes the guide first.
      if (document.querySelector('.guide')) return;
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
  const { t } = useI18n();
  useLayoutEffect(() => {
    const pop = root.current;
    const win = pop?.closest('.dialog-body');
    if (!pop || !win) return;
    // On a phone it is a sheet over the bottom bar, whatever opened it (profile-phone.css places it).
    if (matchMedia(PHONE_QUERY).matches) {
      const sheet = () => {
        const bar = win.querySelector('.pf-savebar')?.getBoundingClientRect().top ?? innerHeight;
        pop.style.maxHeight = `${Math.round(Math.min(innerHeight * 0.62, bar - 16))}px`;
        if (anchored) pop.style.bottom = `${Math.round(innerHeight - bar + 8)}px`;
      };
      sheet();
      addEventListener('resize', sheet);
      return () => removeEventListener('resize', sheet);
    }
    /**
     * Next to its anchor: below it, or above when below there is too little room before the save
     * bar (a «+ Блок» at the very bottom); never under the bar, and what doesn't fit scrolls inside.
     */
    const place = () => {
      if (!anchored || !props.anchor || !layer) return;
      const a = props.anchor.getBoundingClientRect();
      const l = layer.getBoundingClientRect();
      const w = win.getBoundingClientRect();
      const bar = win.querySelector('.pf-savebar');
      const floor = Math.min(w.bottom, bar ? bar.getBoundingClientRect().top : Infinity) - 10;
      // Never over the window's «×» (on a phone the popover opening upwards would reach it).
      const close = win.querySelector('.profile-close');
      const ceiling = Math.max(w.top, close ? close.getBoundingClientRect().bottom : -Infinity) + 10;
      const below = floor - a.bottom - 18;
      const above = a.top - ceiling - 18;
      pop.style.maxHeight = 'none';
      const natural = pop.offsetHeight;
      const up = below < Math.min(natural, 300) && above > below;
      pop.style.maxHeight = `${Math.max(120, Math.min(natural, up ? above : below))}px`;
      const left = props.align === 'end' ? a.right - l.left - pop.offsetWidth : a.left - l.left;
      pop.style.left = `${Math.max(0, Math.min(left, l.width - pop.offsetWidth))}px`;
      // 18 px apart: clear of what sticks out of the anchor (the frame's corner dot).
      pop.style.top = `${up ? a.top - l.top - 18 - pop.offsetHeight : a.bottom - l.top + 18}px`;
    };
    const fit = () => {
      if (anchored) return place();
      // Opens upwards from the bar: as tall as the window above it allows.
      const bar = win.querySelector('.pf-savebar');
      const close = win.querySelector('.profile-close');
      const w = win.getBoundingClientRect();
      const top = Math.max(w.top, close ? close.getBoundingClientRect().bottom - 8 : -Infinity);
      pop.style.maxHeight = `${Math.max(160, (bar ? bar.getBoundingClientRect().top : w.bottom) - top - 18)}px`;
    };
    if (anchored && props.anchor) {
      // Room below first: scroll the window so the anchor sits in its upper part, if it can.
      const top = props.anchor.getBoundingClientRect().bottom - win.getBoundingClientRect().top;
      if (top > win.clientHeight * 0.45) win.scrollBy({ top: top - 60 });
    }
    fit();
    win.addEventListener('scroll', fit);
    addEventListener('resize', fit);
    // The anchor can grow while it is open (a frame added to the avatar): follow it.
    const follow = new ResizeObserver(fit);
    if (anchored && props.anchor) follow.observe(props.anchor);
    return () => {
      win.removeEventListener('scroll', fit);
      removeEventListener('resize', fit);
      follow.disconnect();
    };
  }, [anchored, layer, props.anchor, props.align]);
  const node = (
    <div ref={root} className={`card pf-pop ${props.className}`} data-anchored={anchored || undefined} role="dialog" onClick={(e) => e.stopPropagation()}>
      <button type="button" className="pf-pop-close" aria-label={t('close')} onClick={props.onClose}>
        <Icon name="close" />
      </button>
      <div className="sk-scroll pf-pop-body">{props.children}</div>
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
  const box = useRef<HTMLDivElement>(null);
  const latest = useRef(props);
  latest.current = props;
  const extra = frameExtra(frame);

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
      style={{ ['--frame-extra' as string]: extra }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
    >
      <AvatarPicture
        avatar={avatar}
        frame={frame}
        assets={props.assets}
        fallback={<MatiaAvatar character={props.view.matia} assets={props.assets} className={props.view.matia && spriteSourcePart(props.view.matia, 'head').sprite.pixelArt ? 'pf-avatar-matia pixelated' : 'pf-avatar-matia'} />}
      />
      {props.editing && frame.asset && <span className="pf-frame-handle" style={{ right: `${-extra * 100}%`, bottom: `${-extra * 100}%` }} onPointerDown={resizeFrame} aria-hidden />}
      {props.editing && <span className="pf-avatar-edit" aria-hidden><Icon name="edit" /></span>}
    </div>
  );
}

function AvatarControls(props: { profile: ProfileData; editing: Editing }) {
  const { t } = useI18n();
  const [guide, setGuide] = useState(false);
  const { profile, editing } = props;
  const patch = <K extends 'avatar' | 'frame'>(key: K, value: Partial<ProfileData[K]>) => editing.onChange({ ...profile, [key]: { ...profile[key], ...value } });
  const upload = (apply: (picked: Picked) => void) => async () => {
    const picked = await editing.pickImage();
    if (picked) apply(picked);
  };
  const draw = (apply: (picked: Picked) => void) => async (file: File) => {
    const picked = await editing.takeImage(file);
    if (picked) apply(picked);
  };
  const base = (assetId: string | null) => (editing.assets ? { assets: editing.assets, assetId } : undefined);
  // The frame's own drawing editor: the avatar's place kept clear, the avatar through it, the result live.
  const avatarUrl = useAssetUrl(editing.assets as AssetStore, editing.assets ? profile.avatar.asset : null);
  const frameTemplate = useMemo(
    () => avatarFrameTemplate({ avatar: profile.avatar, avatarUrl, scale: profile.frame.scale, labels: { hole: t('drawTplHole'), preview: t('drawTplPreview') } }),
    [profile.avatar, avatarUrl, profile.frame.scale, t],
  );
  return (
    <div className="stack-sm">
      <span className="h3">{t('profileSecAvatar')}</span>
      <div className="row-wrap">
        <Button size="sm" disabled={editing.uploading} onClick={upload(({ id, pixelated }) => patch('avatar', { asset: id, zoom: 1, x: 0, y: 0, pixelated }))}>
          {profile.avatar.asset ? t('profileReplacePicture') : t('profilePickPicture')}
        </Button>
        <DrawButton smallAs="file" disabled={editing.uploading} base={base(profile.avatar.asset)} onFile={draw(({ id, pixelated }) => patch('avatar', { asset: id, zoom: 1, x: 0, y: 0, pixelated }))} />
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
      <span className="h3 field-label">
        {t('profileSecFrame')}
        <InfoTip id={[profile.frame.asset ? 'profileFrameDragHint' : 'profileFrameHint']} title={t('profileSecFrame')} />
      </span>
      <div className="row-wrap">
        <Button size="sm" disabled={editing.uploading} onClick={upload(({ id, pixelated }) => patch('frame', { asset: id, pixelated }))}>
          {profile.frame.asset ? t('profileReplacePicture') : t('profilePickPicture')}
        </Button>
        <DrawButton
          smallAs="file"
          disabled={editing.uploading}
          base={base(profile.frame.asset)}
          template={frameTemplate}
          startSize={{ w: 256, h: 256 }}
          canvasMax={512}
          onFile={draw(({ id, pixelated }) => patch('frame', { asset: id, pixelated, scale: frameScaleFor(profile.frame.scale) }))}
        />
        {profile.frame.asset && (
          <Button size="sm" variant="ghost" onClick={() => patch('frame', { asset: null })}>
            {t('remove')}
          </Button>
        )}
      </div>
      <button type="button" className="link-btn tiny guide-link" onClick={() => setGuide(true)}>
        {t('guideHowTo')}
      </button>
      <FrameGuide open={guide} onClose={() => setGuide(false)} />
      {profile.frame.asset && <Toggle label={t('profilePixelated')} checked={profile.frame.pixelated} onChange={(v) => patch('frame', { pixelated: v })} />}
      {profile.frame.asset && <Slider label={t('profileFrameSize')} value={profile.frame.scale} min={1} max={1.6} step={0.01} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => patch('frame', { scale: v })} />}
    </div>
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
/**
 * `scope` tells apart texts sharing one font (every block heading): only the «Аа» pressed opens
 * its list, though the font it picks is theirs together.
 */
function FontRow(props: { field: ProfileFontField; scope?: string; pop: Pop; setPop(p: Pop): void; profile: ProfileData; editing: Editing; children: React.ReactNode }) {
  const { t } = useI18n();
  const key: Pop = props.scope ? `font:${props.field}:${props.scope}` : `font:${props.field}`;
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
  return <FontList title={t(`profileFont_${field}`)} value={profile.fonts[field]} editing={editing} onChange={(ref) => editing.onChange({ ...profile, fonts: { ...profile.fonts, [field]: ref } })} />;
}

type BlocksProps = {
  profile: ProfileData;
  view: ProfileView;
  assets: AssetStore;
  own: boolean;
  editing: Editing | null;
  pop: Pop;
  setPop(p: Pop): void;
  onRoomsChange(rooms: Record<string, ShowcaseRoom>): void;
  onMatiasChange(matias: Record<string, CharacterData>): void;
};

const newBlockId = () => `b${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

/**
 * The blocks under the head, one column. While editing, each has a handle to drag it, ↑ ↓ and ✕
 * (drawn over its corner, taking no room), and «+ Блок» adds one at the end.
 */
function Blocks(props: BlocksProps) {
  const { t } = useI18n();
  const { profile, editing, view } = props;
  const blocks = profile.blocks;
  // The badges block stands among the others where the owner put it; for a guest only with badges hanging.
  const badgesOptional = view.username === BADGES_OPTIONAL_FOR;
  const badgesOff = badgesOptional && (profile.badgeBlock.hidden ?? true);
  const showBadges = !badgesOff && (props.own || hangingIds(profile.badgeBoard, view.badges.map((b) => b.id)).length > 0);
  const items: (ProfileBlock | 'badges')[] = [...blocks];
  if (showBadges) items.splice(Math.min(profile.badgeBlock.at, blocks.length), 0, 'badges');
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);
  const setItems = (next: (ProfileBlock | 'badges')[]) => {
    const at = next.indexOf('badges');
    editing?.onChange({ ...profile, blocks: next.filter((b): b is ProfileBlock => b !== 'badges'), badgeBlock: at < 0 ? profile.badgeBlock : { ...profile.badgeBlock, at } });
  };
  const setBlocks = (next: ProfileBlock[]) => editing?.onChange({ ...profile, blocks: next, badgeBlock: { ...profile.badgeBlock, at: Math.min(profile.badgeBlock.at, next.length) } });
  const move = (from: number, to: number) => {
    if (to < 0 || to >= items.length || from === to) return;
    const next = [...items];
    const [b] = next.splice(from, 1);
    next.splice(to, 0, b!);
    setItems(next);
  };

  /** Dragging by the handle: the block drops where the pointer is between the others. */
  const startDrag = (index: number, e: React.PointerEvent) => {
    e.preventDefault();
    const els = [...document.querySelectorAll<HTMLElement>('.pf-block')];
    const target = (y: number) => {
      let to = els.length - 1;
      for (let i = 0; i < els.length; i++) {
        const r = els[i]!.getBoundingClientRect();
        if (y < r.top + r.height / 2) {
          to = i > index ? i - 1 : i;
          break;
        }
      }
      return to;
    };
    setDrag({ from: index, to: index });
    const moveAt = (ev: PointerEvent) => setDrag({ from: index, to: target(ev.clientY) });
    const up = (ev: PointerEvent) => {
      removeEventListener('pointermove', moveAt);
      removeEventListener('pointerup', up);
      setDrag(null);
      move(index, target(ev.clientY));
    };
    addEventListener('pointermove', moveAt);
    addEventListener('pointerup', up);
  };

  const add = (type: ProfileBlock['type']) => {
    props.setPop(null);
    setBlocks([
      ...blocks,
      type === 'about'
        ? { id: 'about', type: 'about' }
        : type === 'matias'
          ? { id: newBlockId(), type: 'matias', title: '', matias: [] }
          : type === 'text'
            ? { id: newBlockId(), type: 'text', title: '', text: '', align: 'left' }
            : type === 'images'
              ? { id: newBlockId(), type: 'images', title: '', layout: 'grid', height: 240, fit: 'cover', images: [] }
              : type === 'stats'
                ? { id: newBlockId(), type: 'stats', title: '' }
                : type === 'achievements'
                  ? { id: newBlockId(), type: 'achievements', title: '', hidden: [] }
                  : { id: newBlockId(), type: 'rooms', title: '', rooms: [] },
    ]);
  };
  const hasAbout = blocks.some((b) => b.type === 'about');

  return (
    <div className="pf-blocks" data-dragging={drag ? '' : undefined}>
      {items.map((b, i) =>
        b === 'badges' ? (
          <BadgesBlockView key="badges" {...props} onRemove={badgesOptional ? () => editing?.onChange({ ...profile, badgeBlock: { ...profile.badgeBlock, hidden: true } }) : null} index={i} last={i === items.length - 1} drag={drag} onDrag={(e) => startDrag(i, e)} onMove={(to) => move(i, to)} />
        ) : (
        <section
          key={b.id}
          className="profile-section pf-panel pf-block"
          data-block={b.type}
          data-anchor={b.id}
          data-drag={drag?.from === i ? 'from' : undefined}
          data-drop={drag && drag.to === i && drag.from !== i ? (drag.to > drag.from ? 'after' : 'before') : undefined}
        >
          {editing && (
            <div className="pf-block-tools" role="toolbar">
              <button type="button" className="pf-block-tool pf-block-handle" title={t('profileBlockDrag')} onPointerDown={(e) => startDrag(i, e)}>
                <Icon name="grip" />
              </button>
              {(b.type === 'text' || b.type === 'images') && <BlockSettingsTool {...props} block={b} />}
              <button type="button" className="pf-block-tool" title={t('profileBlockUp')} disabled={i === 0} onClick={() => move(i, i - 1)}>
                <Icon name="up" />
              </button>
              <button type="button" className="pf-block-tool" title={t('profileBlockDown')} disabled={i === items.length - 1} onClick={() => move(i, i + 1)}>
                <Icon name="down" />
              </button>
              <button type="button" className="pf-block-tool" title={t('profileBlockRemove')} onClick={() => setBlocks(blocks.filter((o) => o !== b))}>
                <Icon name="close" />
              </button>
            </div>
          )}
          {b.type === 'about' ? (
            <AboutBlock {...props} />
          ) : b.type === 'matias' ? (
            <MatiasBlockView {...props} block={b} />
          ) : b.type === 'text' ? (
            <TextBlockView {...props} block={b} />
          ) : b.type === 'images' ? (
            <ImagesBlockView {...props} block={b} />
          ) : b.type === 'stats' ? (
            <StatsBlockView {...props} block={b} />
          ) : b.type === 'achievements' ? (
            <AchievementsBlockView {...props} block={b} />
          ) : (
            <RoomsBlockView {...props} block={b} index={blocks.indexOf(b)} />
          )}
        </section>
        ),
      )}
      {editing && blocks.length < BLOCKS_MAX && (
        <div className="pf-add-block">
          <button ref={setAddAnchor} type="button" className="pf-add-block-btn" onClick={() => props.setPop(props.pop === 'add-block' ? null : 'add-block')}>
            + {t('profileAddBlock')}
          </button>
          {props.pop === 'add-block' && (
            <Popover onClose={() => props.setPop(null)} className="pf-pop-add" anchor={addAnchor}>
              <div className="stack-sm">
                <span className="h3">{t('profileAddBlock')}</span>
                {badgesOff && (
                  <button type="button" className="pf-block-kind" onClick={() => { props.setPop(null); editing?.onChange({ ...profile, badgeBlock: { ...profile.badgeBlock, hidden: false } }); }}>
                    <strong>{t('profileBadges')}</strong>
                  </button>
                )}
                <button type="button" className="pf-block-kind" onClick={() => add('rooms')}>
                  <strong>{t('profileBlock_rooms')}</strong>
                  <span className="tiny muted">{t('profileBlockHint_rooms')}</span>
                </button>
                <button type="button" className="pf-block-kind" onClick={() => add('matias')}>
                  <strong>{t('profileBlock_matias')}</strong>
                  <span className="tiny muted">{t('profileBlockHint_matias')}</span>
                </button>
                <button type="button" className="pf-block-kind" onClick={() => add('text')}>
                  <strong>{t('profileBlock_text')}</strong>
                  <span className="tiny muted">{t('profileBlockHint_text')}</span>
                </button>
                <button type="button" className="pf-block-kind" onClick={() => add('images')}>
                  <strong>{t('profileBlock_images')}</strong>
                  <span className="tiny muted">{t('profileBlockHint_images')}</span>
                </button>
                {!blocks.some((b) => b.type === 'stats') && (
                  <button type="button" className="pf-block-kind" onClick={() => add('stats')}>
                    <strong>{t('profileBlock_stats')}</strong>
                    <span className="tiny muted">{t('profileBlockHint_stats')}</span>
                  </button>
                )}
                {!blocks.some((b) => b.type === 'achievements') && (
                  <button type="button" className="pf-block-kind" onClick={() => add('achievements')}>
                    <strong>{t('profileBlock_achievements')}</strong>
                    <span className="tiny muted">{t('profileBlockHint_achievements')}</span>
                  </button>
                )}
                {!hasAbout && (
                  <button type="button" className="pf-block-kind" onClick={() => add('about')}>
                    <strong>{t('profileAbout')}</strong>
                    <span className="tiny muted">{t('profileBlockHint_about')}</span>
                  </button>
                )}
              </div>
            </Popover>
          )}
        </div>
      )}
    </div>
  );
}

function AboutBlock(props: BlocksProps) {
  const { t } = useI18n();
  const { profile, editing } = props;
  return (
    <>
      {editing ? (
        <FontRow field="heading" scope="about" pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
          <h3 className="h3 pf-heading">{t('profileAbout')}</h3>
        </FontRow>
      ) : (
        <h3 className="h3 pf-heading">{t('profileAbout')}</h3>
      )}
      {editing ? (
        <FontRow field="about" pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
          <InlineText className="profile-about" multiline value={profile.about} max={PROFILE_LIMITS.about} placeholder={t('profileAboutPlaceholder')} onChange={(v) => editing.onChange({ ...profile, about: v })} />
        </FontRow>
      ) : profile.about ? (
        /* User text: always a text node, never HTML. */
        <p className="profile-about"><MentionText text={profile.about} /></p>
      ) : (
        <span className="pf-muted small">{props.own ? t('profileAboutEmptyOwn') : t('profileAboutEmpty')}</span>
      )}
    </>
  );
}

/** A showcase of subspaces: cards with a cover, the name, how many came, a line of the owner's and «Войти». */
function RoomsBlockView(props: BlocksProps & { block: RoomsBlock; index: number }) {
  const app = useApp();
  const { t } = useI18n();
  const { profile, editing, block } = props;
  const lists = useStore(app.subspaces);
  const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);
  const setBlock = (next: RoomsBlock) => editing?.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? next : b)) });
  const addKey = `room-add:${block.id}` as const;
  const title = block.title || t('profileRoomsTitle');

  // Only showcased rooms this viewer may see; while editing, a hidden or gone one shows as such.
  const cards = block.rooms.filter((r) => editing || props.view.rooms[r.id]);
  if (!editing && cards.length === 0) return <RoomsHeading {...props} title={title} />;

  // What can be added: your own subspaces and those you co-edit, not in this showcase yet.
  const candidates = lists ? [...lists.mine, ...lists.shared.filter((s) => s.role === 'editor')].filter((s) => !block.rooms.some((r) => r.id === s.id)) : null;
  const addRoom = (id: string) => {
    const s = [...(lists?.mine ?? []), ...(lists?.shared ?? [])].find((x) => x.id === id);
    if (s) props.onRoomsChange({ ...props.view.rooms, [s.id]: { id: s.id, handle: s.handle, name: s.name, owner: s.owner, cover: s.cover ?? null, visits: s.visits, drawings: s.drawings, online: s.online } });
    setBlock({ ...block, rooms: [...block.rooms, { id, note: '' }] });
    props.setPop(null);
  };

  return (
    <>
      <RoomsHeading {...props} title={title} />
      <div className="pf-rooms">
        {cards.map((r, i) => (
          <RoomCard
            key={r.id}
            {...props}
            entry={r}
            room={props.view.rooms[r.id] ?? null}
            first={i === 0}
            last={i === cards.length - 1}
            onChange={(entry) => setBlock({ ...block, rooms: block.rooms.map((x) => (x.id === r.id ? entry : x)) })}
            onMove={(d) => {
              const k = block.rooms.findIndex((x) => x.id === r.id);
              const next = [...block.rooms];
              const [e] = next.splice(k, 1);
              next.splice(Math.max(0, Math.min(next.length, k + d)), 0, e!);
              setBlock({ ...block, rooms: next });
            }}
            onRemove={() => setBlock({ ...block, rooms: block.rooms.filter((x) => x.id !== r.id) })}
          />
        ))}
        {editing && block.rooms.length < SHOWCASE_MAX && (
          <div className="pf-room pf-room-add">
            <button
              ref={setAddAnchor}
              type="button"
              className="pf-room-add-btn"
              onClick={() => {
                if (props.pop !== addKey) void app.refreshSubspaces();
                props.setPop(props.pop === addKey ? null : addKey);
              }}
            >
              + {t('profileRoomsAdd')}
            </button>
            {props.pop === addKey && (
              <Popover onClose={() => props.setPop(null)} className="pf-pop-rooms" anchor={addAnchor}>
                <div className="stack-sm">
                  <span className="h3 field-label">
                    {t('profileRoomsAdd')}
                    <InfoTip id={['profileRoomsWho']} title={t('profileRoomsAdd')} />
                  </span>
                  {!candidates && <span className="small muted">{t('loading')}</span>}
                  {candidates && candidates.length === 0 && <span className="small muted">{t('profileRoomsNone')}</span>}
                  {candidates?.map((s) => (
                    <button key={s.id} type="button" className="pf-room-pick" onClick={() => addRoom(s.id)}>
                      <strong className="ellipsis">{s.name}</strong>
                      <span className="tiny muted mono">
                        @{s.handle}
                        {s.role === 'editor' ? ` · ${t('role_editor')}` : ''}
                      </span>
                    </button>
                  ))}
                </div>
              </Popover>
            )}
          </div>
        )}
      </div>
    </>
  );
}

function RoomsHeading(props: BlocksProps & { block: RoomsBlock; title: string }) {
  const { t } = useI18n();
  const { editing, profile, block } = props;
  if (!editing) return <h3 className="h3 pf-heading">{props.title}</h3>;
  return (
    <FontRow field="heading" scope={block.id} pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
      <InlineText
        className="h3 pf-heading"
        value={block.title}
        // Unfocused, an empty title shows as it will be seen (the default one), not as a grey hint.
        fallback={t('profileRoomsTitle')}
        max={60}
        placeholder={t('profileRoomsTitle')}
        onChange={(v) => editing.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? { ...block, title: v } : b)) })}
      />
    </FontRow>
  );
}

function RoomCard(
  props: BlocksProps & {
    block: RoomsBlock;
    entry: RoomsBlock['rooms'][number];
    room: ShowcaseRoom | null;
    first: boolean;
    last: boolean;
    onChange(entry: RoomsBlock['rooms'][number]): void;
    onMove(delta: number): void;
    onRemove(): void;
  },
) {
  const app = useApp();
  const { t } = useI18n();
  const backend = useStore(app.backend);
  const { room, entry, editing } = props;
  const cover = useAssetUrl(props.assets, room?.cover ?? null);
  const [coverAnchor, setCoverAnchor] = useState<HTMLElement | null>(null);
  const coverKey = `room-cover:${props.block.id}:${entry.id}` as const;
  const enter = () => {
    if (!room) return;
    app.closeProfile();
    app.requestEnter(`@${room.handle}`, null);
  };
  const setCover = async (asset: string | null) => {
    if (!room || !(await app.setRoomCover(room.id, asset))) return;
    props.onRoomsChange({ ...props.view.rooms, [room.id]: { ...room, cover: asset } });
    app.notify('coverSaved', undefined, 'done');
  };
  return (
    <article className="pf-room" data-missing={room ? undefined : ''}>
      <div className="pf-room-cover">
        {cover ? <img src={cover} alt="" draggable={false} /> : <span className="pf-room-letter">{(room?.name ?? '?').slice(0, 1).toUpperCase()}</span>}
        {room && room.online > 0 && (
          <span className="pf-room-online">
            <span className="dot" data-status="online" /> {room.online}
          </span>
        )}
        {editing && (
          <div className="pf-room-tools">
            <button type="button" className="pf-block-tool" title={t('profileRoomLeft')} disabled={props.first} onClick={() => props.onMove(-1)}>
              <Icon name="left" />
            </button>
            <button type="button" className="pf-block-tool" title={t('profileRoomRight')} disabled={props.last} onClick={() => props.onMove(1)}>
              <Icon name="right" />
            </button>
            {room && (
              <button ref={setCoverAnchor} type="button" className="pf-block-tool" title={t('profileRoomCover')} onClick={() => props.setPop(props.pop === coverKey ? null : coverKey)}>
                <Icon name="cover" />
              </button>
            )}
            <button type="button" className="pf-block-tool" title={t('profileRoomRemove')} onClick={props.onRemove}>
              <Icon name="close" />
            </button>
          </div>
        )}
        {room && !editing && backend && backend.account.username !== room.owner && (
          <ReportFlag className="pf-room-flag" ask={{ ref: { kind: 'subspace', id: room.id }, name: room.handle }} />
        )}
        {editing && props.pop === coverKey && room && (
          <Popover onClose={() => props.setPop(null)} className="pf-pop-cover" anchor={coverAnchor} align="end">
            <div className="stack-sm">
              <span className="h3 field-label">
                {t('profileRoomCover')}
                <InfoTip id={['profileRoomCoverHint']} title={t('profileRoomCover')} />
              </span>
              <div className="row-wrap">
                <Button
                  size="sm"
                  disabled={editing.uploading}
                  onClick={async () => {
                    const picked = await editing.pickImage();
                    if (picked) await setCover(picked.id);
                  }}
                >
                  {room.cover ? t('profileReplacePicture') : t('profilePickPicture')}
                </Button>
                <DrawButton
                  disabled={editing.uploading}
                  base={editing.assets ? { assets: editing.assets, assetId: room.cover } : undefined}
                  onFile={async (file) => {
                    const picked = await editing.takeImage(file);
                    if (picked) await setCover(picked.id);
                  }}
                />
                {room.cover && (
                  <Button size="sm" variant="ghost" onClick={() => void setCover(null)}>
                    {t('remove')}
                  </Button>
                )}
              </div>
            </div>
          </Popover>
        )}
      </div>
      <div className="pf-room-body">
        {room ? (
          <>
            <strong className="pf-room-name ellipsis">{room.name}</strong>
            <span className="tiny pf-muted pf-caption ellipsis">
              @{room.handle}
              {room.owner && room.owner !== props.view.username ? ` · ${t('profileRoomOf', { owner: room.owner })}` : ''}
            </span>
            <span className="tiny pf-muted pf-caption">
              {t('visitsCount', { count: room.visits })} · {t('profileRoomDrawings', { count: room.drawings })}
            </span>
          </>
        ) : (
          <span className="small pf-muted">{t('profileRoomGone')}</span>
        )}
        {editing ? (
          <InlineText className="pf-room-note" wrap value={entry.note} max={80} placeholder={t('profileRoomNote')} onChange={(v) => props.onChange({ ...entry, note: v })} />
        ) : (
          entry.note && <p className="pf-room-note">{entry.note}</p>
        )}
        {room && (
          // While editing it stays in sight as it will be (and does nothing).
          <Button size="sm" variant="primary" className="pf-room-enter" tabIndex={editing ? -1 : undefined} onClick={editing ? undefined : enter}>
            {t('profileRoomEnter')}
          </Button>
        )}
      </div>
    </article>
  );
}

/** A temperament's name for a Матия, in the page's language. */
const temperName = temperamentName;

/**
 * «Мои Матии»: the chosen Матии together on a live stage, and under each of them its name, its
 * temperament, a mark on the one played now and a line of the owner's. While editing: ← → ✕ and
 * «+ Матия» from the player's own.
 */
function MatiasBlockView(props: BlocksProps & { block: MatiasBlock }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const { profile, editing, block, view } = props;
  const mine = useStore(app.matias);
  const [addAnchor, setAddAnchor] = useState<HTMLElement | null>(null);
  const setBlock = (next: MatiasBlock) => editing?.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? next : b)) });
  const addKey = `matia-add:${block.id}` as const;
  const chosen = block.matias.map((entry) => ({ entry, character: view.matias[entry.id] ?? null })).filter((x) => editing || x.character);
  const onStage = chosen.flatMap((x) => (x.character ? [x.character] : []));
  const candidates = mine.filter((c) => !block.matias.some((m) => m.id === c.id));
  const add = (c: CharacterData) => {
    props.onMatiasChange({ ...view.matias, [c.id]: c });
    setBlock({ ...block, matias: [...block.matias, { id: c.id, note: '' }] });
    props.setPop(null);
  };
  const move = (id: string, d: number) => {
    const k = block.matias.findIndex((m) => m.id === id);
    const next = [...block.matias];
    const [e] = next.splice(k, 1);
    next.splice(Math.max(0, Math.min(next.length, k + d)), 0, e!);
    setBlock({ ...block, matias: next });
  };

  const heading = editing ? (
    <FontRow field="heading" scope={block.id} pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
      <InlineText
        className="h3 pf-heading"
        value={block.title}
        fallback={t('profileMatiasTitle')}
        max={60}
        placeholder={t('profileMatiasTitle')}
        onChange={(v) => setBlock({ ...block, title: v })}
      />
    </FontRow>
  ) : (
    <h3 className="h3 pf-heading">{block.title || t('profileMatiasTitle')}</h3>
  );

  return (
    <>
      {heading}
      {onStage.length > 0 && <MatiaStage matias={onStage} assets={props.assets} />}
      {chosen.length > 0 && (
        <div className="pf-stage-labels" style={{ gridTemplateColumns: `repeat(${Math.max(1, chosen.length)}, minmax(0, 1fr))` }}>
          {chosen.map(({ entry, character }, i) => (
            <div key={entry.id} className="pf-stage-label" data-missing={character ? undefined : ''}>
              {character ? (
                <>
                  <strong className="pf-stage-name ellipsis matia-name">{character.name}</strong>
                  <span className="tiny pf-muted pf-caption ellipsis">{temperName(character, lang)}</span>
                </>
              ) : (
                <span className="tiny pf-muted">{t('profileMatiaGone')}</span>
              )}
              {editing ? (
                <InlineText className="pf-stage-note" wrap value={entry.note} max={80} placeholder={t('profileMatiaNote')} onChange={(v) => setBlock({ ...block, matias: block.matias.map((m) => (m.id === entry.id ? { ...m, note: v } : m)) })} />
              ) : (
                entry.note && <p className="pf-stage-note">{entry.note}</p>
              )}
              {editing && (
                <div className="pf-stage-tools">
                  <button type="button" className="pf-block-tool" title={t('profileRoomLeft')} disabled={i === 0} onClick={() => move(entry.id, -1)}>
                    <Icon name="left" />
                  </button>
                  <button type="button" className="pf-block-tool" title={t('profileRoomRight')} disabled={i === chosen.length - 1} onClick={() => move(entry.id, 1)}>
                    <Icon name="right" />
                  </button>
                  <button type="button" className="pf-block-tool" title={t('profileMatiaRemove')} onClick={() => setBlock({ ...block, matias: block.matias.filter((m) => m.id !== entry.id) })}>
                    <Icon name="close" />
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
      {editing && chosen.length === 0 && <span className="small pf-muted">{t('profileMatiasEmpty')}</span>}
      {editing && block.matias.length < STAGE_MAX && (
        <div className="pf-stage-add">
          <button ref={setAddAnchor} type="button" className="pf-add-block-btn" onClick={() => props.setPop(props.pop === addKey ? null : addKey)}>
            + {t('profileMatiaAdd')}
          </button>
          {props.pop === addKey && (
            <Popover onClose={() => props.setPop(null)} className="pf-pop-matias" anchor={addAnchor}>
              <div className="stack-sm">
                <span className="h3">{t('profileMatiaAdd')}</span>
                {candidates.length === 0 && <span className="small muted">{t('profileMatiasNone')}</span>}
                {candidates.map((c) => (
                  <button key={c.id} type="button" className="pf-matia-pick" onClick={() => add(c)}>
                    <MatiaAvatar character={c} assets={props.assets} className="pf-matia-pick-avatar" />
                    <span className="stack-sm" style={{ gap: 0, minWidth: 0 }}>
                      <strong className="ellipsis matia-name">{c.name}</strong>
                      <span className="tiny muted">{temperName(c, lang)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </Popover>
          )}
        </div>
      )}
    </>
  );
}

/** A block title typed in place (optional: an empty one shows nothing when viewed). */
function BlockTitle(props: BlocksProps & { block: TextBlock | ImagesBlock }) {
  const { t } = useI18n();
  const { editing, profile, block } = props;
  const setTitle = (title: string) => editing?.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? { ...block, title } : b)) });
  if (!editing) return block.title ? <h3 className="h3 pf-heading">{block.title}</h3> : null;
  return (
    <FontRow field="heading" scope={block.id} pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
      <InlineText className="h3 pf-heading" value={block.title} max={60} placeholder={t('profileBlockTitleOptional')} onChange={setTitle} />
    </FontRow>
  );
}

/** «Статистика»: the player's numbers as tiles. */
function StatsBlockView(props: BlocksProps & { block: StatsBlock }) {
  const { t, lang } = useI18n();
  const { editing, profile, block, view } = props;
  const s = view.stats;
  const days = Math.max(1, Math.floor((Date.now() - Date.parse(view.createdAt)) / 86_400_000));
  const hours = s.playedSeconds / 3600;
  const fmt = (n: number) => n.toLocaleString(lang === 'ru' ? 'ru-RU' : 'en-GB', { maximumFractionDigits: n < 10 ? 1 : 0 });
  const tiles: [string, string][] = [
    [fmt(s.rooms), t('stat_rooms')],
    [fmt(s.guests), t('stat_guests')],
    [fmt(s.drawings), t('stat_drawings')],
    [fmt(s.stickers), t('stat_stickers')],
    [hours > 0 && hours < 1 ? '<1' : fmt(hours), t('stat_hours')],
    [fmt(s.matias), t('stat_matias')],
    [fmt(days), t('stat_days')],
  ];
  const setTitle = (title: string) => editing?.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? { ...block, title } : b)) });
  return (
    <>
      {editing ? (
        <FontRow field="heading" scope={block.id} pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
          <InlineText className="h3 pf-heading" value={block.title} max={60} placeholder={t('profileBlock_stats')} fallback={t('profileBlock_stats')} onChange={setTitle} />
        </FontRow>
      ) : (
        <h3 className="h3 pf-heading">{block.title || t('profileBlock_stats')}</h3>
      )}
      <dl className="pf-stats">
        {tiles.map(([value, label]) => (
          <div key={label} className="pf-stat">
            <dt className="pf-caption tiny pf-muted">{label}</dt>
            <dd className="pf-stat-value">{value}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

/** One earned achievement: the very card it came in at the top of the screen (in the look its room gave it), the day under it. */
function AchievementRow(props: { achievement: EarnedAchievement; assets: AssetStore; off: boolean; date: string; children?: React.ReactNode }) {
  return (
    <li className="pf-ach" data-off={props.off || undefined}>
      <AchievementCardView achievement={props.achievement} assets={props.assets} date={props.date} still />
      {props.children}
    </li>
  );
}

/**
 * «Достижения»: what the player earned in subspaces, grouped by room, newest first. While editing,
 * the eye beside a room or an achievement hides it from everyone else.
 */
function AchievementsBlockView(props: BlocksProps & { block: AchievementsBlock }) {
  const { t, lang } = useI18n();
  const { editing, profile, block, view } = props;
  const hidden = new Set(block.hidden);
  const setBlock = (next: AchievementsBlock) => editing?.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? next : b)) });
  const toggle = (key: string) => setBlock({ ...block, hidden: hidden.has(key) ? block.hidden.filter((k) => k !== key) : [...block.hidden, key] });
  const date = (iso: string) => new Date(iso).toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  // Rooms in the order of their newest achievement (the list comes newest first).
  const rooms = new Map<string, EarnedAchievement[]>();
  for (const a of view.achievements) {
    const off = hidden.has(a.roomId) || hidden.has(achievementKey(a));
    if (off && !editing) continue;
    rooms.set(a.roomId, [...(rooms.get(a.roomId) ?? []), a]);
  }
  const setTitle = (title: string) => setBlock({ ...block, title });
  return (
    <>
      {editing ? (
        <FontRow field="heading" scope={block.id} pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
          <InlineText className="h3 pf-heading" value={block.title} max={60} placeholder={t('profileBlock_achievements')} fallback={t('profileBlock_achievements')} onChange={setTitle} />
        </FontRow>
      ) : (
        <h3 className="h3 pf-heading">{block.title || t('profileBlock_achievements')}</h3>
      )}
      {rooms.size === 0 && <p className="pf-caption tiny pf-muted">{t(view.achievements.length && props.own ? 'profileAchAllHidden' : props.own ? 'profileAchievementsNoneOwn' : 'profileAchievementsNone')}</p>}
      <div className="pf-ach-rooms">
        {[...rooms].map(([roomId, list]) => {
          const roomOff = hidden.has(roomId);
          return (
            <section key={roomId} className="pf-ach-room" data-off={roomOff || undefined}>
              <div className="pf-ach-room-head">
                <span className="pf-ach-room-name">{list[0]!.roomName}</span>
                {list[0]!.handle && <AtLink name={list[0]!.handle} />}
                {editing && (
                  <button type="button" className="pf-ach-eye" aria-pressed={!roomOff} title={roomOff ? t('profileAchShow') : t('profileAchHideRoom')} onClick={() => toggle(roomId)}>
                    <Icon name="eye" /> {roomOff ? t('profileAchHidden') : t('profileAchShown')}
                  </button>
                )}
              </div>
              <ul className="pf-ach-list">
                {list.map((a) => {
                  const off = hidden.has(achievementKey(a));
                  return (
                    <AchievementRow key={a.id} achievement={a} assets={props.assets} off={off} date={date(a.earnedAt)}>
                      {editing && !roomOff && (
                        <button type="button" className="pf-ach-eye" aria-pressed={!off} title={off ? t('profileAchShow') : t('profileAchHide')} onClick={() => toggle(achievementKey(a))}>
                          <Icon name="eye" />
                        </button>
                      )}
                    </AchievementRow>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
}

/** Text with its simple marks: **bold**, *italic*, ~~struck~~ and @names as links in the game. */
function RichText(props: { text: string; className?: string; align?: 'left' | 'center' | 'right' }) {
  return (
    <p className={props.className} style={props.align && props.align !== 'left' ? { textAlign: props.align } : undefined}>
      {parseMarks(props.text).map((m, i) =>
        m.kind === 'text' ? (
          m.text
        ) : m.kind === 'bold' ? (
          <strong key={i}>{m.text}</strong>
        ) : m.kind === 'italic' ? (
          <em key={i}>{m.text}</em>
        ) : m.kind === 'strike' ? (
          <s key={i}>{m.text}</s>
        ) : (
          <AtLink key={i} name={m.name} />
        ),
      )}
    </p>
  );
}

/** «Текст»: a title and marked-up text in the about font, aligned as the owner wants. */
function TextBlockView(props: BlocksProps & { block: TextBlock }) {
  const { t } = useI18n();
  const { editing, profile, block } = props;
  const setText = (text: string) => editing?.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? { ...block, text } : b)) });
  return (
    <>
      <BlockTitle {...props} block={block} />
      {editing ? (
        <>
          <FontRow field="about" scope={block.id} pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
            <InlineText className="profile-about pf-text-body" multiline value={block.text} max={TEXT_BLOCK_MAX} placeholder={t('profileTextPlaceholder')} onChange={setText} />
          </FontRow>
          <span className="tiny pf-muted pf-marks-hint">{t('profileTextMarks')}</span>
        </>
      ) : block.text ? (
        <RichText className="profile-about pf-text-body" text={block.text} align={block.align} />
      ) : null}
    </>
  );
}

/** «Картинки»: up to 6 pictures or GIFs with captions; a click shows one over the whole screen. */
function ImagesBlockView(props: BlocksProps & { block: ImagesBlock }) {
  const { t } = useI18n();
  const { editing, profile, block } = props;
  const [shown, setShown] = useState<number | null>(null);
  const setBlock = (next: ImagesBlock) => editing?.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? next : b)) });
  const move = (k: number, d: number) => {
    const next = [...block.images];
    const [e] = next.splice(k, 1);
    next.splice(Math.max(0, Math.min(next.length, k + d)), 0, e!);
    setBlock({ ...block, images: next });
  };
  const add = async () => {
    const picked = await editing?.pickImage();
    if (picked) setBlock({ ...block, images: [...block.images, { asset: picked.id, caption: '', pixelated: picked.pixelated }] });
  };
  return (
    <>
      <BlockTitle {...props} block={block} />
      <div className="pf-images" data-layout={block.layout} style={{ ['--pf-img-h' as string]: `${block.height}px` }}>
        {block.images.map((img, k) => (
          <figure key={`${img.asset}-${k}`} className="pf-image">
            <BlockPicture assets={props.assets} asset={img.asset} pixelated={img.pixelated} fit={block.fit} onOpen={editing ? undefined : () => setShown(k)} />
            {editing && (
              <div className="pf-room-tools">
                <button type="button" className="pf-block-tool" title={t('profileRoomLeft')} disabled={k === 0} onClick={() => move(k, -1)}>
                  <Icon name="left" />
                </button>
                <button type="button" className="pf-block-tool" title={t('profileRoomRight')} disabled={k === block.images.length - 1} onClick={() => move(k, 1)}>
                  <Icon name="right" />
                </button>
                <button
                  type="button"
                  className="pf-block-tool"
                  title={t('profilePixelated')}
                  aria-pressed={img.pixelated}
                  onClick={() => setBlock({ ...block, images: block.images.map((x, i) => (i === k ? { ...x, pixelated: !x.pixelated } : x)) })}
                >
                  <Icon name="pixels" />
                </button>
                <button type="button" className="pf-block-tool" title={t('remove')} onClick={() => setBlock({ ...block, images: block.images.filter((_, i) => i !== k) })}>
                  <Icon name="close" />
                </button>
              </div>
            )}
            {editing ? (
              <InlineText
                className="pf-image-caption pf-caption"
                wrap
                value={img.caption}
                max={80}
                placeholder={t('profileImageCaption')}
                onChange={(v) => setBlock({ ...block, images: block.images.map((x, i) => (i === k ? { ...x, caption: v } : x)) })}
              />
            ) : (
              img.caption && <figcaption className="pf-image-caption pf-caption"><MentionText text={img.caption} /></figcaption>
            )}
          </figure>
        ))}
        {editing && block.images.length < IMAGES_MAX && (
          <div className="pf-image pf-image-add-wrap">
            <button type="button" className="pf-image-add" disabled={editing.uploading} onClick={() => void add()}>
              + {t('profileImageAdd')}
            </button>
            <DrawButton
              smallAs="file"
              disabled={editing.uploading}
              onFile={async (file) => {
                const picked = await editing.takeImage(file);
                if (picked) setBlock({ ...block, images: [...block.images, { asset: picked.id, caption: '', pixelated: picked.pixelated }] });
              }}
            />
          </div>
        )}
      </div>
      {shown !== null && block.images[shown] && (
        <Lightbox
          assets={props.assets}
          images={block.images}
          index={shown}
          onIndex={setShown}
          onClose={() => setShown(null)}
        />
      )}
    </>
  );
}

function BlockPicture(props: { assets: AssetStore; asset: string; pixelated: boolean; fit: 'cover' | 'contain'; onOpen?: () => void }) {
  const { t } = useI18n();
  const url = useAssetUrl(props.assets, props.asset);
  const img = url ? <img src={url} alt="" draggable={false} data-pixelated={props.pixelated || undefined} style={{ objectFit: props.fit }} /> : <span className="pf-image-wait" />;
  return props.onOpen ? (
    <button type="button" className="pf-image-frame" aria-label={t('profileImageOpen')} onClick={props.onOpen}>
      {img}
    </button>
  ) : (
    <div className="pf-image-frame">{img}</div>
  );
}

/** One picture over the whole screen; ← → go through the block's pictures, Esc closes. */
/**
 * The profile window scrolls without a bar: while there is more below, it says so on itself
 * (`data-more`), and its bottom edge fades out.
 */
function useMoreBelow(inside: RefObject<HTMLElement | null>, content: unknown) {
  useEffect(() => {
    const box = inside.current?.closest<HTMLElement>('.dialog-body');
    if (!box) return;
    const update = () => {
      box.toggleAttribute('data-more', box.scrollHeight - box.clientHeight - box.scrollTop > 2);
    };
    const sizes = new ResizeObserver(update);
    sizes.observe(box);
    for (const child of box.children) sizes.observe(child);
    box.addEventListener('scroll', update, { passive: true });
    update();
    return () => {
      sizes.disconnect();
      box.removeEventListener('scroll', update);
      box.removeAttribute('data-more');
    };
  }, [inside, content]);
}

function Lightbox(props: { assets: AssetStore; images: ImagesBlock['images']; index: number; onIndex(i: number): void; onClose(): void }) {
  const { t } = useI18n();
  const img = props.images[props.index]!;
  const url = useAssetUrl(props.assets, img.asset);
  const n = props.images.length;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') props.onIndex((props.index + n - 1) % n);
      if (e.key === 'ArrowRight') props.onIndex((props.index + 1) % n);
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [props, n]);
  return (
    <Dialog open onClose={props.onClose} label={img.caption || t('profileBlock_images')} width={1100} phone="own">
      <div className="pf-lightbox">
        <button type="button" className="profile-close" aria-label={t('close')} onClick={props.onClose}>
          <Icon name="close" />
        </button>
        {url && <img src={url} alt={img.caption} data-pixelated={img.pixelated || undefined} />}
        {img.caption && <p className="pf-lightbox-caption"><MentionText text={img.caption} /></p>}
        {n > 1 && (
          <div className="row-wrap pf-lightbox-nav">
            <Button size="sm" onClick={() => props.onIndex((props.index + n - 1) % n)}>
              <Icon name="left" />
            </Button>
            <span className="tiny muted">
              {props.index + 1} / {n}
            </span>
            <Button size="sm" onClick={() => props.onIndex((props.index + 1) % n)}>
              <Icon name="right" />
            </Button>
          </div>
        )}
      </div>
    </Dialog>
  );
}

/** ⚙ of a text or pictures block: its alignment, or its layout, height and fit. */
/**
 * The badges block: the plate of pins under its heading. It is always there (no ✕), moved like
 * the others, and may wear a look of its own (colours and panel), set by its gear.
 */
function BadgesBlockView(
  props: BlocksProps & { onRemove: (() => void) | null; index: number; last: boolean; drag: { from: number; to: number } | null; onDrag(e: React.PointerEvent): void; onMove(to: number): void },
) {
  const { t } = useI18n();
  const { profile, editing, view, drag, index: i } = props;
  const block = profile.badgeBlock;
  const look = block.look;
  const lookUrl = useAssetUrl(props.assets, look?.panels.image.asset ?? null);
  const setBlock = (next: BadgeBlock) => editing?.onChange({ ...profile, badgeBlock: next });
  const heading = editing ? (
    <FontRow field="heading" scope="badges" pop={props.pop} setPop={props.setPop} profile={profile} editing={editing}>
      <InlineText className="h3 pf-heading" value={block.title} max={60} placeholder={t('profileBadges')} fallback={t('profileBadges')} onChange={(title) => setBlock({ ...block, title })} />
    </FontRow>
  ) : (
    <h3 className="h3 pf-heading">{block.title || t('profileBadges')}</h3>
  );
  return (
    <section
      className={`profile-section pf-block ${look ? 'look-theme lt-panel' : 'pf-panel'}`}
      data-block="badges"
      data-anchor="badges"
      data-drag={drag?.from === i ? 'from' : undefined}
      data-drop={drag && drag.to === i && drag.from !== i ? (drag.to > drag.from ? 'after' : 'before') : undefined}
      data-panel-style={look?.panels.style}
      data-panel-shape={look ? panelShape(look.panels) : undefined}
      data-panel-image={look?.panels.image.asset && lookUrl ? '' : undefined}
      data-panel-blur={look && !look.panels.blur ? 'off' : undefined}
      style={look ? { ...themeVars({ background: profile.background, colors: look.colors, panels: look.panels }), ...panelVars(look.panels, lookUrl) } : undefined}
    >
      {editing && (
        <div className="pf-block-tools" role="toolbar">
          <button type="button" className="pf-block-tool pf-block-handle" title={t('profileBlockDrag')} onPointerDown={props.onDrag}>
            <Icon name="grip" />
          </button>
          <BadgesLookTool {...props} />
          <button type="button" className="pf-block-tool" title={t('profileBlockUp')} disabled={i === 0} onClick={() => props.onMove(i - 1)}>
            <Icon name="up" />
          </button>
          <button type="button" className="pf-block-tool" title={t('profileBlockDown')} disabled={props.last} onClick={() => props.onMove(i + 1)}>
            <Icon name="down" />
          </button>
          {props.onRemove && (
            <button type="button" className="pf-block-tool" title={t('profileBlockRemove')} onClick={props.onRemove}>
              <Icon name="close" />
            </button>
          )}
        </div>
      )}
      <BadgePlate
        view={view}
        board={profile.badgeBoard}
        own={props.own}
        heading={heading}
        height={block.height}
        onBoard={editing ? (badgeBoard) => editing.onChange({ ...profile, badgeBoard }) : null}
        onHeight={editing ? (height, badgeBoard) => editing.onChange({ ...profile, badgeBoard, badgeBlock: { ...block, height } }) : null}
      />
    </section>
  );
}

/** The badges block's gear: like the other panels, or colours and a panel of its own. */
function BadgesLookTool(props: BlocksProps) {
  const { t } = useI18n();
  const { editing, profile } = props;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const key = 'block-settings:badges' as const;
  if (!editing) return null;
  const block = profile.badgeBlock;
  const look = block.look;
  const setLook = (next: BadgeBlock['look']) => editing.onChange({ ...profile, badgeBlock: { ...block, look: next } });
  // Its own look starts as a copy of the profile's, so turning it on changes nothing yet.
  const parts = look ? { background: profile.background, colors: look.colors, panels: look.panels } : null;
  return (
    <>
      <button ref={setAnchor} type="button" className="pf-block-tool" title={t('profileBlockSettings')} onClick={() => props.setPop(props.pop === key ? null : key)}>
        <Icon name="settings" />
      </button>
      {props.pop === key && (
        <Popover onClose={() => props.setPop(null)} className="pf-pop-block pf-pop-badges" anchor={anchor} align="end">
          <div className="stack-sm">
            <span className="h3">{t('profileBadgesLook')}</span>
            <Toggle label={t('profileBadgesOwnLook')} checked={!!look} onChange={(on) => setLook(on ? { colors: { ...profile.colors }, panels: { ...profile.panels, image: { ...profile.panels.image } } } : null)} />
            {!look && <span className="tiny muted">{t('profileBadgesOwnLookHint')}</span>}
            {look && parts && (
              <>
                <div className="row-wrap">
                  <ColorField label={t('profileBadgesPanelColor')} value={look.colors.panel} fallback="#ffffff" onChange={(v) => setLook({ ...look, colors: { ...look.colors, panel: v } })} />
                  <ColorField label={t('profileColorText')} value={look.colors.text} fallback="#2c2a27" onChange={(v) => setLook({ ...look, colors: { ...look.colors, text: v } })} />
                  <ColorField label={t('profileColorAccent')} value={look.colors.accent} fallback="#2c2a27" onChange={(v) => setLook({ ...look, colors: { ...look.colors, accent: v } })} />
                </div>
                <PanelControls look={parts} onChange={(l) => setLook({ colors: l.colors, panels: l.panels })} editing={editing} bare />
              </>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}

function BlockSettingsTool(props: BlocksProps & { block: TextBlock | ImagesBlock }) {
  const { t } = useI18n();
  const { block, editing, profile } = props;
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const key = `block-settings:${block.id}` as const;
  const set = (next: TextBlock | ImagesBlock) => editing?.onChange({ ...profile, blocks: profile.blocks.map((b) => (b.id === block.id ? next : b)) });
  return (
    <>
      <button ref={setAnchor} type="button" className="pf-block-tool" title={t('profileBlockSettings')} onClick={() => props.setPop(props.pop === key ? null : key)}>
        <Icon name="settings" />
      </button>
      {props.pop === key && (
        <Popover onClose={() => props.setPop(null)} className="pf-pop-block" anchor={anchor} align="end">
          <div className="stack-sm">
            <span className="h3">{t('profileBlockSettings')}</span>
            {block.type === 'text' ? (
              <>
                <span className="tiny muted">{t('profileTextAlign')}</span>
                <Segmented
                  value={block.align}
                  options={[
                    { value: 'left', label: t('profileAlignLeft') },
                    { value: 'center', label: t('profileAlignCenter') },
                    { value: 'right', label: t('profileAlignRight') },
                  ]}
                  onChange={(align) => set({ ...block, align })}
                />
              </>
            ) : (
              <>
                <span className="tiny muted">{t('profileImagesLayout')}</span>
                <Segmented
                  value={block.layout}
                  options={[
                    { value: 'single', label: t('profileLayoutSingle') },
                    { value: 'grid', label: t('profileLayoutGrid') },
                    { value: 'strip', label: t('profileLayoutStrip') },
                  ]}
                  onChange={(layout) => set({ ...block, layout })}
                />
                <Slider label={t('profileImagesHeight')} value={block.height} min={80} max={640} step={10} format={(v) => `${Math.round(v)} px`} onChange={(height) => set({ ...block, height })} />
                <Segmented
                  value={block.fit}
                  options={[
                    { value: 'cover', label: t('profileFitFill') },
                    { value: 'contain', label: t('profileFitWhole') },
                  ]}
                  onChange={(fit) => set({ ...block, fit })}
                />
              </>
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
