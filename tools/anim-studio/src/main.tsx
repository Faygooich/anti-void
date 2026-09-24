import '@fontsource-variable/manrope';
import { createRoot } from 'react-dom/client';
import { AssetStore } from '../../../src/storage/AssetStore';
import { openKv } from '../../../src/storage/db';
import { App } from './App';
import './studio.css';

// The studio has its own origin (port 5174), so its IndexedDB — the Матии imported from
// .subspace files — is separate from the game's.
void openKv().then((kv) => {
  createRoot(document.getElementById('root')!).render(<App assets={new AssetStore(kv)} />);
});
