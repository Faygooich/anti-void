import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { SpriteCharacterRenderer } from '../../../src/game/character/SpriteCharacterRenderer';
import type { TextureCache } from '../../../src/game/rendering/TextureCache';
import { createDefaultCharacter } from '../../../src/model/character';
import type { EmoteId } from '../../../src/types/character';
import * as engine from './engine';
import { buildFigure, figureKit } from './figure';
import type { Engine } from './types';

/*
 * The lab draws the Матия with its own 2D copy of SpriteCharacterRenderer's transform chain. This
 * keeps the copy honest: whatever the pose, the hands, feet, neck and hips land where the real
 * renderer puts them. (The head top is poseKit's, half a head above its centre; the renderer's
 * handles() puts the studio's handle a little higher, so it isn't compared.)
 */

const E = { ...engine, script: null } as Engine;

const fakeTextures = {
  shadowTexture: () => new THREE.Texture(),
  acquire: () => ({ texture: new THREE.Texture(), anim: null, onChange: () => () => {}, release: () => {} }),
} as unknown as TextureCache;

function check(profileId: string, emote: EmoteId | null, opts: { facing?: 1 | -1; artLeft?: boolean; seconds?: number; height?: number; hat?: boolean } = {}) {
  const c = createDefaultCharacter('t');
  c.profileId = profileId;
  if (opts.hat) c.parts.hat.enabled = true;
  if (opts.artLeft) c.artFacing = 'left';
  if (opts.height) c.proportions.height = opts.height;
  const r = new SpriteCharacterRenderer(fakeTextures, c);
  // Effects draw on a canvas, which Node has not got; they are not part of the figure anyway.
  (r as unknown as { fx: { spawn(): void } }).fx.spawn = () => {};
  const kit = figureKit(E, c);
  if (emote) r.playEmote(emote);
  const facing = opts.facing ?? 1;
  // The renderer's facing spring starts at +1: let it settle before comparing a turned figure.
  const settle = facing === 1 && !opts.artLeft ? 0 : 3;
  let worst = 0;
  const dt = 1 / 60;
  const frames = Math.round((opts.seconds ?? 2) / dt);
  for (let i = 0; i < settle / dt + frames; i++) {
    r.update(dt, { speed: 0, walkSpeed: 3.2, motion: 'walk', grounded: true, facing, cameraYaw: 0, lift: 0 });
    if (i < settle / dt || i % 7) continue;
    const fig = buildFigure(kit, { pose: r.pose!, facing: facing * (c.artFacing === 'left' ? -1 : 1), lift: 0 });
    const h = r.handles();
    const pairs = [
      [fig.tips.handL, h.handL],
      [fig.tips.handR, h.handR],
      [fig.tips.footL, h.footL],
      [fig.tips.footR, h.footR],
      [fig.tips.neck, h.neck],
      [fig.tips.hips, h.hips],
    ] as const;
    for (const [a, b] of pairs) worst = Math.max(worst, Math.hypot(a.x - b.x, a.y - b.y));
    if (opts.hat) {
      // The middle of the headwear image (its mesh is anchored at the pivot, scaled to its size).
      const hat = kit.layout.parts.hat;
      const mesh = (r as unknown as { nodes: Record<string, { mesh: THREE.Mesh }> }).nodes.hat!.mesh;
      const w = mesh.localToWorld(new THREE.Vector3(0.5 - hat.anchor.x, 0.5 - hat.anchor.y, 0));
      worst = Math.max(worst, Math.hypot(fig.tips.hat.x - w.x, fig.tips.hat.y - w.y));
    }
  }
  return worst;
}

describe('anim-lab figure matches SpriteCharacterRenderer', () => {
  it('standing and breathing', () => expect(check('calm', null)).toBeLessThan(1e-4));
  it('a wave (arm arcs, layers)', () => expect(check('calm', 'wave')).toBeLessThan(1e-4));
  it('fainting (the whole figure tilts around a pivot)', () => expect(check('tragic', 'faint', { seconds: 3.5 })).toBeLessThan(1e-4));
  it('stairs down (sinking below the floor)', () => expect(check('mime', 'stairsDown', { seconds: 3 })).toBeLessThan(1e-4));
  it('the lotus (leg images turned end for end, hips shifted)', () => expect(check('voidSpirit', null, { seconds: 4 })).toBeLessThan(1e-4));
  it('headwear, the whole figure shrinking and the cap left hanging (poof)', () => expect(check('cereteel', 'poof', { seconds: 2.4, hat: true })).toBeLessThan(1e-4));
  it('headwear in the wind (hat channels, behind the head)', () => expect(check('cereteel', 'crown', { seconds: 3, hat: true, height: 0.8 })).toBeLessThan(1e-4));
  it('a spin (facing scale)', () => expect(check('energetic', 'spin')).toBeLessThan(1e-4));
  it('mirrored: walking left, art drawn looking left, a small Матия', () => {
    expect(check('butler', 'dustSpeck', { facing: -1, artLeft: true, height: 0.7 })).toBeLessThan(1e-4);
  });
});
