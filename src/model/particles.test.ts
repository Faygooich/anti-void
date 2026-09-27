import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { characterAssetIds, createDefaultCharacter } from './character';
import { CUSTOM_PARTICLES, EMOTE_PARTICLES, particleKey, profileParticles } from './particles';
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

describe('particles', () => {
  it('the table matches what the emotes let out', () => {
    const src = emittedBySource();
    const table = Object.fromEntries(Object.entries(EMOTE_PARTICLES).map(([k, v]) => [k, [...v!].sort()]));
    const found = Object.fromEntries(Object.entries(src).map(([k, v]) => [k, [...v].sort()]));
    expect(table).toEqual(found);
  });

  it('temperaments with particles offer their slots, the others none', () => {
    const byId = Object.fromEntries(BUILTIN_PROFILES.map((p) => [p.id, profileParticles(p)]));
    expect(Object.values(byId).some((k) => k.length > 0)).toBe(true);
    expect(byId.calm).toEqual([]);
    expect(byId.diva).toEqual(['♥', '✦']);
    expect(byId.voidSpirit).toEqual(['ring']);
    expect(byId.sleepy).toEqual(['z']);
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
