import type { AmbienceFog, AmbienceLight, AmbienceParticles, ObjectGlow, RoomAmbience } from '../types/subspace';

export function createFog(): AmbienceFog {
  return { mode: 'off', color: null, near: 4, density: 0.4 };
}

export function createLight(): AmbienceLight {
  return { brightness: 1, tint: '#ffffff', vignette: 0, sky: true };
}

export function createParticles(): AmbienceParticles {
  return { kind: 'none', density: 0.5, color: null, speed: 1, wind: 0, texture: null, size: 1 };
}

/** The room as it always was: no fog, full light, clear air. */
export function createAmbience(): RoomAmbience {
  return { fog: createFog(), light: createLight(), particles: createParticles() };
}

export function createGlow(): ObjectGlow {
  return { on: true, color: '#ffd9a0', radius: 4, intensity: 1, flicker: 'none', unlit: true, halo: true };
}

export function isDefaultAmbience(a: RoomAmbience): boolean {
  return JSON.stringify(a) === JSON.stringify(createAmbience());
}

/** Pictures the ambience needs (a particle texture). */
export function ambienceAssetIds(a: RoomAmbience): string[] {
  return a.particles.texture ? [a.particles.texture] : [];
}
