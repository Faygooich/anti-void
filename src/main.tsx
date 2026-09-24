import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { watchTouchUI } from './game/input/touch';
import { guardStrayFileDrops } from './ui/dnd';
import { applyMotionTokens } from './ui/motion/tokens';
import './ui/styles.css';
import './ui/layout.css';

applyMotionTokens();
watchTouchUI();
guardStrayFileDrops();

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
