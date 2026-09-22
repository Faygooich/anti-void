import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// A relative base makes every asset URL relative to index.html, so the same build works on
// GitHub Pages under /<repo>/, under any other sub-path, and from the LAN server at /.
// BASE_PATH can still force an absolute base if a host ever needs one.
const base = process.env.BASE_PATH ?? './';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? base : '/',
  plugins: [react()],
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: { three: ['three'], vendor: ['react', 'react-dom', 'jszip', 'idb', 'peerjs'] },
      },
    },
  },
  preview: { port: 4173 },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
