import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { characterAssetIds, createDefaultCharacter } from './character';
import { ACTIVITY_PARTICLES, CUSTOM_PARTICLES, EMOTE_PARTICLES, particleKey, profileParticles } from './particles';
import { BUILTIN_PROFILES } from './profiles';
import { characterSchema } from './schemas';

/** Which swappable particles each code emote really lets out, read from its source. */
function emittedBySource(): Record<string, string[]> {
  const src = readFileSync(new URL('../game/character/emotes.ts', import.meta.url), 'utf8');
  const out: Record<string, string[]> = {};
  let emote = '';
  for (const line of src.split('\n')) {
    const head = /^ {2}([a-zA-Z0-9_]+): \{/.exec(line);
    if (head) emote = head[1]!;
    for (const m of line.matchAll(/e\.fx\(\{ kind: 'glyph', text: '([^']+)' \}\)|e\.fx\(\{ kind: 'ring' \}\)/g)) {
      const key = m[1] ?? 'ring';
      if (!(CUSTOM_PARTICLES as readonly string[]).includes(key)) continue;
      const list = (out[emote] ??= []);
      if (!list.includes(key)) list.push(key);
    }
  }
  return out;
}

/** Which swappable particles each temperament's activity loops let out (`dots(` is the typing "…"). */
function activityEmittedBySource(): Record<string, string[]> {
  const dir = new URL('../game/character/activity/', import.meta.url);
  const out: Record<string, string[]> = {};
  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts') || ['kit.ts', 'index.ts', 'types.ts'].includes(file)) continue;
    const src = readFileSync(new URL(file, dir), 'utf8');
    const keys = new Set<string>();
    for (const m of src.matchAll(/e\.fx\(\{ kind: 'glyph', text: '([^']+)' \}\)|e\.fx\(\{ kind: 'ring' \}\)|\bdots\(/g)) {
      const key = m[0].startsWith('dots') ? '…' : (m[1] ?? 'ring');
      if ((CUSTOM_PARTICLES as readonly string[]).includes(key)) keys.add(key);
    }
    out[file.replace(/\.ts$/, '')] = [...keys].sort();
  }
  return out;
}

describe('particles', () => {
  it('the table matches what the emotes let out', () => {
    const src = emittedBySource();
    const table = Object.fromEntries(Object.entries(EMOTE_PARTICLES).map(([k, v]) => [k, [...v!].sort()]));
    const found = Object.fromEntries(Object.entries(src).map(([k, v]) => [k, [...v].sort()]));
    expect(table).toEqual(found);
  });

  it('the activity table matches what the activity loops let out', () => {
    const table = Object.fromEntries(Object.entries(ACTIVITY_PARTICLES).map(([k, v]) => [k, [...v].sort()]));
    expect(table).toEqual(activityEmittedBySource());
  });

  it('temperaments with particles offer their slots; typing lets out "…" for everyone', () => {
    const byId = Object.fromEntries(BUILTIN_PROFILES.map((p) => [p.id, profileParticles(p)]));
    for (const keys of Object.values(byId)) expect(keys).toContain('…');
    expect(byId.calm).toEqual(['…']);
    expect(byId.diva).toEqual(expect.arrayContaining(['♥', '✦']));
    expect(byId.voidSpirit).toEqual(expect.arrayContaining(['ring']));
    expect(byId.sleepy).toEqual(expect.arrayContaining(['z']));
  });

  it('knows its events', () => {
    expect(particleKey({ kind: 'ring' })).toBe('ring');
    expect(particleKey({ kind: 'glyph', text: '♥' })).toBe('♥');
    expect(particleKey({ kind: 'glyph', text: '7' })).toBeNull();
  });

  it('own pictures survive the schema and travel with the character', () => {
    const id = 'a'.repeat(64);
    const c = { ...createDefaultCharacter('Тест'), particles: { '♥': id } };
    const parsed = characterSchema.parse(c);
    expect(parsed.particles).toEqual({ '♥': id });
    expect(characterAssetIds(parsed)).toContain(id);
    expect(() => characterSchema.parse({ ...c, particles: { '7': id } })).toThrow();
  });
});
