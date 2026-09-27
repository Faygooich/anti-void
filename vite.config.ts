import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// A relative base makes every asset URL relative to index.html, so the same build works on
// GitHub Pages under /<repo>/, under any other sub-path, and from the LAN server at /.
// BASE_PATH can still force an absolute base if a host ever needs one.
const base = process.env.BASE_PATH ?? './';

// `npm run dev` (server edition) talks to a local `npm run server` through this proxy, so the page
// finds its server on its own origin exactly like the production build served by the server.
const DEV_SERVER = process.env.DEV_API ?? 'http://localhost:8080';

export default defineConfig(({ command, mode }) => ({
  base: command === 'build' ? base : '/',
  plugins: [react()],
  server:
    mode === 'pages'
      ? {}
      : {
          proxy: {
            '/api': DEV_SERVER,
            '/ws': { target: DEV_SERVER.replace(/^http/, 'ws'), ws: true },
          },
        },
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'], vendor: ['react', 'react-dom', 'jszip', 'idb', 'peerjs', 'gifuct-js'] },
      },
    },
  },
  preview: { port: 4173 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'tools/**/*.test.ts', 'server/**/*.test.ts'],
  },
}));
