import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { mergeConfig, type Plugin, type UserConfig } from 'vite';
import gameConfig from '../../vite.config';

// The real game (Pages edition) for the promo's live shots: the same as `npx vite --mode pages`,
// plus live-prelude.js run before anything else, which puts the page on a virtual clock that only
// moves frame by frame. Started as: npx vite --config tools/promo/vite.live.config.ts --mode pages
const repo = fileURLToPath(new URL('../..', import.meta.url));
const prelude = readFileSync(fileURLToPath(new URL('./live-prelude.js', import.meta.url)), 'utf8');

function injectPrelude(): Plugin {
  return {
    name: 'promo-live-prelude',
    transformIndexHtml: () => [{ tag: 'script', children: prelude, injectTo: 'head-prepend' }],
  };
}

export default (env: { command: 'serve' | 'build'; mode: string; isSsrBuild?: boolean; isPreview?: boolean }) => {
  const base = (typeof gameConfig === 'function' ? gameConfig(env) : gameConfig) as UserConfig;
  return mergeConfig(base, {
    root: repo,
    plugins: [injectPrelude()],
    server: { host: '127.0.0.1', port: 5297, strictPort: true, watch: { ignored: ['**/tools/promo/.local/**', '**/tools/promo/out/**', '**/e2e/out/**'] } },
    // live-mount.tsx's own imports, optimised up front: one found mid-shot reloads the page under the script.
    optimizeDeps: { include: ['fflate'] },
  });
};
