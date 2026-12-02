import { describe, expect, it } from 'vitest';
import { needsPlayer } from './engine';
import type { InteractionRule } from '../types/interaction';

const rule = (extra: Partial<InteractionRule>): InteractionRule => ({ id: 'r', enabled: true, trigger: { type: 'every', seconds: 5 }, conditions: [], actions: [], cooldown: 0, ...extra });

describe('a timer rule about a player runs for each player inside', () => {
  it('a rule about the room alone does not need a player', () => {
    expect(needsPlayer(rule({ actions: [{ type: 'setVar', scope: 'subspace', name: 'n', op: 'add', value: 1 }] }))).toBe(false);
  });

  it('a player variable, a step for the one who set it off, or a condition on a player does', () => {
    expect(needsPlayer(rule({ actions: [{ type: 'setVar', scope: 'player', name: 'n', op: 'add', value: 1 }] }))).toBe(true);
    expect(needsPlayer(rule({ actions: [{ type: 'askPlayer', text: '?', scope: 'player', name: 'a', signal: '' }] }))).toBe(true);
    expect(needsPlayer(rule({ actions: [{ type: 'startDialogue', dialogue: 'dl_x' }] }))).toBe(true);
    expect(needsPlayer(rule({ conditions: [{ type: 'variable', scope: 'player', name: 'n', op: 'gte', value: 1 }] }))).toBe(true);
    expect(needsPlayer(rule({ conditions: [{ type: 'distance', op: 'lt', value: 2 }] }))).toBe(true);
    expect(needsPlayer(rule({ actions: [{ type: 'showText', text: 'Привет, {player.name}' }] as InteractionRule['actions'] }))).toBe(true);
  });
});
