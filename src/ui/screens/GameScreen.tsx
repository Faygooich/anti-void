import { useEffect, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { HUD } from '../../config/player';
import { ObjectEditorPanel } from '../../editor/object/ObjectEditorPanel';
import { GameSession } from '../../game/GameSession';
import { useI18n, type MessageKey } from '../../i18n';
import { resolveProfile } from '../../model/profiles';
import type { NetworkSession } from '../../network/RoomManager';
import type { CharacterData } from '../../types/character';
import { pickFile } from '../../utils/download';
import { useStore } from '../hooks';
import { usePresence } from '../motion/usePresence';
import { Button } from '../primitives/controls';
import { Dialog } from '../primitives/Dialog';
import { canManage } from '../../types/player';
import { ChatPanel } from './game/ChatPanel';
import { GuestbookDialog } from './game/GuestbookDialog';
import { ManualHostDialog } from './game/ManualHostDialog';
import { MusicPanel } from './game/MusicPanel';
import { PlayersPanel } from './game/PlayersPanel';
import { SettingsDialog } from './game/SettingsDialog';
import { WorldLabels } from './game/WorldLabels';
import { RoomHandleCard, RoomHandleChip } from './RoomCode';

/** How long the controls hint stays after entering, ms. */
const CONTROLS_HINT_MS = 9000;

function Hud(props: { game: GameSession; session: NetworkSession; character: CharacterData }) {
  const app = useApp();
  const { t, lang, setLang } = useI18n();
  const { game, session } = props;
  const client = session.client;
  const hint = useStore(game.stores.interactHint);
  const image = useStore(game.stores.image);
  const editor = useStore(game.stores.editor);
  const activity = useStore(game.stores.activity);
  const room = useStore(client.room);
  const role = useStore(client.role);
  const signaling = useStore(session.signaling);
  const music = useStore(game.music.status);
  const [menu, setMenu] = useState(false);
  const [manual, setManual] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [musicOpen, setMusicOpen] = useState(false);
  const [editorStart, setEditorStart] = useState<'choose' | 'list'>('choose');
  const [idle, setIdle] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const menuPresence = usePresence(menu);
  const [emotesOpen, setEmotesOpen] = useState(false);
  const emotePresence = usePresence(emotesOpen);
  const canEdit = role !== 'guest';
  const isOwner = canManage(role);
  const emotes = resolveProfile(props.character).emotes;

  useEffect(() => {
    setIdle(false);
    const timer = setTimeout(() => setIdle(true), HUD.idleFadeMs);
    return () => clearTimeout(timer);
  }, [activity]);

  useEffect(() => {
    const timer = setTimeout(() => setShowControls(false), CONTROLS_HINT_MS);
    return () => clearTimeout(timer);
  }, []);

  const openEditor = (start: 'choose' | 'list') => {
    setMenu(false);
    setMusicOpen(false);
    setEditorStart(start);
    game.enterEditor();
  };

  const loadSubspace = async () => {
    setMenu(false);
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.replaceSubspaceFromFile(session, file);
  };

  const closeMenu = (fn: () => void) => () => {
    setMenu(false);
    fn();
  };

  const quiet = idle && !menu && !editor.active && !musicOpen;
  const status = session.kind === 'server' ? 'online' : signaling;

  return (
    <>
      <WorldLabels stores={game.stores} />
      {!editor.active && !musicOpen && <ChatPanel game={game} enabled />}
      <GuestbookDialog game={game} />
      <div className="hud" data-idle={quiet} style={{ ['--hud-idle-opacity' as string]: String(HUD.idleOpacity) }}>
        <div className="hud-tl float-in">
          <div className="chip">
            <span className="muted">{t('yourMatia')}:</span> <strong style={{ fontWeight: 500 }}>{props.character.name}</strong>
          </div>
          <RoomHandleChip handle={room.handle} status={status} onClick={() => setCodeOpen(true)} />
          <span className="tiny muted">
            {room.name}
            {role !== 'guest' ? ` · ${t(`role_${role}` as MessageKey)}` : ''}
          </span>
        </div>

        {!editor.active && <PlayersPanel game={game} />}

        {!editor.active && !musicOpen && (
          <div className="hud-br float-in">
            <div style={{ position: 'relative' }}>
              {emotePresence.mounted && (
                <div className={`card menu-pop ${emotePresence.className}`} style={{ width: 190 }}>
                  {emotes.slice(0, 4).map((e, i) => (
                    <Button key={e} variant="ghost" onClick={() => game.emote(e)}>
                      <span className="kbd">{i + 1}</span> {t(`emote_${e}` as MessageKey)}
                    </Button>
                  ))}
                </div>
              )}
              <Button variant="ghost" onClick={() => setEmotesOpen(!emotesOpen)} aria-expanded={emotesOpen}>
                {t('emotes')}
              </Button>
            </div>
            <Button variant="ghost" onClick={() => setMusicOpen(true)} title={t('music')}>
              {music.playing ? '♪ ' : ''}
              {t('music')}
            </Button>
            {canEdit && (
              <Button variant="primary" onClick={() => openEditor('choose')}>
                {t('createObject')}
              </Button>
            )}
            <div style={{ position: 'relative' }}>
              {menuPresence.mounted && (
                <div className={`card menu-pop ${menuPresence.className}`}>
                  {canEdit && (
                    <Button variant="ghost" onClick={() => openEditor('list')}>
                      {t('editObjects')}
                    </Button>
                  )}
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
                  <Button variant="ghost" onClick={() => setLang(lang === 'ru' ? 'en' : 'ru')}>
                    {t('langSwitch')}
                  </Button>
                  <hr className="divider" />
                  <Button variant="ghost" onClick={() => app.leaveGame()}>
                    {t('exit')}
                  </Button>
                </div>
              )}
              <Button onClick={() => setMenu(!menu)} aria-expanded={menu}>
                {t('menu')}
              </Button>
            </div>
          </div>
        )}

        <div className="hud-bc">
          {hint && !editor.active ? (
            <div className="hint-pill float-in" key={hint}>
              <span className="kbd">E</span> {hint}
            </div>
          ) : editor.placing ? (
            <div className="hint-pill float-in">{t('placeHint')}</div>
          ) : music.blocked ? (
            <div className="hint-pill float-in tiny">{t('musicBlocked')}</div>
          ) : (
            showControls && !editor.active && <div className="hint-pill float-in tiny muted">{t('controlsHint')}</div>
          )}
        </div>
      </div>

      {editor.active && <ObjectEditorPanel game={game} assets={app.persistence.assets} startWith={editorStart} onDone={() => game.exitEditor()} />}
      {musicOpen && !editor.active && <MusicPanel game={game} assets={app.persistence.assets} onClose={() => setMusicOpen(false)} />}

      {image && (
        <div className="image-overlay float-in" onClick={() => game.stores.image.set(null)}>
          <img src={image.url} alt="" />
        </div>
      )}

      {session.createManualInvite && <ManualHostDialog open={manual} session={session} onClose={() => setManual(false)} />}
      <SettingsDialog
        open={settingsOpen && isOwner}
        client={client}
        onClose={() => setSettingsOpen(false)}
        onPlaceGuestbook={() => {
          setSettingsOpen(false);
          game.placeGuestbook(t('guestbookObject'));
        }}
      />
      <Dialog open={codeOpen} onClose={() => setCodeOpen(false)} label={t('roomHandle')}>
        <div className="stack">
          <RoomHandleCard handle={room.handle} serverUrl={session.serverUrl} />
          {session.kind === 'p2p' && signaling === 'offline' && <span className="small muted">{t('signalingOffline')}</span>}
          <div className="row" style={{ justifyContent: 'center' }}>
            <Button onClick={() => setCodeOpen(false)}>{t('close')}</Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** The subspace itself: the 3D world with the light HUD floating above it. */
export function GameScreen(props: { session: NetworkSession; character: CharacterData }) {
  const app = useApp();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [game, setGame] = useState<GameSession | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const g = new GameSession(canvas, props.session, props.character, app.persistence.assets);
    g.setSelfUsername(app.backend.get()?.account.username ?? '');
    setGame(g);
    app.game = g;
    return () => {
      app.game = null;
      g.dispose();
      setGame(null);
    };
  }, [app, props.session, props.character]);

  return (
    <div className="game">
      <canvas ref={canvasRef} className="world" />
      {game && <Hud game={game} session={props.session} character={props.character} />}
    </div>
  );
}
