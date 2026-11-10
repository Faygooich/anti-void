import { describe, expect, it } from 'vitest';
import { ambienceSchema } from '../model/schemas';
import { createAmbience, isDefaultAmbience } from '../model/ambience';
import { graphicsPref, roomShadeBan, setGraphicsPref, setRoomShadeBan } from './graphics';

describe('a room forbids corner and crack shading', () => {
  it('turns the effect off whatever the player chose, and gives it back after', () => {
    setGraphicsPref('corners', true);
    setGraphicsPref('ssao', true);
    setRoomShadeBan({ corners: true, ssao: false });
    expect(graphicsPref('corners')).toBe(false);
    expect(graphicsPref('ssao')).toBe(true);
    setRoomShadeBan(undefined);
    expect(roomShadeBan.get()).toEqual({ corners: false, ssao: false });
    expect(graphicsPref('corners')).toBe(true);
  });

  it('keeps old rooms as they were and the ban through the schema', () => {
    expect(isDefaultAmbience(createAmbience())).toBe(true);
    const old = ambienceSchema.parse({});
    expect(old.shadeBan).toBeUndefined();
    const banned = ambienceSchema.parse({ shadeBan: { corners: true, ssao: true } });
    expect(banned.shadeBan).toEqual({ corners: true, ssao: true });
  });
});
