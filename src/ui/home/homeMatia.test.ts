import { describe, expect, it } from 'vitest';
import { GAME_EMOTES } from '../../game/character/emoteTable';
import { BUILTIN_PROFILES } from '../../model/profiles';
import type { EmoteId } from '../../types/character';
import { HOME_BODIES } from './homeBodyTemper';
import { pairScene } from './homeGuests';
import { idleStage, PokeLadder, POKE_DECAY_S } from './homeLadder';
import { HOME_TEMPERS, homeTemper, type Act } from './homeTemper';

function emotesOf(value: unknown, out: EmoteId[] = []): EmoteId[] {
  if (Array.isArray(value)) for (const v of value) emotesOf(v, out);
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (typeof v === 'string' && ['greet', 'emote', 'then', 'first', 'cover', 'during', 'release', 'snap', 'land', 'placeEmote'].includes(k)) out.push(v as EmoteId);
      else if (k === 'resist' && typeof v === 'string' && v !== 'kick') out.push(v as EmoteId);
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

  it('have a body (stretch, carry, favourite spot) for every temperament, naming real emotes', () => {
    for (const p of BUILTIN_PROFILES) expect(HOME_BODIES[p.id], p.id).toBeDefined();
    for (const [id, row] of Object.entries(HOME_BODIES)) {
      for (const e of emotesOf(row)) expect(GAME_EMOTES[e], `${id}: ${e}`).toBeDefined();
      expect(row.stretch.max, id).toBeGreaterThan(1.5);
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
    l.decay(0.5);
    expect(l.level).toBe(2);
    l.decay(POKE_DECAY_S);
    expect(l.level).toBe(1);
    l.decay(POKE_DECAY_S);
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

describe('scenes of two', () => {
  const t = (id: string) => ({ id, emotes: ['wave', 'hop'] as EmoteId[] });
  it('play a pair in either order', () => {
    expect(pairScene(t('grandpa'), t('fidget'))).toEqual({ host: 'inMyDay', guest: 'forgotWhy' });
    expect(pairScene(t('fidget'), t('grandpa'))).toEqual({ host: 'forgotWhy', guest: 'inMyDay' });
  });
  it('let a leading temperament lead whoever it meets', () => {
    expect(pairScene(t('calm'), t('butler'))).toEqual({ host: 'nod', guest: 'announceGuest' });
  });
  it('mirror two of a kind, and wave otherwise', () => {
    expect(pairScene(t('calm'), t('calm'))).toEqual({ host: 'wave', guest: 'wave' });
    expect(pairScene(t('calm'), t('nervous'))).toEqual({ host: 'wave', guest: 'wave' });
  });
  it('only name emotes that exist', () => {
    const ids = BUILTIN_PROFILES.map((p) => p.id);
    for (const a of ids) for (const b of ids) {
      const s = pairScene(t(a), t(b));
      expect(GAME_EMOTES[s.host], `${a}+${b}`).toBeDefined();
      expect(GAME_EMOTES[s.guest], `${a}+${b}`).toBeDefined();
    }
  });
});
