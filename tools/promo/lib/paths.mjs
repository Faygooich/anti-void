import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROMO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO = resolve(PROMO, '../..');
export const LOCAL = join(PROMO, '.local');
export const OUT = join(PROMO, 'out');
export const filmDir = (name) => join(LOCAL, 'films', name);
export const PORT = 5195;
export const LIVE_PORT = 5297;
export const BASE = `http://127.0.0.1:${PORT}/`;
export const LIVE_BASE = `http://127.0.0.1:${LIVE_PORT}/`;
