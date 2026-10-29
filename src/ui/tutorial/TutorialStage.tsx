import { useEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../app/App';
import { useI18n } from '../../i18n';
import { LINES, type LineId } from '../../tutorial/lines';
import { preloadTutorial, type TutorialKit } from '../../tutorial/preload';
import { pop, setTutorialMuted, tutorialMuted } from '../../tutorial/sound';
import { endTutorial, guideSticker, tabListGuide, tutorialRun } from '../../tutorial/startTutorial';
import { GUIDE_USERNAME } from '../../tutorial/kiss';
import { ServerBackend } from '../../backend/ServerBackend';
import { useStore } from '../hooks';
import { keybinds, primaryLabel } from '../../game/input/keybinds';
import { prefersReducedMotion } from '../motion/spring';
import { LoadingBar } from '../primitives/LoadingBar';
import { CornerPill, PILL_D } from './CornerPill';
import { GuideLayer, type Guide } from './Guide';
import { CrossIcon, SpeakerIcon } from './PenIcons';
import { finalScene, introScene, matiaScene, profileScene, SceneCancelled, socialScene, worldScene, type SceneKit } from './scenes';
import { RoomVisit } from '../../tutorial/guide/roomVisit';
import { blockAlways, clickOn, fence, OFF_IN_TUTORIAL, pencilLoop, until } from './stageTools';
import './tutorial.css';

type Phase = 'load' | 'play';

/**
 * The tutorial while it plays: the loading bar, the darkness and the spotlight, Церетэл and his
 * scenes, and in the corner the way out and the sound. Mounted once for the whole app (the scenes
 * go from screen to screen); empty while no tutorial runs.
 */
export function TutorialStage() {
  const app = useApp();
  const run = useStore(tutorialRun);
  const backend = useStore(app.backend);
  // Signed out (or another account) in the middle: that tutorial is over.
  useEffect(() => {
    if (run && backend?.account.id !== run.accountId) endTutorial(false);
  }, [run, backend]);
  return run ? <Stage key={run.accountId} nick={run.nick} /> : null;
}

function Stage(props: { nick: string }) {
  const app = useApp();
  const { t, lang } = useI18n();
  const [phase, setPhase] = useState<Phase>('load');
  const [target, setTarget] = useState(0);
  const [kit, setKit] = useState<TutorialKit | null>(null);
  const [guide, setGuide] = useState<Guide | null>(null);
  const [dark, setDark] = useState({ level: 0, ms: 0 });
  const [beam, setBeam] = useState(false);
  const [muted, setMuted] = useState(tutorialMuted);
  const [leaving, setLeaving] = useState(false);
  const spot = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  const langRef = useRef(lang);
  langRef.current = lang;
  const kitRef = useRef(kit);
  kitRef.current = kit;

  // Everything the scenes need, fetched now; his textures warmed on the GPU once he exists.
  useEffect(() => {
    alive.current = true;
    preloadTutorial(app.persistence.assets, (p) => alive.current && setTarget(p)).then(
      (k) => alive.current && setKit(k),
      () => alive.current && endTutorial(false),
    );
    return () => {
      alive.current = false;
    };
  }, [app]);
  useEffect(() => {
    if (!guide || !kit) return;
    guide.voice = true;
    guide.ctrl.onPop = (out) => pop(out);
    // A handle for the e2e check.
    if (new URLSearchParams(location.search).has('e2e')) (window as unknown as { __guideStage?: Guide }).__guideStage = guide;
    void guide.ctrl.warm([kit.character, ...Object.values(kit.faces)]).then(() => alive.current && setTarget(1));
  }, [guide, kit]);

  // What a scene put up (the loop, the fence, invisible floors), taken down when it ends or is left.
  const props_ = useRef<{ loop: (() => void) | null; fence: (() => void) | null; floors: Element[] }>({ loop: null, fence: null, floors: [] });
  const clearProps = () => {
    const p = props_.current;
    p.loop?.();
    p.fence?.();
    for (const f of p.floors) f.remove();
    props_.current = { loop: null, fence: null, floors: [] };
  };
  useEffect(() => clearProps, []);
  // The buttons that would derail the story are off for as long as the tutorial runs.
  useEffect(() => blockAlways(OFF_IN_TUTORIAL), []);

  const kitFor = (g: Guide): SceneKit => {
    const check = () => {
      if (!alive.current) throw new SceneCancelled();
    };
    const wait = (ms: number) =>
      new Promise<void>((done) => setTimeout(done, ms)).then(check);
    const kit: SceneKit = {
      guide: g,
      line: (id: LineId) => LINES[langRef.current][id],
      dark: (level, ms) => {
        setDark({ level, ms: prefersReducedMotion() ? 0 : ms });
        return wait(ms);
      },
      beam: (on) => setBeam(on),
      spot: () => spot.current,
      wait,
      sayUntil: async (id, done) => {
        if (done()) return;
        let over = false;
        const said = kit.say(id).finally(() => (over = true));
        await until(() => over || done(), () => alive.current).catch(() => undefined);
        if (!over) g.hush();
        await said;
      },
      say: (id, onCue) => {
        check();
        let text = LINES[langRef.current][id];
        // «Нажмите Enter»: the key the player's chat really opens with («Клавиши» may have changed it).
        if (id === 'social3') text = text.replace('Enter', primaryLabel('chat', langRef.current, keybinds.get()) ?? 'Enter');
        return g.say(text, { onCue }).then(check);
      },
      app,
      point: (target) => {
        props_.current.loop?.();
        props_.current.loop = target ? pencilLoop(target) : null;
        // A short screen (a phone): what to press may be below the edge - brought into view.
        const el = target?.();
        const r = el?.getBoundingClientRect();
        if (el && r && (r.bottom > innerHeight || r.top < 0)) el.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
      },
      fenceTo: (allowed, except) => {
        props_.current.fence?.();
        props_.current.fence = allowed ? fence(allowed, except) : null;
      },
      until: (test) => until(test, () => alive.current).catch(() => { throw new SceneCancelled(); }),
      clickOn: (sel) => clickOn(sel, () => alive.current).catch(() => { throw new SceneCancelled(); }),
      floorAt: (x, y, width) => {
        const el = document.createElement('div');
        el.className = 'tut-floor';
        el.style.cssText = `position:fixed;left:${x - width / 2}px;top:${y}px;width:${width}px;height:2px;pointer-events:none`;
        document.body.appendChild(el);
        props_.current.floors.push(el);
        return el;
      },
      tabRow: (on) => {
        const c = kitRef.current?.character;
        tabListGuide.set(on && c ? { id: 'tutorial-guide', name: t('tutorialGuideName'), username: GUIDE_USERNAME, role: 'guest', isSelf: false, character: c } : null);
      },
      visitRoom: () => {
        const game = app.game;
        const c = kitRef.current?.character;
        return game && c && app.screen.get().name === 'game' ? new RoomVisit(game, app.persistence.assets, c) : null;
      },
      chatNote: (kind, who) => {
        app.game?.stores.chat.update((lines) => [...lines, { id: `tut-${kind}-${Date.now()}`, kind: 'system', system: kind, name: '', username: '', authorId: '', text: who, at: Date.now() }]);
      },
      kiss: async () => {
        const b = app.backend.get();
        if (!(b instanceof ServerBackend) || !kitRef.current?.kiss) return false;
        try {
          const r = await b.tutorialKiss(kitRef.current.kiss, langRef.current);
          if (r.sticker) guideSticker.set(r.sticker);
          return !!r.sticker;
        } catch {
          // No account of his on this server, or no answer: no kiss, the scene goes on.
          return false;
        }
      },
    };
    return kit;
  };

  // The scenes, once loaded.
  useEffect(() => {
    if (phase !== 'play' || !guide) return;
    const k = kitFor(guide);
    void (async () => {
      await introScene(k);
      await matiaScene(k, (key) => t(key));
      await socialScene(k, (key) => t(key));
      await profileScene(k, (key) => t(key));
      await worldScene(k, (key) => t(key));
      await finalScene(k);
      clearProps();
      // Gone through: the cap circle goes, «Пройти туториал снова» stays in «Аккаунт».
      endTutorial(true);
      // ...and its badge, with the award scene at once.
      const b = app.backend.get();
      if (b instanceof ServerBackend) await b.tutorialDone().then(() => app.checkNotices()).catch(() => undefined);
    })().catch((e: unknown) => {
      clearProps();
      if (!(e instanceof SceneCancelled)) console.error(e);
    });
    // The scenes start once; kitFor reads the live state through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, guide]);

  // Leaving in the middle: he says goodbye in his own way and goes «Пуф!» - the cap circle comes back.
  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    alive.current = false;
    clearProps();
    if (!guide || phase === 'load') return endTutorial(false);
    guide.hush();
    // The dark (and the spotlight) stay while he says goodbye; they go out with him.
    if (guide.ctrl.visible) {
      await guide.say(LINES[langRef.current].exit1);
      await guide.say(LINES[langRef.current].exit2);
      await guide.ctrl.vanish();
    }
    if (dark.level > 0) {
      setBeam(false);
      setDark({ level: 0, ms: 500 });
      await new Promise((r) => setTimeout(r, 500));
    }
    endTutorial(false);
  };

  useEffect(() => {
    if (!guide || !(phase === 'load' || dark.level > 0)) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      e.preventDefault();
      e.stopPropagation();
      guide.skip();
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [guide, phase, dark.level]);

  // In a room the corner circles go under the top-left panel (the Матия, the room's @id and name),
  // and on a phone under the chat too (it sits there, under that panel).
  const screen = useStore(app.screen);
  const [cornerTop, setCornerTop] = useState<number | null>(null);
  useEffect(() => {
    if (screen.name !== 'game') return setCornerTop(null);
    const measure = () => {
      const hud = document.querySelector('.hud-tl')?.getBoundingClientRect();
      const chat = document.querySelector('.touch .chat')?.getBoundingClientRect();
      const left = [hud, chat].filter((r): r is DOMRect => !!r && r.height > 0 && r.left < 120);
      setCornerTop(left.length ? Math.round(Math.max(...left.map((r) => r.bottom)) + 12) : null);
    };
    measure();
    const id = setInterval(measure, 400);
    return () => clearInterval(id);
  }, [screen.name]);

  const toggleSound = () => {
    setTutorialMuted(!muted);
    setMuted(!muted);
  };

  return (
    <>
      {phase === 'load' && <LoadingBar target={target} onFull={() => setPhase('play')} caption={t('tutorialLoading')} />}
      {createPortal(
        // While the stage is dark the page under it does nothing: a click (or Space/Enter) only hurries him on.
        <div className="tut-scene" aria-hidden data-blocking={phase === 'load' || dark.level > 0 || undefined} onPointerDown={() => guide?.skip()}>
          {/* The paper laid over the page while it loads, then the darkness over it. */}
          <div className="tut-paper" style={{ opacity: phase === 'load' || dark.level > 0 ? 1 : 0 }} />
          <div className="tut-dark" style={{ opacity: dark.level, transitionDuration: `${dark.ms}ms` }} />
          <Spotlight on={beam} floorRef={spot} />
        </div>,
        document.body,
      )}
      {kit && <GuideLayer assets={app.persistence.assets} character={kit.character} nick={props.nick} onReady={setGuide} />}
      {createPortal(
        <div className="tut-corners" style={cornerTop === null ? undefined : ({ '--tut-top': `${cornerTop}px` } as CSSProperties)}>
          <CornerPill className="float-in tut-exit" icon={<CrossIcon size={20} />} label={t('tutorialExit')} onClick={() => void leave()} />
          <CornerPill className="float-in tut-sound" style={{ top: `calc(var(--tut-top) + ${PILL_D + 8}px)` }} icon={<SpeakerIcon size={22} muted={muted} />} label={muted ? t('tutorialSoundOn') : t('tutorialSoundOff')} pressed={muted} onClick={toggleSound} />
        </div>,
        document.body,
      )}
    </>
  );
}

/**
 * The spotlight over an empty floor in the dark: a flat triangle of light from a point above and the
 * disc it makes on the floor. It comes on with a flicker, like a real one.
 */
function Spotlight(props: { on: boolean; floorRef: RefObject<HTMLDivElement> }) {
  return (
    <div className={`tut-spot ${props.on ? 'on' : ''}`}>
      <div className="tut-beam" />
      <div className="tut-pool" />
      <div ref={props.floorRef} className="tut-spot-floor" />
    </div>
  );
}
