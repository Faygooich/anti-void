// The profile sandbox: the game client over a pretend server, as one static page (an artifact).
//   node node_modules/vite/bin/vite.js build --config tools/profile-sandbox/vite.config.ts --outDir <dir>
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  root: path.resolve(__dirname),
  base: './',
  plugins: [react()],
  // Its own deps cache: parallel vites sharing node_modules/.vite serve mixed React copies.
  cacheDir: path.resolve(__dirname, '../../node_modules/.vite-profile-sandbox'),
  // A worktree reaches node_modules through a link; let fonts through it.
  server: { fs: { strict: false } },
  // The server edition (accounts and profiles), not the GitHub Pages one.
  define: { 'import.meta.env.VITE_TARGET': JSON.stringify('server') },
  build: {
    target: 'es2022',
    sourcemap: false,
    emptyOutDir: true,
    chunkSizeWarningLimit: 4000,
    rollupOptions: { output: { manualChunks: { three: ['three'], vendor: ['react', 'react-dom', 'jszip', 'idb', 'peerjs', 'gifuct-js'] } } },
  },
});
