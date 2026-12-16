import { Component, createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode } from 'react';
import { I18nProvider, translate, useI18n } from '../i18n';
import { ToastProvider, useToast } from '../ui/primitives/Toasts';
import { useStore } from '../ui/hooks';
import { AppController } from './AppController';
import { HomeScreen } from '../ui/screens/HomeScreen';
import { MatiaChoiceScreen } from '../ui/screens/MatiaChoiceScreen';
import { AuthScreen, ServerScreen } from '../ui/screens/AuthScreens';
import { ConsentScreen } from '../ui/screens/Consent';
import { MatiasScreen } from '../ui/screens/MatiasScreen';
import { AccountScreen } from '../ui/screens/AccountScreen';
import { AdminScreen } from '../ui/screens/AdminScreen';
import { GuestbookScreen } from '../ui/screens/GuestbookScreen';
import { WorldsScreen } from '../ui/screens/WorldsScreen';
import { JoinScreen } from '../ui/screens/JoinScreen';
import { ConnectingScreen } from '../ui/screens/ConnectingScreen';
import { CharacterEditorScreen } from '../editor/character/CharacterEditorScreen';
import { GameScreen } from '../ui/screens/GameScreen';
import { Button } from '../ui/primitives/controls';
import { ProfileOverlay } from '../ui/profile/ProfileOverlay';
import { ReportDialog } from '../ui/report/ReportDialog';
import { NoticeHost } from '../ui/notices/NoticeHost';
import { AwardHost } from '../ui/badges/AwardScene';
import { EmoteAwardHost } from '../ui/badges/EmoteAward';
import { seasonPanelWanted } from '../ui/season/seasonPanelWanted';
import { SeasonLayer } from '../ui/season/SeasonLayer';
import { GroupPhotoWindow } from '../ui/photo/GroupPhotoWindow';
import { SupportHost } from '../ui/support/SupportMenu';
import { SpaceHost } from '../ui/support/SpaceMenu';
import { RoomPeekDialog } from '../ui/links/RoomPeekDialog';
import { GuideDemo } from '../ui/tutorial/GuideDemo';
import { TutorialStage } from '../ui/tutorial/TutorialStage';
import { HeavyRoomDialog } from '../ui/screens/game/HeavyRoomDialog';
import { PortalPasswordDialog } from '../ui/screens/game/PortalPasswordDialog';
import { EnterLoading } from '../ui/screens/EnterLoading';
import { AdminConsole } from '../ui/admin/AdminConsole';

/** The season's test clock: only the local build has it (never in a production bundle). */
const SeasonDevPanel = import.meta.env.DEV
  ? lazy(() =>
      // Vite may reload its dependencies on a fresh start and drop this import: try once more, then
      // go without the panel rather than take the app down with it.
      import('../ui/season/SeasonDevPanel')
        .catch(() => import('../ui/season/SeasonDevPanel'))
        .catch(() => ({ default: () => null })),
    )
  : null;

const ControllerCtx = createContext<AppController | null>(null);

export function useApp(): AppController {
  const c = useContext(ControllerCtx);
  if (!c) throw new Error('useApp outside App');
  return c;
}

/** A crash in one screen shows a calm card instead of a white page. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  override state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override componentDidCatch(error: Error) {
    console.error(error);
  }
  override render() {
    if (!this.state.error) return this.props.children;
    const lang = document.documentElement.lang === 'en' ? 'en' : 'ru';
    return (
      <div className="screen">
        <div className="card stack float-in" style={{ maxWidth: 420 }}>
          <h2 className="h2">{translate(lang, 'somethingWrong')}</h2>
          <p className="muted" style={{ margin: 0 }}>
            {translate(lang, 'somethingWrongText')}
          </p>
          <div>
            <Button variant="primary" onClick={() => location.reload()}>
              {translate(lang, 'reload')}
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

function Screens({ app }: { app: AppController }) {
  const screen = useStore(app.screen);
  const entering = useStore(app.entering);
  const toast = useToast();
  const { t } = useI18n();
  useEffect(() => {
    app.notify = (key, params, tone) => toast(t(key, params), tone);
    app.defaultName = t('defaultMatiaName');
  }, [app, toast, t]);

  switch (screen.name) {
    case 'boot':
      return <ConnectingScreen label="loading" />;
    case 'server':
      return <ServerScreen />;
    case 'auth':
      return <AuthScreen />;
    case 'consent':
      return <ConsentScreen />;
    case 'home':
      return <HomeScreen />;
    case 'account':
      return <AccountScreen />;
    case 'admin':
      return <AdminScreen />;
    case 'guestbook':
      return <GuestbookScreen />;
    case 'worlds':
      return <WorldsScreen />;
    case 'matias':
      return <MatiasScreen />;
    case 'matiaChoice':
      return <MatiaChoiceScreen intent={screen.intent} />;
    case 'editor':
      return <CharacterEditorScreen key={screen.character.id} intent={screen.intent} initial={screen.character} editorState={screen.editor} />;
    case 'join':
      return <JoinScreen key={`${screen.prefill}|${screen.needPassword}|${screen.error}`} prefill={screen.prefill} needPassword={screen.needPassword} error={screen.error} />;
    case 'connecting':
      // Under the loading bar's paper the spinner would be a second one.
      return entering ? <div className="screen" /> : <ConnectingScreen label={screen.label} />;
    case 'game':
      return <GameScreen key={screen.session.client.selfId + screen.session.client.room.get().id} session={screen.session} character={screen.character} arrival={screen.arrival ?? null} />;
  }
}

export function App() {
  const [app] = useState(() => new AppController());
  useEffect(() => {
    void app.boot();
    // Automated browser checks (npm run e2e) inspect state through this handle; opt-in only.
    if (new URLSearchParams(location.search).has('e2e')) (window as unknown as { __antiVoid: AppController }).__antiVoid = app;
  }, [app]);
  return (
    <ErrorBoundary>
      <I18nProvider>
        <ToastProvider>
          <ControllerCtx.Provider value={app}>
            {/* The New Year season behind the pages: falling snow, frost (under everything). */}
            <SeasonLayer />
            <Screens app={app} />
            <PortalPasswordDialog />
            <HeavyRoomDialog />
            <ProfileOverlay />
            <ReportDialog />
            <NoticeHost />
            <AwardHost />
            <EmoteAwardHost />
            <RoomPeekDialog />
            <TutorialStage />
            <EnterLoading />
            <AdminConsole />
            {/* «Групповое Фото» (New Year 2027): one editor, opened from the home circle and from the badge. */}
            <GroupPhotoWindow />
            {/* «Поддержать игру»: from the home link or by anti-void.ru/support, signed in or not. */}
            <SupportHost />
            {/* «Расширение памяти»: from «Аккаунт → Память» or by anti-void.ru/space. */}
            <SpaceHost />
            {/* ?guide: the tutorial's guide over any screen, with a test panel (local build only). */}
            {import.meta.env.DEV && new URLSearchParams(location.search).has('guide') && <GuideDemo />}
            {/* ?season or ?seasonAt=2026-12-29T12:00: the season's test clock (local build only, loaded lazily). */}
            {SeasonDevPanel && seasonPanelWanted() && (
              <Suspense fallback={null}>
                <SeasonDevPanel />
              </Suspense>
            )}
          </ControllerCtx.Provider>
        </ToastProvider>
      </I18nProvider>
    </ErrorBoundary>
  );
}
