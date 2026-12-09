import { describe, expect, it } from 'vitest';
import { ambienceSchema } from './schemas';
import { createAmbience } from './ambience';
import { ROOM_CAMERA_MODES } from '../types/subspace';
import { resolveRoomCamera } from './roomCamera';

describe('room camera («Атмосфера → Камера»)', () => {
  it('older rooms have no camera: the game keeps its own', () => {
    expect(ambienceSchema.parse({}).camera).toBeUndefined();
    expect(ambienceSchema.parse(createAmbience()).camera).toBeUndefined();
  });

  it('keeps a chosen mode', () => {
    for (const mode of ROOM_CAMERA_MODES) {
      expect(ambienceSchema.parse({ camera: { mode } }).camera).toEqual({ mode });
    }
  });

  it('refuses a mode it does not know', () => {
    expect(ambienceSchema.safeParse({ camera: { mode: 'drone' } }).success).toBe(false);
  });

  it('«от первого лица» always puts players in the eyes, whatever the toggle says', () => {
    expect(ROOM_CAMERA_MODES).toContain('first');
    expect(resolveRoomCamera({ mode: 'first', firstPerson: false }).firstPerson).toBe(true);
    expect(resolveRoomCamera({ mode: 'normal', firstPerson: false }).firstPerson).toBe(false);
  });
});
