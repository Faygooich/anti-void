import { describe, expect, it } from 'vitest';
import { createWallObject } from '../../model/subspace';
import { applyPlacement } from './ObjectTabs';

describe('applyPlacement', () => {
  const poster = createWallObject('p', 'north', 0, 1);
  it('a poster dragged to the floor stays a poster lying there', () => {
    expect(applyPlacement(poster, { kind: 'floor', x: 1, z: 2 }).kind).toBe('wall');
  });
  it('the type switch turns a poster into a standing object', () => {
    const o = applyPlacement(poster, { kind: 'floor', x: 1, z: 2 }, true);
    expect(o.kind).toBe('spatial');
    expect(o.id).toBe(poster.id);
  });
});
