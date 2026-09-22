import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { applyMotionTokens } from './ui/motion/tokens';
import './ui/styles.css';
import './ui/layout.css';

applyMotionTokens();

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}
