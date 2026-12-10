import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { IS_PAGES } from './config/target';
import { watchTouchUI } from './game/input/touch';
import { guardStrayFileDrops } from './ui/dnd';
import { applyMotionTokens } from './ui/motion/tokens';
import './ui/styles.css';
import './ui/layout.css';
import './ui/sketch/sketch.css';
import './ui/profile/profile-phone.css';
import './ui/scrollbars.css';
import './ui/phone.css';
import { installSketchSurfaces } from './ui/sketch/surfaces';
import { installInkScroll } from './ui/sketch/inkScroll';
import { installUiColors } from './ui/uiColors';
import { startSeason } from './app/season';
import { learnFromRoom } from './app/serverClock';
import { installSeasonFavicon } from './ui/season/seasonFavicon';
import { RoomClient } from './network/RoomClient';

applyMotionTokens();
installUiColors();
installSketchSurfaces();
installInkScroll();
watchTouchUI();
guardStrayFileDrops();
startSeason();
installSeasonFavicon();
// A room's ping knows the server's clock best (only the server edition's rooms run on the server).
if (!IS_PAGES) RoomClient.onClock = learnFromRoom;

// The server edition keeps an "update loading" page ready for when the server restarts (public/sw.js).
if (import.meta.env.PROD && !IS_PAGES && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js').catch(() => undefined));
}

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
