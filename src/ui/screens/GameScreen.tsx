import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { fontStack, useFonts } from '../profile/fonts';
import { IS_PAGES } from '../../config/target';
import type { Arrival } from '../../app/AppController';
import { MAX_IMAGE_BYTES } from '../../config/character';
import { createObjectFromImage, ObjectEditorPanel } from '../../editor/object/ObjectEditorPanel';
import { logicLogOpen, LogicLogPanel } from '../../editor/object/LogicLogPanel';
import { LiveVarsPanel, VarDefsDialog } from '../../editor/object/VarsUI';
import { AchievementsDialog } from '../../editor/object/AchievementsUI';
import { WindowLookDialog } from '../../editor/object/WindowLookUI';
import { setWallFade, wallFade, WALL_FADE_MODES, type WallFadeMode } from '../../game/camera/wallFade';
import { GameSession } from '../../game/GameSession';
import type { PickWhat } from '../../game/GameStores';
import { PlayerTabList } from './game/PlayerTabList';
import { FpsCounter } from './game/FpsCounter';
import { VignetteOverlay } from './game/VignetteOverlay';
import { coverScreen } from '../../game/graphics';
import { EMOTE_KEYS, isActionKey, keybinds, primaryLabel, walkLabel, type KeyAction } from '../../game/input/keybinds';
import { compactHud, setTouchControls, touchControls, touchUI, type TouchControls as TouchMode, phoneLand } from '../../game/input/touch';
import { useI18n, type MessageKey } from '../../i18n';
import { resolveProfile } from '../../model/profiles';
import type { NetworkSession } from '../../network/RoomManager';
import type { CharacterData, EmoteId } from '../../types/character';
import { pickFile } from '../../utils/download';
import { Store } from '../../utils/emitter';
import { DropOverlay, fileKind, useWindowFileDrop, type FileKind } from '../dnd';
import { useStore } from '../hooks';
import { earnedEmotes, slotEmote } from '../../app/earnedEmotes';
import { usePresence } from '../motion/usePresence';
import { chatContrast, setChatContrast } from '../chatContrast';
import { Button, Segmented, Select, Slider } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { PrefsDialog } from '../PrefsDialog';
import { canManage } from '../../types/player';
import { AnnouncementBanner } from './game/AnnouncementBanner';
import { ChatPanel } from './game/ChatPanel';
import { EditorChat } from './game/DrawingChat';
import { GuestbookDialog } from './game/GuestbookDialog';
import { ManualHostDialog } from './game/ManualHostDialog';
import { EmoteWheel, type WheelSlot } from './game/EmoteWheel';
import { MatiaSwitch } from './game/MatiaSwitch';
import { addAudioTracks, MusicPanel } from './game/MusicPanel';
import { PlayersPanel } from './game/PlayersPanel';
import { PromptPanel } from './game/PromptPanel';
import { HudPanels } from './game/HudPanels';
import { AchievementCards, BoardCard } from './game/RoomCards';
import { ScreenshotDialog, screenshotOpen } from './game/ScreenshotDialog';
import { SettingsDialog } from './game/SettingsDialog';
import { TouchControls } from './game/TouchControls';
import { WorldLabels } from './game/WorldLabels';
import { SignalMap, signalMapOn } from '../../editor/object/SignalMap';
import { TokenHints } from '../../editor/object/TokenHints';
import { editorMode } from '../../editor/object/editorMode';
import { VarsGuideDialog } from '../../editor/object/VarsGuide';
import { RoomHandleCard, RoomHandleChip } from './RoomCode';
import { Icon } from '../icons';
import { openReport } from '../report/reportStore';
import { PencilLoop } from '../sketch/PencilLoop';
import { streamerMode } from '../../app/streamerMode';
import { enterFullscreen } from '../fullscreen';

/** How long the controls hint stays after entering, ms. */
const CONTROLS_HINT_MS = 9000;
/** On a phone on its side the line melts sooner (the fade is in ui/phone.css). */
const PHONE_HINT_MS = 6000;
/** How long the first-person hint stays once the mouse is held (or on a phone, after stepping in), ms. */
const FIRST_PERSON_HINT_MS = 5000;

/** How long "F1 — bring the interface back" stays after hiding it, ms. */
const UI_HIDDEN_HINT_MS = 3000;

/**
 * Everything over the world hidden (F1 on a PC, or the menu), for screenshots or a quiet walk.
 * Kept for the tab, so walking through a Blinkie doesn't bring the interface back.
 */
const uiHidden = new Store(false);

