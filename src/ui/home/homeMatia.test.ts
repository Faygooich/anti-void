import { describe, expect, it } from 'vitest';
import { GAME_EMOTES } from '../../game/character/emoteTable';
import { BUILTIN_PROFILES } from '../../model/profiles';
import type { EmoteId } from '../../types/character';
import { idleStage, PokeLadder, POKE_DECAY_S } from './homeLadder';
import { HOME_TEMPERS, homeTemper, type Act } from './homeTemper';

function emotesOf(value: unknown, out: EmoteId[] = []): EmoteId[] {
  if (Array.isArray(value)) for (const v of value) emotesOf(v, out);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && ['greet', 'emote', 'then', 'first', 'cover'].includes(k)) out.push(v as EmoteId);
      else if (k === 'emotes') out.push(...((v as Act['emotes']) ?? []));
      else emotesOf(v, out);
    }
  }
  return out;
}

describe('home temperaments', () => {
  it('cover every built-in temperament', () => {
    for (const p of BUILTIN_PROFILES) expect(HOME_TEMPERS[p.id], p.id).toBeDefined();
  });

  it('only name emotes that exist', () => {
    for (const [id, row] of Object.entries(HOME_TEMPERS)) {
      for (const e of emotesOf(row)) expect(GAME_EMOTES[e], `${id}: ${e}`).toBeDefined();
    }
  });

  it('give a home-made temperament its own emotes', () => {
    const row = homeTemper('my-own', ['hop', 'spin', 'nod', 'shrug']);
    expect(row.greet).toBe('hop');
    expect(row.touch.finale.emotes).toEqual(['shrug']);
  });
});

describe('idle ladder', () => {
  it('steps from awake to gone, stretched by the tempo', () => {
    expect(idleStage(10, 1)).toBe('awake');
    expect(idleStage(20, 1)).toBe('bored');
    expect(idleStage(40, 1)).toBe('impatient');
    expect(idleStage(70, 1)).toBe('asleep');
    expect(idleStage(200, 1)).toBe('gone');
    // The sleepyhead is asleep by 30 s, the slow one still merely bored at 40.
    expect(idleStage(30, 0.5)).toBe('asleep');
    expect(idleStage(40, 2)).toBe('bored');
  });
});

describe('poke ladder', () => {
  it('counts pokes in a row and forgets them slowly', () => {
    const l = new PokeLadder();
    expect(l.poke(0)).toBe(1);
    expect(l.poke(0.3)).toBe(2);
    l.decay(POKE_DECAY_S * 1.5);
    expect(l.level).toBe(0);
    expect(l.poke(5)).toBe(1);
  });

  it('hears a rhythm and when it breaks', () => {
    const l = new PokeLadder();
    const beats = [0, 0.5, 1, 1.5];
    const heard = beats.map((t) => (l.poke(t), l.rhythm()));
    expect(heard).toEqual([null, null, null, 'started']);
    l.poke(1.6);
    expect(l.rhythm()).toBe('broken');
  });
});
