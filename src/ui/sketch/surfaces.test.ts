import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SURFACES } from './surfaceList';

const css = ['../styles.css', '../layout.css', '../drawing/drawing.css', './sketch.css', '../badges/badges.css', '../anim/anim.css'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');

describe('SURFACES', () => {
  it('names only classes that exist in the stylesheets (a renamed class would silently lose its outline)', () => {
    const classes = [...SURFACES.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]!);
    const missing = classes.filter((c) => !new RegExp(`\\.${c}(?![\\w-])`).test(css));
    expect(missing).toEqual([]);
  });

  it('has no class twice', () => {
    const parts = SURFACES.split(',');
    expect(new Set(parts).size).toBe(parts.length);
  });
});
