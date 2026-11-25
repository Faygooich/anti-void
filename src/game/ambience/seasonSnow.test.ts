import { describe, expect, it } from 'vitest';
import { createParticles } from '../../model/ambience';
import { seasonParticles, snowsIn } from './seasonSnow';

describe('seasonParticles', () => {
  it('turns clear air into snow at 60%', () => {
    const p = seasonParticles(createParticles());
    expect(p).toMatchObject({ kind: 'snow', density: 0.6, wind: 0, texture: null });
  });

  it('turns rain into snow, keeps its wind and a thicker density', () => {
    const p = seasonParticles({ ...createParticles(), kind: 'rain', density: 0.9, wind: 0.7, speed: 1.4, texture: 'x.png' });
    expect(p).toMatchObject({ kind: 'snow', density: 0.9, wind: 0.7, speed: 1.4, texture: null });
  });

  it('never thins below 60%', () => {
    expect(seasonParticles({ ...createParticles(), kind: 'ash', density: 0.2 }).density).toBe(0.6);
  });
});

describe('snowsIn', () => {
  it('snows everywhere in the event but the photo room', () => {
    expect(snowsIn('somebody', true)).toBe(true);
    expect(snowsIn('novyy_god_podgotovka', true)).toBe(false);
    expect(snowsIn('@Novyy_God_Podgotovka', true)).toBe(false);
    expect(snowsIn('somebody', false)).toBe(false);
  });
});