const TOUCH_MODES: TouchMode[] = ['tap', 'joystick'];
/** What to tell the user while a spot is being picked: [mouse, touch]. */
const PICK_HINTS: Record<PickWhat, [MessageKey, MessageKey]> = {
  any: ['placeHint', 'placeHintTouch'],
  floor: ['pickFloorHint', 'pickFloorHintTouch'],
  space: ['pickSpaceHint', 'pickSpaceHintTouch'],
  surface: ['pickSurfaceHint', 'pickSurfaceHintTouch'],
};

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
}

/** The full-screen key on a PC: in, and out again. */
function toggleFullscreen(): void {
  if (document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
  else void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

/** The window keys (Settings → Keys → Windows). */
const WINDOW_KEYS = ['screenshot', 'music', 'fullscreen', 'settings', 'graphics', 'editor'] as const;

/** The link to the server dropped and the room is being entered again; the world keeps running. */
function ReconnectPill(props: { show: boolean }) {
  const { t } = useI18n();
  const { mounted, className } = usePresence(props.show);
  if (!mounted) return null;
  return (
    <div className="reconnect-wrap" role="status">
      <div className={`reconnect-pill ${className}`}>
        <span className="spinner" aria-hidden />
        <span className="small">{t('reconnecting')}</span>
      </div>
    </div>
  );
}

/** Phones held upright see this over the subspace: the room is played in landscape. */
/** A picture a rule shows over the whole screen; a click or Esc closes it. */
function ImageOverlay(props: { url: string; size?: number; offsetX?: number; offsetY?: number; caption?: string; captionFont?: string; captionColor?: string; onClose(): void }) {
  const { t } = useI18n();
  const app = useApp();
  useFonts(props.captionFont ? [props.captionFont] : [], app.persistence.assets);
  const { onClose } = props;
  const box = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<{ w: number; h: number; dx: number; dy: number } | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  // `size` percent of the picture's own size, never past the window, the proportions kept.
  useEffect(() => {
    const el = box.current;
    if (!el || !natural) return;
    const place = () => {
      const k = Math.min((props.size ?? 100) / 100, (el.clientWidth * 0.9) / natural.w, (el.clientHeight * 0.9) / natural.h);
      setFit({ w: Math.max(1, Math.round(natural.w * k)), h: Math.max(1, Math.round(natural.h * k)), dx: Math.round((el.clientWidth * (props.offsetX ?? 0)) / 100), dy: Math.round((el.clientHeight * (props.offsetY ?? 0)) / 100) });
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(el);
    return () => ro.disconnect();
  }, [natural, props.size, props.offsetX, props.offsetY]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div ref={box} className="image-overlay float-in" role="button" tabIndex={-1} aria-label={t('close')} onClick={onClose}>
      <figure className="image-overlay-fig" style={fit ? { transform: `translate(${fit.dx}px, ${fit.dy}px)` } : { visibility: 'hidden' }}>
        <img
          src={props.url}
          alt=""
          onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
          style={fit ? { width: fit.w, height: fit.h, maxWidth: 'none', maxHeight: 'none' } : undefined}
        />
        {props.caption && fit && <figcaption className="image-overlay-caption" style={{ maxWidth: Math.max(fit.w, 240), ...(props.captionFont && fontStack(props.captionFont) ? { fontFamily: fontStack(props.captionFont)! } : {}), ...(props.captionColor ? { color: props.captionColor } : {}) }}>{props.caption}</figcaption>}
      </figure>
    </div>
  );
}

/** When the hint shows (layout.css .rotate-hint): a phone held upright. */
const ROTATE_QUERY = '(orientation: portrait) and (max-width: 600px)';

function RotateHint() {
  const { t } = useI18n();
  // While it covers the room the room is drawn seldom (saving the battery).
  useEffect(() => {
    const mq = matchMedia(ROTATE_QUERY);
    let release: (() => void) | null = null;
    const apply = () => {
      if (mq.matches && !release) release = coverScreen();
      else if (!mq.matches && release) {
        release();
        release = null;
      }
    };
    apply();
    mq.addEventListener('change', apply);
    return () => {
      mq.removeEventListener('change', apply);
      release?.();
    };
  }, []);
  return (
    <div className="rotate-hint">
      <div className="stack center">
        <div className="rotate-phone" aria-hidden />
        <strong style={{ fontWeight: 500 }}>{t('rotatePhone')}</strong>
        <span className="small muted">{t('rotatePhoneText')}</span>
        {document.fullscreenEnabled && (
          <Button variant="ghost" onClick={enterFullscreen}>
            {t('fullscreen')}
          </Button>
        )}
      </div>
    </div>
  );
}

function Hud(props: { game: GameSession; session: NetworkSession; character: CharacterData }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const { game, session } = props;
  const client = session.client;
  const hint = useStore(game.stores.interactHint);
  const image = useStore(game.stores.image);
  const editor = useStore(game.stores.editor);
  const room = useStore(client.room);
  const role = useStore(client.role);
  const signaling = useStore(session.signaling);
  const music = useStore(game.music.status);
  const touch = useStore(touchUI);
  const touchMode = useStore(touchControls);
  const compact = useStore(compactHud);
  const phone = useStore(phoneLand);
  const contrast = useStore(chatContrast);
  const walls = useStore(wallFade);
  const firstPerson = useStore(game.stores.firstPerson);
  const freeCamera = useStore(game.stores.freeCamera);
  const firstPersonOnly = useStore(game.stores.firstPersonOnly);
  const pointerLocked = useStore(game.stores.pointerLocked);
  const adminModes = [...useStore(game.stores.adminModes), ...(useStore(game.session.client.hidden) ? (['hide'] as const) : [])];
  const [firstPersonHint, setFirstPersonHint] = useState(false);
  const [menu, setMenu] = useState(false);
  const [manual, setManual] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [prefsStart, setPrefsStart] = useState<'graphics' | undefined>(undefined);
  const binds = useStore(keybinds);
  /** The key written for an action in a hint ("E"), or "-" when it has none. */
  const keyOf = (action: KeyAction) => primaryLabel(action, lang, binds) ?? '-';
  const [musicOpen, setMusicOpen] = useState(false);
  const [editorStart, setEditorStart] = useState<'choose' | 'list'>('choose');
  const [showControls, setShowControls] = useState(true);
  const menuPresence = usePresence(menu);
  const [emotesOpen, setEmotesOpen] = useState(false);
  const emotePresence = usePresence(emotesOpen);
  const hidden = useStore(uiHidden);
  const [hiddenHint, setHiddenHint] = useState(false);
  const canEdit = role !== 'guest';
  const logOpen = useStore(logicLogOpen);
  const mapOn = useStore(signalMapOn);
  const asGuest = useStore(client.asGuest);
  const isOwner = canManage(role);
  // Asked for in the subspace menu («⋯» → «Настройки»): open the window once the game is in.
  const wantSettings = useStore(app.openSettingsOnEnter);
  useEffect(() => {
    if (!wantSettings) return;
    app.openSettingsOnEnter.set(false);
    if (isOwner) setSettingsOpen(true);
  }, [wantSettings, isOwner, app]);
  // The Матия put on in this game (the list under «Ваша Матия» changes her without a new session).
  const character = useStore(app.character) ?? props.character;
  const emotes = resolveProfile(character).emotes;
  const earned = useStore(earnedEmotes);

  useEffect(() => {
    const timer = setTimeout(() => setShowControls(false), phoneLand.get() ? PHONE_HINT_MS : CONTROLS_HINT_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    setFirstPersonHint(firstPerson);
    // Without the mouse held the hint is the way in, so it stays; otherwise it's a reminder.
    if (!firstPerson || (!touch && !pointerLocked)) return;
    const timer = setTimeout(() => setFirstPersonHint(false), FIRST_PERSON_HINT_MS);
    return () => clearTimeout(timer);
  }, [firstPerson, pointerLocked, touch]);

  const hideUi = () => {
    setMenu(false);
    setEmotesOpen(false);
    setMusicOpen(false);
    uiHidden.set(true);
  };

  // F1 (or its new key) hides everything over the world and brings it back (not while editing:
  // the editor is all interface). A letter bound here still types into a field.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isActionKey(e, 'hideUi') || (isTyping(e.target) && !/^F\d+$/.test(e.code))) return;
      e.preventDefault();
      if (uiHidden.get()) uiHidden.set(false);
      else if (!game.stores.editor.get().active) hideUi();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  // V (or its new key) opens the emote wheel and closes it; not over a text field, in the editor or
  // with the interface hidden. Held and let go over a sector it plays that one (EmoteWheel).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || !isActionKey(e, 'emoteWheel') || isTyping(e.target)) return;
      if (uiHidden.get() || game.stores.editor.get().active) return;
      e.preventDefault();
      setMenu(false);
      if (phoneLand.get()) setMusicOpen(false);
      setEmotesOpen((o) => !o);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game]);

  useEffect(() => {
    setHiddenHint(hidden && !touch);
    if (!hidden) return;
    const timer = setTimeout(() => setHiddenHint(false), UI_HIDDEN_HINT_MS);
    return () => clearTimeout(timer);
  }, [hidden, touch]);

  const openEditor = (start: 'choose' | 'list') => {
    setMenu(false);
    setMusicOpen(false);
    setEmotesOpen(false);
    // The full editor opens on its list, even an empty one; only the simple one starts by choosing a kind.
    setEditorStart(editorMode.get() === 'full' ? 'list' : start);
    game.enterEditor();
  };

  // The F-keys that open a window: screenshot, music, settings, graphics, the editor, full screen.
  // Like the hide key they work over a text field too; with the interface hidden only the
  // screenshot and full screen do (the rest would open over a bare world).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const action = WINDOW_KEYS.find((a) => isActionKey(e, a));
      if (!action || (isTyping(e.target) && !/^F\d+$/.test(e.code))) return;
      const inEditor = game.stores.editor.get().active;
      if (uiHidden.get() && action !== 'screenshot' && action !== 'fullscreen') return;
      e.preventDefault();
      switch (action) {
        case 'screenshot':
          if (!inEditor) {
            setMenu(false);
            screenshotOpen.set(true);
          }
          break;
        case 'music':
          if (!inEditor) {
            setMenu(false);
            setMusicOpen((o) => !o);
          }
          break;
        case 'fullscreen':
          toggleFullscreen();
          break;
        case 'settings':
          setMenu(false);
          if (!prefsOpen) setPrefsStart(undefined);
          setPrefsOpen(!prefsOpen);
          break;
        case 'graphics':
          setMenu(false);
          if (prefsOpen && prefsStart === 'graphics') setPrefsOpen(false);
          else {
            setPrefsStart('graphics');
            setPrefsOpen(true);
          }
          break;
        case 'editor':
          if (!canEdit) break;
          if (inEditor) game.exitEditor();
          else openEditor(game.session.client.state.subspace.objects.length ? 'list' : 'choose');
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // openEditor only sets state and enters the editor.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, canEdit, prefsOpen, prefsStart]);

  const loadSubspace = async () => {
    setMenu(false);
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.replaceSubspaceFromFile(session, file);
  };

  /** A .subspace dropped on the world, waiting for the owner to confirm the replacement. */
  const [replacing, setReplacing] = useState<File | null>(null);
  const dropKinds: FileKind[] = [...(canEdit ? (['image', 'audio'] as const) : []), ...(isOwner ? (['subspace'] as const) : [])];

  /** Selects a just-created object once the room has it (the server echoes it back). */
  const selectWhenReady = (id: string) => {
    const state = client.state;
    const pick = () => {
      if (!state.getObject(id)) return false;
      if (!game.stores.editor.get().active) {
        setMusicOpen(false);
        setEditorStart('list');
        game.enterEditor();
      }
      game.select(id);
      return true;
    };
    if (pick()) return;
    const off = state.events.on('op', () => {
      if (pick()) off();
    });
    setTimeout(off, 5000);
  };

  const dropFiles = async (files: File[], e: DragEvent) => {
    const kind = fileKind(files[0]!);
    if (kind === 'subspace') return setReplacing(files[0]!);
    if (kind === 'audio') {
      const problem = await addAudioTracks(game, app.persistence.assets, files.filter((f) => fileKind(f) === 'audio'));
      if (problem) app.notify(problem, undefined, 'error');
      setMusicOpen(true);
      return;
    }
    for (const file of files.filter((f) => fileKind(f) === 'image').slice(0, 8)) {
      const result = await createObjectFromImage(game, app.persistence.assets, file, game.placementAt(e.clientX, e.clientY));
      if (result === 'tooBig') app.notify('fileTooBig', { mb: Math.round(MAX_IMAGE_BYTES / 1048576) }, 'error');
      else if (result === 'unreadable') app.notify('imageUnreadable', undefined, 'error');
      else selectWhenReady(result);
    }
  };
  const dropping = useWindowFileDrop({
    kinds: dropKinds,
    multiple: true,
    disabled: !dropKinds.length,
    onFiles: (files, e) => void dropFiles(files, e),
    onReject: () => app.notify('dropWrongKind', undefined, 'error'),
  });
  const dropHint = [canEdit && t('dropInGameImage'), canEdit && t('dropInGameAudio'), isOwner && t('dropInGameWorld')].filter(Boolean).join(' · ');

  // On a phone on its side the three little windows stand in one corner: one at a time, a second tap closes it.
  const openOnly = (which: 'menu' | 'emotes' | 'music') => {
    setMenu(which === 'menu' && !menu);
    setEmotesOpen(which === 'emotes' && !emotesOpen);
    setMusicOpen(which === 'music' && !musicOpen);
  };

  const closeMenu = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };

  const status = session.kind === 'server' ? 'online' : signaling;

  // The emote wheel (in the middle of the screen) and the button that opens it: the keys 1..0
  // play straight away, V opens the wheel, a phone has the button only.
  const wheelSlots: WheelSlot[] = EMOTE_KEYS.flatMap((_, slot) => {
    const id = slotEmote(emotes, slot, earned);
    return id ? [{ slot, id }] : [];
  });
  const closeWheel = useCallback(() => setEmotesOpen(false), []);
  const pickEmote = useCallback(
    (id: EmoteId) => {
      game.emote(id);
      setEmotesOpen(false);
    },
    [game],
  );
  const emoteControl = (
    <Button variant="ghost" onClick={() => (phone ? openOnly('emotes') : setEmotesOpen(!emotesOpen))} aria-expanded={emotesOpen} data-emotes-button>
      {t('emotes')}
      <PencilLoop />
    </Button>
  );
  const emoteWheel = emotePresence.mounted && (
    <EmoteWheel
      slots={wheelSlots}
      keyOf={(slot) => keyOf(EMOTE_KEYS[slot]!)}
      touch={touch}
      className={emotePresence.className}
      onPick={pickEmote}
      onClose={closeWheel}
    />
  );

  // Down in Lowerspace nothing is over the world but the chat (D11, D28): names over heads stay, and
  // the staff's word to all. Emotes and the camera stay on their keys; a phone keeps its sticks and
  // the emotes button, having no keys.
  if (game.lower) {
    return (
      <>
        <WorldLabels stores={game.stores} />
        <AnnouncementBanner game={game} />
        <ChatPanel game={game} enabled />
        {emoteWheel}
        {touch && (
          <>
            <div className="hud">
              <div className="hud-br float-in">{emoteControl}</div>
            </div>
            <TouchControls game={game} />
          </>
        )}
      </>
    );
  }

  if (hidden && !editor.active) {
    return (
      <>
        {touch ? (
          <>
            <button type="button" className="ui-reveal" onClick={() => uiHidden.set(false)} aria-label={t('showUi')} title={t('showUi')}>
              <Icon name="eye" size={20} />
            </button>
            {/* The phone's way to use things stays, like the joystick. */}
            {hint && (
              <div className="hud">
                <div className="hud-bc">
                  <button type="button" className="hint-pill touch-use float-in" key={hint} onClick={() => game.interactNearest()}>
                    {t('touchUse')}: {hint}
                  </button>
                </div>
              </div>
            )}
            <TouchControls game={game} />
          </>
        ) : (
          hiddenHint && (
            <div className="hud">
              <div className="hud-bc">
                <div className="hint-pill float-in tiny muted">{t('uiHiddenHint', { key: keyOf('hideUi') })}</div>
              </div>
            </div>
          )
        )}
        {image && (
          <ImageOverlay key={image.url} url={image.url} size={image.size} offsetX={image.offsetX} offsetY={image.offsetY} caption={image.caption} captionFont={image.captionFont} captionColor={image.captionColor} onClose={() => game.stores.image.set(null)} />
        )}
      </>
    );
  }

  return (
    <TokenHints game={game} on={canEdit && editor.active}>
      <DropOverlay active={dropping} hint={dropHint} />
      <WorldLabels stores={game.stores} />
      {canEdit && editor.active && mapOn && <SignalMap game={game} />}
      <AnnouncementBanner game={game} />
      {/* «Музыка» is a side panel on a PC, in place of the corners; on a phone on its side a small window over them. */}
      {!editor.active && (!musicOpen || phone) && <ChatPanel game={game} enabled />}
      {editor.active && <EditorChat game={game} />}
      {!editor.active && <PlayerTabList game={game} onCode={() => setCodeOpen(true)} />}
      {!editor.active && emoteWheel}
      <div className="hud">
        <div className="hud-tl float-in">
          <MatiaSwitch fallback={character} />
          {/* On a phone on its side the @id and the subspace's name are in the player list's head. */}
          {!phone && <RoomHandleChip handle={room.handle} status={status} onClick={() => setCodeOpen(true)} />}
          {adminModes.length > 0 && (
            <div className="chip">
              <span className="muted">{t('adminModes')}:</span> {adminModes.map((m) => t(`adminMode_${m}` as MessageKey).toLowerCase()).join(' · ')}
            </div>
          )}
          {!phone && (
            <span className="tiny muted">
              {room.name}
              {role !== 'guest' ? ` · ${t(`role_${role}` as MessageKey)}` : ''}
            </span>
          )}
        </div>

        {!editor.active && <PlayersPanel game={game} />}

        {!editor.active && (!musicOpen || phone) && (
          <div className="hud-br float-in">
            {freeCamera && !firstPerson && (
              <Button variant="ghost" className="to-matia" onClick={() => game.cameraToMatia()} title={t('key_toMatia')}>
                {!touch && keyOf('toMatia') !== '-' && <span className="kbd">{keyOf('toMatia')}</span>} {t('cameraToMatia')}
                <PencilLoop />
              </Button>
            )}
            {emoteControl}
            <Button variant="ghost" onClick={() => (phone ? openOnly('music') : setMusicOpen(true))} title={t('music')} aria-expanded={phone ? musicOpen : undefined}>
              {music.playing && <Icon name="note" />}
              {t('music')}
              <PencilLoop hand={1} />
            </Button>
            {canEdit && (
              <Button variant="primary" onClick={() => openEditor(client.state.subspace.objects.length ? 'list' : 'choose')}>
                {t('editor')}
              </Button>
            )}
            <div style={{ position: 'relative' }}>
              {menuPresence.mounted && (
                <div className={`card menu-pop menu-pop-wide ${menuPresence.className}`}>
                  <div className="sk-scroll menu-pop-body">
                    {isOwner && (
                      <Button variant="ghost" onClick={closeMenu(() => setSettingsOpen(true))}>
                        {t('roomSettings')}
                      </Button>
                    )}
                    {canEdit && (
                      <Button variant="ghost" onClick={closeMenu(() => void app.saveSubspaceToFile(session))}>
                        {t('saveSubspace')}
                      </Button>
                    )}
                    {isOwner && (
                      <Button variant="ghost" onClick={() => void loadSubspace()}>
                        {t('loadSubspace')}
                      </Button>
                    )}
                    {session.createManualInvite && (
                      <Button variant="ghost" onClick={closeMenu(() => setManual(true))}>
                        {t('hudManualConnect')}
                      </Button>
                    )}
                    <Button variant="ghost" onClick={closeMenu(() => screenshotOpen.set(true))}>
                      {t('takeScreenshot')}
                      {!touch && keyOf('screenshot') !== '-' && <span className="kbd menu-kbd">{keyOf('screenshot')}</span>}
                    </Button>

                    <Button variant="ghost" onClick={hideUi}>
                      {t('hideUi')}
                      {!touch && <span className="kbd menu-kbd">{keyOf('hideUi')}</span>}
                    </Button>
                    <Button variant="ghost" onClick={closeMenu(() => (setPrefsStart(undefined), setPrefsOpen(true)))}>
                      {t('settings')}
                      {!touch && keyOf('settings') !== '-' && <span className="kbd menu-kbd">{keyOf('settings')}</span>}
                    </Button>
                    {/* A complaint about the room goes to the staff: on a server, from a guest. */}
                    {session.serverUrl && !isOwner && (
                      <Button variant="ghost" onClick={closeMenu(() => openReport({ ref: { kind: 'subspace', id: room.id }, name: room.handle }))}>
                        {t('reportFlag')}
                      </Button>
                    )}
                    <div style={{ padding: '4px 8px' }}>
                      <Slider label={t('chatContrast')} value={contrast} min={0} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={setChatContrast} />
                    </div>
                    <div className="stack-sm" style={{ padding: '4px 8px' }}>
                      <Select<WallFadeMode>
                        label={t('wallFade')}
                        value={walls.mode}
                        options={WALL_FADE_MODES.map((m) => ({ value: m, label: t(`wallFade_${m}`) }))}
                        onChange={(mode) => setWallFade({ ...walls, mode })}
                      />
                      <Slider
                        label={t('wallFadeOpacity')}
                        value={walls.opacity}
                        min={0}
                        max={1}
                        step={0.01}
                        format={(v) => `${Math.round(v * 100)}%`}
                        onChange={(opacity) => setWallFade({ ...walls, opacity })}
                      />
                    </div>
                    {touch && (
                      <>
                        <hr className="divider" />
                        <div className="stack-sm" style={{ padding: '4px 8px' }}>
                          <span className="tiny muted">{t('touchControls')}</span>
                          <Segmented value={touchMode} options={TOUCH_MODES.map((m) => ({ value: m, label: t(`touchControls_${m}`) }))} onChange={setTouchControls} />
                        </div>
                        {document.fullscreenEnabled && (
                          <Button variant="ghost" onClick={closeMenu(enterFullscreen)}>
                            {t('fullscreen')}
                          </Button>
                        )}
                      </>
                    )}
                    <hr className="divider" />
                    <Button variant="ghost" onClick={() => app.leaveGame()}>
                      {t('exit')}
                    </Button>
                  </div>
                </div>
              )}
              <Button onClick={() => (phone ? openOnly('menu') : setMenu(!menu))} aria-expanded={menu}>
                {t('menu')}
              </Button>
            </div>
          </div>
        )}

        {/* On a PC (and a phone or tablet on its side) the controls line is long: it waits at the top, clear of the buttons and the chat below. */}
        {!compact && showControls && !editor.active && !firstPerson && (
          <div className="hud-tc">
            <div className="hint-pill float-in tiny muted">
              {touch ? t(touchMode === 'tap' ? 'controlsHintTap' : 'controlsHintJoystick') : t('controlsHint', { walk: walkLabel(lang, binds), run: keyOf('run'), jump: keyOf('jump'), interact: keyOf('interact') })}
            </div>
          </div>
        )}

        <div className="hud-bc">
          {hint && !editor.active ? (
            touch ? (
              <button type="button" className="hint-pill touch-use float-in" key={hint} onClick={() => game.interactNearest()}>
                {t('touchUse')}: {hint}
              </button>
            ) : (
              <div className="hint-pill float-in" key={hint}>
                <span className="kbd">{keyOf('interact')}</span> {hint}
              </div>
            )
          ) : editor.objectPickId ? (
            <div className="hint-pill pick-hint float-in">{t('pickObjectHint')}</div>
          ) : editor.placing ? (
            <div className="hint-pill pick-hint float-in">{t(PICK_HINTS[editor.pickWhat][touch ? 1 : 0])}</div>
          ) : music.blocked ? (
            <div className="hint-pill float-in tiny">{t(touch ? 'musicBlockedTouch' : 'musicBlocked')}</div>
          ) : firstPerson ? (
            firstPersonHint && (
              <div className="hint-pill float-in tiny muted" key={pointerLocked ? 'locked' : 'free'}>
                {t(touch ? (firstPersonOnly ? 'firstPersonOnlyTouch' : 'firstPersonTouch') : pointerLocked ? (firstPersonOnly ? 'firstPersonOnlyLocked' : 'firstPersonLocked') : firstPersonOnly ? 'firstPersonOnlyClick' : 'firstPersonClick')}
              </div>
            )
          ) : (
            compact &&
            showControls &&
            !editor.active && <div className="hint-pill float-in tiny muted">{t(touchMode === 'tap' ? 'controlsHintTap' : 'controlsHintJoystick')}</div>
          )}
        </div>
      </div>

      {firstPerson && pointerLocked && <div className="crosshair" aria-hidden />}
      {touch && !editor.active && (!musicOpen || phone) && <TouchControls game={game} />}

      <PromptPanel client={client} assets={app.persistence.assets} character={character} />
      {!editor.active && <HudPanels huds={game.stores.huds} />}
      {!editor.active && <BoardCard game={game} assets={app.persistence.assets} />}
      <AchievementCards game={game} assets={app.persistence.assets} />
      {/* Picking on the scene from a phone: the windows step aside, a dark bar says what to tap. */}
      {phone && editor.active && (editor.objectPickId || editor.placing) && (
        <div className="pick-bar float-in">
          <span>{t(editor.objectPickId ? 'pickObjectHint' : PICK_HINTS[editor.pickWhat][1])}</span>
          <Button size="sm" variant="ghost" onClick={() => (editor.objectPickId ? game.setObjectPicking(null) : game.setPlacing(null))}>
            {t('cancel')}
          </Button>
        </div>
      )}
      {canEdit && logOpen && <LogicLogPanel game={game} />}
      {canEdit && logOpen && <LiveVarsPanel game={game} docked={editor.active} />}
      {canEdit && <VarDefsDialog game={game} />}
      {canEdit && <VarsGuideDialog />}
      {canEdit && <AchievementsDialog game={game} assets={app.persistence.assets} />}
      {canEdit && <WindowLookDialog game={game} assets={app.persistence.assets} character={character} />}
      {canEdit && asGuest && !editor.active && (
        <div className="guest-mode-pill hint-pill float-in">
          <span className="tiny">{t('guestModeOn')}</span>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              client.setAsGuest(false);
              game.enterEditor();
            }}
          >
            {t('guestModeOff')}
          </Button>
        </div>
      )}
      {editor.active && <ObjectEditorPanel game={game} assets={app.persistence.assets} startWith={editorStart} onDone={() => game.exitEditor()} />}
      {musicOpen && !editor.active && <MusicPanel game={game} assets={app.persistence.assets} onClose={() => setMusicOpen(false)} />}

      {image && (
        <ImageOverlay key={image.url} url={image.url} size={image.size} offsetX={image.offsetX} offsetY={image.offsetY} caption={image.caption} captionFont={image.captionFont} captionColor={image.captionColor} onClose={() => game.stores.image.set(null)} />
      )}

      {session.createManualInvite && <ManualHostDialog open={manual} session={session} onClose={() => setManual(false)} />}
      <PrefsDialog open={prefsOpen} startOn={prefsStart} onClose={() => setPrefsOpen(false)} />
      <SettingsDialog
        open={settingsOpen && isOwner}
        client={client}
        onClose={() => setSettingsOpen(false)}
        onPlaceGuestbook={() => {
          setSettingsOpen(false);
          game.placeGuestbook(t('guestbookObject'));
        }}
      />
      <Dialog open={replacing !== null} onClose={() => setReplacing(null)} label={t('replaceWorldTitle')}>
        {replacing && (
          <div className="stack">
            <h2 className="h2">{t('replaceWorldTitle')}</h2>
            <p className="muted" style={{ margin: 0 }}>
              {t('replaceWorldText', { name: room.name, file: replacing.name })}
            </p>
            <div className="row-wrap">
              <Button
                variant="primary"
                onClick={() => {
                  void app.replaceSubspaceFromFile(session, replacing);
                  setReplacing(null);
                }}
              >
                {t('replaceWorld')}
              </Button>
              <Button variant="ghost" onClick={() => setReplacing(null)}>
                {t('cancel')}
              </Button>
            </div>
          </div>
        )}
      </Dialog>
      <Dialog open={codeOpen} onClose={() => setCodeOpen(false)} label={t('roomHandle')} width={480}>
        <div className="stack">
          <RoomHandleCard handle={room.handle} serverUrl={session.serverUrl} onClose={() => setCodeOpen(false)} />
          {session.kind === 'p2p' && signaling === 'offline' && <span className="small muted">{t('signalingOffline')}</span>}
        </div>
      </Dialog>
    </TokenHints>
  );
}

