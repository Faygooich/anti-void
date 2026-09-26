import { beforeEach, describe, expect, it } from 'vitest';
import { actionOf, bindsAreDefault, DEFAULT_BINDS, keybinds, keyLabel, resetKeyBinds, setKeyBind, walkLabel } from './keybinds';

describe('key binds', () => {
  beforeEach(() => resetKeyBinds());

  it('starts with the defaults', () => {
    expect(keybinds.get()).toEqual(DEFAULT_BINDS);
    expect(actionOf('Space')).toBe('jump');
    expect(actionOf('Numpad3')).toBe('emote3');
  });

  it('moves a key from the action that had it, and says which one', () => {
    expect(setKeyBind('jump', 1, 'KeyE')).toBe('interact');
    expect(keybinds.get().jump).toEqual(['Space', 'KeyE']);
    expect(keybinds.get().interact).toEqual([null, 'Enter']);
    expect(actionOf('KeyE')).toBe('jump');
    expect(bindsAreDefault(keybinds.get())).toBe(false);
  });

  it('swaps within one action without reporting a theft', () => {
    expect(setKeyBind('up', 1, 'KeyW')).toBeNull();
    expect(keybinds.get().up).toEqual([null, 'KeyW']);
  });

  it('clears a slot and restores everything', () => {
    setKeyBind('hideUi', 0, null);
    expect(keybinds.get().hideUi).toEqual([null, null]);
    resetKeyBinds();
    expect(bindsAreDefault(keybinds.get())).toBe(true);
  });

  it('writes keys for people', () => {
    expect(keyLabel('KeyQ', 'ru')).toBe('Q');
    expect(keyLabel('Space', 'ru')).toBe('Пробел');
    expect(keyLabel('Numpad4', 'en')).toBe('Num 4');
    expect(walkLabel('en')).toBe('WASD');
    setKeyBind('up', 0, 'ArrowUp');
    expect(walkLabel('en')).toBe('↑ A S D');
  });
});
