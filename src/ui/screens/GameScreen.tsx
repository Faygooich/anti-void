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
import { Button } from '../primitives/controls';
import { usePresence } from '../motion/usePresence';
import { ManualHostDialog } from './game/ManualHostDialog';
import { WorldLabels } from './game/WorldLabels';
import { RoomCodeChip, RoomCodeCard } from './RoomCode';
import { Dialog } from '../primitives/Dialog';

/** How long the controls hint stays after entering, ms. */
const CONTROLS_HINT_MS = 9000;

function Hud(props: { game: GameSession; session: NetworkSession; character: CharacterData }) {
  const app = useApp();
  const { t, lang, setLang } = useI18n();
  const { game, session } = props;
  const players = useStore(game.stores.players);
  const hint = useStore(game.stores.interactHint);
  const image = useStore(game.stores.image);
  const editor = useStore(game.stores.editor);
  const activity = useStore(game.stores.activity);
  const code = useStore(session.code);
  const signaling = useStore(session.signaling);
  const [menu, setMenu] = useState(false);
  const [manual, setManual] = useState(false);
  const [codeOpen, setCodeOpen] = useState(false);
  const [editorStart, setEditorStart] = useState<'choose' | 'list'>('choose');
  const [idle, setIdle] = useState(false);
  const [showControls, setShowControls] = useState(true);
  const menuPresence = usePresence(menu);
  const [emotesOpen, setEmotesOpen] = useState(false);
  const emotePresence = usePresence(emotesOpen);
  const isOwner = session.role === 'owner';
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
    setEditorStart(start);
    game.enterEditor();
  };

  const loadSubspace = async () => {
    setMenu(false);
    const file = await pickFile('.subspace,application/zip');
    if (file) await app.replaceSubspaceFromFile(session, file);
  };

  const quiet = idle && !menu && !editor.active;

  return (
    <>
      <WorldLabels stores={game.stores} />
      <div className="hud" data-idle={quiet} style={{ ['--hud-idle-opacity' as string]: String(HUD.idleOpacity) }}>
        <div className="hud-tl float-in">
          <div className="chip">
            <span className="muted">{t('yourMatia')}:</span> <strong style={{ fontWeight: 500 }}>{props.character.name}</strong>
          </div>
          <div onClick={() => setCodeOpen(true)}>
            <RoomCodeChip code={code} status={session.kind === 'server' ? 'online' : signaling} />
          </div>
          {session.kind === 'server' && <span className="tiny muted">{session.serverUrl}</span>}
        </div>

        {!editor.active && (
          <div className="hud-tr float-in">
            <span className="tiny muted">
              {t('playersInRoom')} · {players.length}
            </span>
            <div className="players stagger">
              {players.map((p) => (
                <span key={p.id} className="chip">
                  <span className="dot" data-status="online" />
                  {p.name}
                  {p.isSelf && <span className="muted">· {t('you')}</span>}
                  {p.isOwner && <span className="muted">· {t('host')}</span>}
                </span>
              ))}
            </div>
          </div>
        )}

        {!editor.active && (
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
            {isOwner && (
              <Button variant="primary" onClick={() => openEditor('choose')}>
                {t('createObject')}
              </Button>
            )}
            <div style={{ position: 'relative' }}>
              {menuPresence.mounted && (
                <div className={`card menu-pop ${menuPresence.className}`}>
                  {isOwner && (
                    <Button variant="ghost" onClick={() => openEditor('list')}>
                      {t('editObjects')}
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setMenu(false);
                      void app.saveSubspaceToFile(session);
                    }}
                  >
                    {t('saveSubspace')}
                  </Button>
                  {isOwner && (
                    <Button variant="ghost" onClick={() => void loadSubspace()}>
                      {t('loadSubspace')}
                    </Button>
                  )}
                  {isOwner && session.kind === 'p2p' && (
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setMenu(false);
                        setManual(true);
                      }}
                    >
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
          ) : (
            showControls && !editor.active && <div className="hint-pill float-in tiny muted">{t('controlsHint')}</div>
          )}
        </div>
      </div>

      {editor.active && (
        <ObjectEditorPanel
          game={game}
          assets={app.persistence.assets}
          startWith={editorStart}
          onDone={() => game.exitEditor()}
        />
      )}

      {image && (
        <div className="image-overlay float-in" onClick={() => game.stores.image.set(null)}>
          <img src={image.url} alt="" />
        </div>
      )}

      <ManualHostDialog open={manual} session={session} onClose={() => setManual(false)} />
      <Dialog open={codeOpen} onClose={() => setCodeOpen(false)} label={t('roomCode')}>
        <div className="stack">
          <RoomCodeCard code={code} serverUrl={session.serverUrl} />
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
