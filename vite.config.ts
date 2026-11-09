import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants as zlib, gzip } from 'node:zlib';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// A relative base makes every asset URL relative to index.html, so the same build works on
// GitHub Pages under /<repo>/, under any other sub-path, and from the LAN server at /.
// BASE_PATH can still force an absolute base if a host ever needs one.
const base = process.env.BASE_PATH ?? './';

// `npm run dev` (server edition) talks to a local `npm run server` through this proxy, so the page
// finds its server on its own origin exactly like the production build served by the server.
const DEV_SERVER = process.env.DEV_API ?? 'http://localhost:8080';

const COMPRESSIBLE = /\.(js|css|html|svg|json|webmanifest)$/i;

/**
 * Writes `.br` and `.gz` next to every text file of the build over 1 KB, once, at build time; the
 * server hands them to browsers that accept them (server/index.ts). Static hosts that don't know
 * about them (GitHub Pages) just leave them unused.
 */
function precompress(): Plugin {
  let outDir = 'dist';
  const brotli = promisify(brotliCompress);
  const gz = promisify(gzip);
  async function walk(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) out.push(...(await walk(full)));
      else if (e.isFile() && COMPRESSIBLE.test(e.name)) out.push(full);
    }
    return out;
  }
  return {
    name: 'anti-void-precompress',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    async closeBundle() {
      const files = await walk(outDir).catch(() => []);
      await Promise.all(
        files.map(async (file) => {
          if ((await stat(file)).size <= 1024) return;
          const data = await readFile(file);
          const br = await brotli(data, { params: { [zlib.BROTLI_PARAM_QUALITY]: 11, [zlib.BROTLI_PARAM_SIZE_HINT]: data.length } });
          await writeFile(file + '.br', br);
          await writeFile(file + '.gz', await gz(data, { level: 9 }));
        }),
      );
    },
  };
}

export default defineConfig(({ command, mode }) => ({
  base: command === 'build' ? base : '/',
  plugins: [react(), precompress()],
  // Their .wasm files are found relative to the module, which pre-bundling would move.
  optimizeDeps: { exclude: ['@jsquash/png', '@jsquash/webp', 'libav.js'] },
  worker: { format: 'es' },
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
