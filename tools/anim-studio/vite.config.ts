import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { studioFs } from './server/studioFs';

// The animation studio: a separate dev-only site (`npm run studio`). It imports the game's own
// renderer and animator from ../../src, so the preview is exactly what the game draws, and writes
// its results into src/content/anim through the studioFs middleware. The game build never sees it.
const here = fileURLToPath(new URL('.', import.meta.url));
const repo = fileURLToPath(new URL('../..', import.meta.url));

export default defineConfig({
  root: here,
  envDir: repo,
  publicDir: false,
  plugins: [react(), studioFs(repo)],
  server: {
    port: 5174,
    strictPort: true,
    fs: { allow: [repo] },
    // The studio keeps its own copy of what it edits: a save must not reload the page under it.
    watch: { ignored: ['**/src/content/anim/**'] },
  },
});
