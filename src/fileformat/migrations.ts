import { FORMAT_VERSION } from './format';

/** The parsed JSON files of a bundle, before validation. */
export interface RawBundle {
  manifest: Record<string, unknown>;
  files: Record<string, unknown>;
}

/**
 * `MIGRATIONS[n]` upgrades a bundle from format n to n+1. Each step is pure data reshaping:
 * `.subspace` files never contain code, and migrations never execute anything from them.
 *
 * Example for a future format 2:
 *   1: (b) => ({ ...b, files: { ...b.files, 'subspace.json': addField(b.files['subspace.json']) } }),
 */
export const MIGRATIONS: Record<number, (bundle: RawBundle) => RawBundle> = {};

export function migrate(bundle: RawBundle, from: number): RawBundle {
  let current = bundle;
  for (let v = from; v < FORMAT_VERSION; v++) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`no migration from format ${v}`);
    current = step(current);
    current.manifest = { ...current.manifest, formatVersion: v + 1 };
  }
  return current;
}
