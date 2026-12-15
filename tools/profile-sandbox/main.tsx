/**
 * The profile sandbox: the real game client over a pretend server in the page (mockServer.ts),
 * opened straight on a sample profile. A small bar switches between looking as its owner and as
 * a guest, and resets everything.
 */
import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '../../src/app/App';
import type { AppController } from '../../src/app/AppController';
import { applyMotionTokens } from '../../src/ui/motion/tokens';
import '../../src/ui/styles.css';
import '../../src/ui/layout.css';
import '../../src/ui/sketch/sketch.css';
import '../../src/ui/profile/profile-phone.css';
import '../../src/ui/scrollbars.css';
import '../../src/ui/phone.css';
import { installSketchSurfaces } from '../../src/ui/sketch/surfaces';
import { installInkScroll } from '../../src/ui/sketch/inkScroll';
import { installUiColors } from '../../src/ui/uiColors';
import { watchTouchUI } from '../../src/game/input/touch';
import './sandbox.css';
import { GUEST, installMockServer, OWNER, resetSandbox, type Identity } from './mockServer';

const WHO = 'anti-void.profile-sandbox.who';
const readWho = (): Identity => {
  try {
    return sessionStorage.getItem(WHO) === 'guest' ? 'guest' : 'owner';
  } catch {
    return 'owner';
  }
};
const START = location.pathname;

/** Back to the page's own address (the profile moves it to /@name) and start over. */
function restart(who: Identity) {
  try {
    sessionStorage.setItem(WHO, who);
  } catch {
    // stays the owner
  }
  history.replaceState(null, '', START + '?e2e=1');
  location.reload();
}

function Bar(props: { who: Identity }) {
  const [asking, setAsking] = useState(false);
  return (
    <div className="sandbox-bar" role="toolbar" aria-label="Песочница профиля">
      <span className="sandbox-title">Песочница профиля</span>
      <span className="sandbox-label">Смотреть как</span>
      <div className="segmented" role="group">
        <button type="button" aria-pressed={props.who === 'owner'} onClick={() => props.who !== 'owner' && restart('owner')}>
          Владелец @{OWNER}
        </button>
        <button type="button" aria-pressed={props.who === 'guest'} onClick={() => props.who !== 'guest' && restart('guest')}>
          Гость @{GUEST}
        </button>
      </div>
      {asking ? (
        <span className="sandbox-ask">
          Всё вернётся к примеру.
          <button type="button" className="sandbox-link danger" onClick={() => (resetSandbox(), restart(props.who))}>
            Сбросить
          </button>
          <button type="button" className="sandbox-link" onClick={() => setAsking(false)}>
            Отмена
          </button>
        </span>
      ) : (
        <button type="button" className="sandbox-link" onClick={() => setAsking(true)}>
          Сбросить всё
        </button>
      )}
    </div>
  );
}

async function start() {
  const who = readWho();
  await installMockServer(who);
  // The game hands its controller to automated checks behind ?e2e: the sandbox drives it the same way.
  history.replaceState(null, '', START + '?e2e=1');
  applyMotionTokens();
  installUiColors();
  installSketchSurfaces();
  installInkScroll();
  watchTouchUI();
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
  createRoot(document.getElementById('sandbox-bar')!).render(<Bar who={who} />);

  // Signed in as the chosen one, then straight to the sample profile.
  const app = await new Promise<AppController>((resolve) => {
    const tick = () => {
      const a = (window as unknown as { __antiVoid?: AppController }).__antiVoid;
      if (a && ['auth', 'home'].includes(a.screen.get().name)) resolve(a);
      else setTimeout(tick, 100);
    };
    tick();
  });
  if (app.screen.get().name === 'auth') await app.authenticate('login', who === 'owner' ? OWNER : GUEST, 'sandbox');
  const home = () => app.screen.get().name === 'home';
  while (!home()) await new Promise((r) => setTimeout(r, 100));
  app.openProfile(OWNER);
}

void start();
