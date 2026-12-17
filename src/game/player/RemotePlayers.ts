import type * as THREE from 'three';
import { MOVEMENT } from '../../config/player';
import { resolveProfile } from '../../model/profiles';
import { InterpolationBuffer } from '../../network/interpolation';
import type { CharacterData } from '../../types/character';
import type { PlayerInfo, PlayerState } from '../../types/player';
import { SpriteCharacterRenderer } from '../character/SpriteCharacterRenderer';
import { systemReducedMotion } from '../../ui/motion/spring';
import type { TextureCache } from '../rendering/TextureCache';

export interface RemoteAvatar {
  info: PlayerInfo;
  renderer: SpriteCharacterRenderer;
  character: CharacterData;
  buffer: InterpolationBuffer;
  /** Last emote seen in the stream, so each one plays once. */
  lastEmote: string | null;
  lastSolo?: boolean;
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
      renderer.castLampShadow();
      this.scene.add(renderer.root);
      a = { info, renderer, character, buffer: new InterpolationBuffer(), lastEmote: null };
      this.avatars.set(info.id, a);
    } else {
      a.info = info;
      a.character = character;
      a.renderer.setCharacter(character);
    }
    a.renderer.popperNick = info.username || null;
    if (state) a.buffer.push(state, performance.now());
  }

  setCharacter(id: string, character: CharacterData): void {
    const a = this.avatars.get(id);
    if (!a) return;
    a.info = { ...a.info, name: character.name, characterId: character.id };
    // Another Матия put on is drawn in («Перерисовка»); the same one edited just changes.
    const other = character.id !== a.character.id;
    a.character = character;
    if (other) a.renderer.redrawInto(character, { instant: systemReducedMotion() });
    else a.renderer.setCharacter(character);
  }

  setInfo(info: PlayerInfo): void {
    const a = this.avatars.get(info.id);
    if (a) {
      a.info = { ...info };
      a.renderer.popperNick = info.username || null;
    }
  }

  move(id: string, state: PlayerState): void {
    const a = this.avatars.get(id);
    if (!a) return;
    a.buffer.push(state, performance.now());
    // A rule's emote is heard even when it is the one already shown: the loop under it goes.
    const solo = state.solo === true;
    if (state.emote && (state.emote !== a.lastEmote || (solo && !a.lastSolo))) a.renderer.playEmote(state.emote, solo);
    a.lastEmote = state.emote;
    a.lastSolo = solo;
  }

  remove(id: string): void {
    const a = this.avatars.get(id);
    if (!a) return;
    a.renderer.dispose();
    this.avatars.delete(id);
  }

  /** `groundAt` tells what a remote Матия stands on (the same objects are solid for everyone). */
  update(dt: number, cameraYaw: number, groundAt: (x: number, z: number, y: number) => number, cameraPos?: THREE.Vector3): void {
    const now = performance.now();
    for (const a of this.avatars.values()) {
      const s = a.buffer.sample(now);
      const latest = a.buffer.latest;
      if (!s || !latest) {
        a.renderer.root.visible = false;
        continue;
      }
      a.renderer.root.visible = true;
      a.renderer.setSize(latest.scale ?? 1);
      // Its key held over there: the emote goes again as soon as this copy of it ends.
      if (latest.rep && latest.emote && latest.emote === a.lastEmote && a.renderer.emote === null) a.renderer.playEmote(latest.emote);
      // Also for someone found busy on arrival: their state came with the room.
      a.renderer.setActivity(latest.activity ?? null);
      const ground = Math.min(s.y, groundAt(s.x, s.z, s.y));
      a.renderer.root.position.set(s.x, ground, s.z);
      const profile = resolveProfile(a.renderer.data);
      a.renderer.update(dt, {
        speed: Math.hypot(s.vx, s.vz),
        walkSpeed: MOVEMENT.walkSpeed * profile.walkSpeed,
        motion: latest.motion,
        grounded: latest.motion !== 'jump',
        facing: latest.facing,
        cameraYaw,
        cameraPos,
        lift: s.y - ground,
        // Sat by a rule (over its object, or up on a seat): the hips rest on the seat, as on her own screen.
        ...(latest.emote === 'sitDown' && (latest.over || s.y - ground > 0.01) ? { seat: Math.max(0, s.y - ground) } : {}),
      });
    }
  }

  dispose(): void {
    for (const id of [...this.avatars.keys()]) this.remove(id);
  }
}
