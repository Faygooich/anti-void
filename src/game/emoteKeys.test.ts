import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { slotEmote } from '../app/earnedEmotes';
import { createDefaultCharacter } from '../model/character';
import { resolveProfile } from '../model/profiles';
import { animationProfileSchema } from '../model/schemas';
import { decodeMove, encodeMove } from '../network/moveCodec';
import type { EmoteId } from '../types/character';
import type { PlayerState } from '../types/player';
import { CharacterAnimator } from './character/CharacterAnimator';
import { DEFAULT_BINDS, EMOTE_KEYS, KEY_ACTIONS } from './input/keybinds';
import { RemotePlayers } from './player/RemotePlayers';
import type { TextureCache } from './rendering/TextureCache';

/*
 * The characters update, step 3: a character's emotes on keys 1..0 (key 5 with no fifth plays the
 * one the player earned), an emote played again while its key is held - for the others too - and
 * a home-made character's own tempo for each emote.
 */

describe('keys 1..0', () => {
  it('are ten keys of their own, digits and the numpad, taken by nothing else', () => {
    expect(EMOTE_KEYS.map((a) => DEFAULT_BINDS[a][0])).toEqual(['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0']);
    const codes = KEY_ACTIONS.flatMap((a) => DEFAULT_BINDS[a]).filter((c) => c !== null);
    expect(new Set(codes).size).toBe(codes.length);
  });

  const four: EmoteId[] = ['wave', 'hop', 'nod', 'shiver'];
  it('play the emotes in order; key 5 with no fifth plays the one earned last, none earned nothing', () => {
    expect([0, 1, 2, 3].map((i) => slotEmote(four, i, []))).toEqual(four);
    expect(slotEmote(four, 4, [])).toBeNull();
    expect(slotEmote(four, 4, ['popper'])).toBe('popper');
    expect(slotEmote(four, 5, ['popper'])).toBeNull();
  });

  it("a character's own fifth emote takes key 5; the earned one then plays only from where it is in the list", () => {
    const ten: EmoteId[] = [...four, 'wiggle', 'stretch', 'shrug', 'spin', 'wave', 'popper'];
    expect(slotEmote(ten, 4, ['popper'])).toBe('wiggle');
    expect(slotEmote(ten, 9, ['popper'])).toBe('popper');
    // Not earned: the key does nothing (and the room would drop it anyway).
    expect(slotEmote(ten, 9, [])).toBeNull();
  });
});

describe('a held emote key, for the others', () => {
  const still: PlayerState = { position: { x: 1, y: 0, z: 2 }, velocity: { x: 0, y: 0, z: 0 }, facing: 1, motion: 'idle', emote: 'wave' };

  it('travels with the move, and only with an emote', () => {
    expect(decodeMove(encodeMove({ ...still, rep: true }))?.s.rep).toBe(true);
    expect(decodeMove(encodeMove(still))?.s.rep).toBeUndefined();
    expect(decodeMove(encodeMove({ ...still, emote: null, rep: true }))?.s.rep).toBeUndefined();
  });

  it("makes their copy play it again each time it ends; let go, it ends and stays ended", () => {
    const textures = {
      shadowTexture: () => new THREE.Texture(),
      acquire: () => ({ texture: new THREE.Texture(), anim: null, onChange: () => () => {}, release: () => {} }),
    } as unknown as TextureCache;
    const remote = new RemotePlayers(new THREE.Group(), textures);
    const info = { id: 'u_b', name: 'b', username: 'b', characterId: 'c' } as never;
    remote.upsert(info, createDefaultCharacter('b'), null);
    const a = remote.avatars.get('u_b')!;
    (a.renderer as unknown as { fx: { spawn(): void } }).fx.spawn = () => {};
    const run = (seconds: number) => {
      let played = 0;
      let was = a.renderer.emote;
      for (let t = 0; t < seconds; t += 1 / 60) {
        remote.update(1 / 60, 0, () => 0);
        const now = a.renderer.emote;
        if (now === 'wave' && was === null) played++;
        was = now;
      }
      return played;
    };
    remote.move('u_b', { ...still, rep: true });
    // Played once on hearing it, then again after each end for as long as the key is held.
    expect(run(8)).toBeGreaterThanOrEqual(2);
    remote.move('u_b', { ...still, emote: null });
    run(4);
    expect(a.renderer.emote).toBeNull();
    expect(run(4)).toBe(0);
  });
});

describe("a character's tempo for an emote", () => {
  it('is 0.5..2 per emote, of known emotes only', () => {
    const base = resolveProfile(createDefaultCharacter('t'));
    expect(animationProfileSchema.safeParse({ ...base, emoteSpeed: { wave: 2, nod: 0.5 } }).success).toBe(true);
    expect(animationProfileSchema.safeParse({ ...base, emoteSpeed: { wave: 3 } }).success).toBe(false);
    expect(animationProfileSchema.safeParse({ ...base, emoteSpeed: { nope: 1 } }).success).toBe(false);
  });

  it('plays the emote that much faster or slower', () => {
    const base = resolveProfile(createDefaultCharacter('t'));
    const lasts = (speed?: number) => {
      const anim = new CharacterAnimator({ ...base, ...(speed ? { emoteSpeed: { wave: speed } } : {}) });
      anim.playEmote('wave');
      let t = 0;
      while (anim.currentEmote === 'wave' && t < 20) {
        anim.step(1 / 60, { speed: 0, walkSpeed: 1, motion: 'idle', grounded: true, facing: 1 });
        t += 1 / 60;
      }
      return t;
    };
    const plain = lasts();
    expect(lasts(2)).toBeCloseTo(plain / 2, 1);
    expect(lasts(0.5)).toBeCloseTo(plain * 2, 0);
  });
});