/** The subspace itself: the 3D world with the light HUD floating above it. */
export function GameScreen(props: { session: NetworkSession; character: CharacterData; arrival: Arrival | null }) {
  const app = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<GameSession | null>(null);
  const touch = useStore(touchUI);
  const roomName = useStore(props.session.client.room).name;
  // The owner and co-editors may make a snapshot the room's cover (on a server).
  const canEdit = useStore(props.session.client.role) !== 'guest';
  // Only where this room was entered; later renders must not rebuild the world over it.
  const arrivalRef = useRef(props.arrival);
  // A reconnect brings a new session into the same room, and with it where you stood.
  const sessionRef = useRef(props.session);
  if (sessionRef.current !== props.session) {
    sessionRef.current = props.session;
    arrivalRef.current = props.arrival;
  }
  const reconnecting = useStore(app.reconnecting);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = new GameSession(canvas, props.session, props.character, app.persistence.assets, arrivalRef.current);
    props.session.client.events.on('uploadRefused', (r) => app.notifyRefusal(r));
    g.setSelfUsername(app.backend.get()?.account.username ?? '');
    const syncAdmin = () => g.setAdmin(app.backend.get()?.account.role === 'admin', streamerMode.get());
    syncAdmin();
    const offStreamer = streamerMode.subscribe(syncAdmin);
    // The staff left a message: fetch it now, don't wait for the next check.
    const offNotice = props.session.client.events.on('notice', () => void app.checkNotices());
    setGame(g);
    app.game = g;
    // A Blinkie was used: the controller carries you through.
    const offPortal = g.stores.portal.subscribe(() => {
      const req = g.stores.portal.get();
      if (req?.menu) void app.portalToMenu();
      else if (req) void app.portal(req.handle, req.arrival);
    });
    // Out at the far end of the void: down to Lowerspace.
    const offLower = g.stores.lowerspace.subscribe(() => g.stores.lowerspace.get() && void app.toLowerspace());
    return () => {
      offLower();
      offPortal();
      offStreamer();
      offNotice();
      if (app.game === g) app.game = null;
      g.dispose();
      setGame(null);
    };
  }, [app, props.session, props.character]);

  return (
    <div className="game">
      <canvas ref={canvasRef} className="world" />
      {game && <VignetteOverlay engine={game.engine} />}
      {game && <Hud game={game} session={props.session} character={props.character} />}
      {/* Out of the HUD, so hiding the interface (F1) doesn't close it. */}
      {game && <GuestbookDialog game={game} />}
      {game && <ScreenshotDialog game={game} roomName={roomName} canCover={canEdit && !IS_PAGES} />}
      <ReconnectPill show={reconnecting} />
      {touch && <RotateHint />}
      <FpsCounter />
    </div>
  );
}
