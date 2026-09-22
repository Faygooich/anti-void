import type * as THREE from 'three';
import { MOVEMENT } from '../../config/player';
import { resolveProfile } from '../../model/profiles';
import { InterpolationBuffer } from '../../network/interpolation';
import type { CharacterData } from '../../types/character';
import type { PlayerInfo, PlayerState } from '../../types/player';
import { SpriteCharacterRenderer } from '../character/SpriteCharacterRenderer';
import type { TextureCache } from '../rendering/TextureCache';

export interface RemoteAvatar {
  info: PlayerInfo;
  renderer: SpriteCharacterRenderer;
  buffer: InterpolationBuffer;
  /** Last emote seen in the stream, so each one plays once. */
  lastEmote: string | null;
}

/** Other people's Матии: interpolated positions, same renderer as the local one. */
export class RemotePlayers {
  readonly avatars = new Map<string, RemoteAvatar>();

  constructor(
    private readonly scene: THREE.Object3D,
    private readonly textures: TextureCache,
  ) {}

  upsert(info: PlayerInfo, character: CharacterData, state: PlayerState | null): void {
    let a = this.avatars.get(info.id);
    if (!a) {
      const renderer = new SpriteCharacterRenderer(this.textures, character);
      this.scene.add(renderer.root);
      a = { info, renderer, buffer: new InterpolationBuffer(), lastEmote: null };
      this.avatars.set(info.id, a);
    } else {
      a.info = info;
      a.renderer.setCharacter(character);
    }
    if (state) a.buffer.push(state, performance.now());
  }

  setCharacter(id: string, character: CharacterData): void {
    const a = this.avatars.get(id);
    if (!a) return;
    a.info = { ...a.info, name: character.name, characterId: character.id };
    a.renderer.setCharacter(character);
  }

  move(id: string, state: PlayerState): void {
    const a = this.avatars.get(id);
    if (!a) return;
    a.buffer.push(state, performance.now());
    if (state.emote && state.emote !== a.lastEmote) a.renderer.playEmote(state.emote);
    a.lastEmote = state.emote;
  }

  remove(id: string): void {
    const a = this.avatars.get(id);
    if (!a) return;
    a.renderer.dispose();
    this.avatars.delete(id);
  }

  update(dt: number, cameraYaw: number): void {
    const now = performance.now();
    for (const a of this.avatars.values()) {
      const s = a.buffer.sample(now);
      const latest = a.buffer.latest;
      if (!s || !latest) {
        a.renderer.root.visible = false;
        continue;
      }
      a.renderer.root.visible = true;
      a.renderer.root.position.set(s.x, 0, s.z);
      const profile = resolveProfile(a.renderer.data);
      a.renderer.update(dt, {
        speed: Math.hypot(s.vx, s.vz),
        walkSpeed: MOVEMENT.walkSpeed * profile.walkSpeed,
        motion: latest.motion,
        grounded: s.y <= 0.001,
        facing: latest.facing,
        cameraYaw,
        lift: s.y,
      });
    }
  }

  dispose(): void {
    for (const id of [...this.avatars.keys()]) this.remove(id);
  }
}
