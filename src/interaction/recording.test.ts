import { describe, expect, it } from 'vitest';
import { createAmbience } from '../model/ambience';
import { createSpatialObject, createWallObject } from '../model/subspace';
import type { SubspaceObject } from '../types/subspace';
import { recordedSteps, RECORDED_GLIDE } from './recording';

const spatial = (id: string, extra: Partial<SubspaceObject> = {}) => Object.assign(createSpatialObject(id, 0, 0), { id, ...extra }) as SubspaceObject;

describe('recordedSteps', () => {
  it('turns what the owner did to objects into steps, with "Кому" for the others', () => {
    const door = spatial('door');
    const lamp = spatial('lamp');
    const after = [
      { ...door, position: { x: 1.234, y: 0, z: 0 }, rotation: 90 },
      { ...lamp, visible: false },
    ] as SubspaceObject[];
    const amb = createAmbience();
    expect(recordedSteps('door', [door, lamp], after, amb, amb)).toEqual([
      { type: 'moveObject', relative: false, x: 1.23, y: 0, z: 0, seconds: RECORDED_GLIDE, ease: 'smooth' },
      { type: 'turnObject', relative: false, degrees: 90, seconds: RECORDED_GLIDE, ease: 'smooth' },
      { type: 'setVisibility', mode: 'off', target: { kind: 'object', id: 'lamp' } },
    ]);
  });

  it('a poster moves along its wall; a deleted object is hidden; untouched ones give nothing', () => {
    const poster = Object.assign(createWallObject('p', 'north', 0, 1), { id: 'poster' });
    const gone = spatial('gone');
    const still = spatial('still');
    const steps = recordedSteps('x', [poster, gone, still], [{ ...poster, local: { x: 2, y: 1 } }, still], createAmbience(), createAmbience());
    expect(steps).toEqual([
      { type: 'moveObject', relative: false, x: 2, y: 1, z: 0, seconds: RECORDED_GLIDE, ease: 'smooth', target: { kind: 'object', id: 'poster' } },
      { type: 'setVisibility', mode: 'off', target: { kind: 'object', id: 'gone' } },
    ]);
  });

  it('the room going dark becomes a light step', () => {
    const before = createAmbience();
    const after = { ...before, light: { ...before.light, brightness: 0.2, tint: '#334477' } };
    expect(recordedSteps('x', [], [], before, after)).toEqual([{ type: 'setLight', brightness: 0.2, tint: '#334477', vignette: before.light.vignette, fade: 1, audience: 'all' }]);
  });
});
