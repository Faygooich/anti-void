import * as THREE from 'three';
import type { CharacterData, EmoteId } from '../../../src/types/character';
import type { ActorSpec, Cam, Scene } from './film';
import type { Actor, RoomScene } from './scene';

/** The 3D side of the scene library: how a scene of the film becomes frames of the renderer. */

export const ease = {
  linear: (t: number) => t,
  inOut: (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  out: (t: number) => 1 - (1 - t) ** 3,
  in: (t: number) => t * t * t,
  settle: (t: number) => 1 - (1 - t) ** 4,
};

const vec = (p: readonly [number, number, number]) => new THREE.Vector3(p[0], p[1], p[2]);

/** A smooth camera path: positions and targets on Catmull-Rom curves, progress through an easing. */
export class CamPath {
  private readonly pos: THREE.CatmullRomCurve3;
  private readonly look: THREE.CatmullRomCurve3;
  private readonly fov: readonly [number, number];
  private readonly curve: (t: number) => number;
  constructor(cam: Cam) {
    const pos = cam.pos.map(vec);
    const look = cam.look.map(vec);
    this.pos = new THREE.CatmullRomCurve3(pos.length > 1 ? pos : [pos[0]!, pos[0]!.clone()], false, 'centripetal');
    this.look = new THREE.CatmullRomCurve3(look.length > 1 ? look : [look[0]!, look[0]!.clone()], false, 'centripetal');
    this.fov = cam.fov ?? [44, 44];
    this.curve = ease[cam.ease ?? 'inOut'];
  }
  at(t: number): { pos: THREE.Vector3; look: THREE.Vector3; fov: number } {
    const k = this.curve(Math.min(1, Math.max(0, t)));
    return { pos: this.pos.getPoint(k), look: this.look.getPoint(k), fov: THREE.MathUtils.lerp(this.fov[0], this.fov[1], k) };
  }
}

/** What main.ts renders: a room (or 'stage', plain paper), a camera move, Матии and what they do. */
export interface Shot {
  room: string;
  duration: number;
  cam: CamPath;
  warmup: number;
  setup(scene: RoomScene): Promise<void>;
  update(scene: RoomScene, t: number): void;
  emotes: [number, number, EmoteId][];
}

/** Paper scenes are framed so the Матия stands in the middle of the template's card (150, 520, 780×1060). */
export const STAGE_CAMS = {
  assemble: { pos: [[0, 1.26, 10.4], [0, 1.26, 9.6]], look: [[0, 1.24, 0], [0, 1.24, 0]], fov: [26, 26], ease: 'out' } as Cam,
  temper: { pos: [[2.86, 1.3, 9.23], [4.06, 1.26, 8.83]], look: [[0.1, 1.24, -0.025], [0.1, 1.24, -0.025]], fov: [26, 26], ease: 'linear' } as Cam,
  /** Six in a row (film.ts row()): the group in the lower middle, room for the name above and the address below. */
  group: { pos: [[-0.2, 1.6, 10.6], [-0.2, 1.55, 9.8]], look: [[-0.2, 2.0, 0], [-0.2, 2.0, 0]], fov: [50, 50], ease: 'out' } as Cam,
};

/** Parts in the order they are drawn in, a group per beat; groups a Матия lacks are skipped. */
const ASSEMBLY: readonly (readonly string[])[] = [['leftLeg', 'rightLeg'], ['torso'], ['leftArm', 'rightArm'], ['head'], ['hat', 'tail']];

export function assemblyGroups(c: CharacterData): string[][] {
  return ASSEMBLY.map((g) => g.filter((id) => (c.parts as Record<string, { enabled: boolean; sprite: { assetId: string | null }; mirrorOf?: string | null }>)[id]?.enabled && (c.parts[id as keyof typeof c.parts].sprite.assetId || c.parts[id as keyof typeof c.parts].mirrorOf))).filter((g) => g.length > 0);
}

async function character(scene: RoomScene, player: string): Promise<CharacterData> {
  if (player === 'room') {
    if (!scene.character) throw new Error('the room file has no Матия of its own');
    return scene.character;
  }
  return scene.matia(player);
}

async function addActors(scene: RoomScene, actors: readonly ActorSpec[] = []): Promise<void> {
  for (const a of actors) {
    const actor = scene.addActor(await character(scene, a.player), a.at[0], a.at[1]);
    if (a.activity) actor.renderer.setActivity(a.activity);
  }
}

/** Walks and treadmills of the actors at t (seconds of the film). */
function moveActors(scene: RoomScene, actors: readonly ActorSpec[] = [], t: number): void {
  actors.forEach((spec, i) => {
    const a: Actor | undefined = scene.actors[i];
    if (!a) return;
    if (spec.treadmill) {
      a.motion = 'walk';
      a.speed = 1.3;
      return;
    }
    const w = spec.walk;
    if (!w) return;
    const k = Math.min(1, Math.max(0, (t - w.from) / (w.until - w.from)));
    const moving = k > 0 && k < 1;
    a.x = THREE.MathUtils.lerp(spec.at[0], w.to[0], k);
    a.z = THREE.MathUtils.lerp(spec.at[1], w.to[1], k);
    a.speed = moving ? Math.hypot(w.to[0] - spec.at[0], w.to[1] - spec.at[1]) / (w.until - w.from) : 0;
    a.motion = moving ? (w.run ? 'run' : 'walk') : 'idle';
  });
}

export function shotOf(s: Scene): Shot | null {
  const duration = s.to - s.from;
  const local = (cues: readonly (readonly [number, number, EmoteId])[] = []) => cues.map(([t, who, id]) => [t - s.from, who, id] as [number, number, EmoteId]);
  switch (s.kind) {
    case 'assemble': {
      let groups: string[][] = [];
      return {
        room: 'stage',
        duration,
        cam: new CamPath(s.cam ?? STAGE_CAMS.assemble),
        warmup: 0.5,
        async setup(scene) {
          const c = await character(scene, s.player);
          groups = assemblyGroups(c);
          scene.addActor(c, 0, 0);
        },
        update(scene, t) {
          const a = scene.actors[0]!;
          const shown = groups.filter((_, i) => t + s.from >= (s.parts[i] ?? Infinity)).flat();
          const key = shown.join();
          if (a.renderer.root.userData.parts === key) return;
          a.renderer.root.userData.parts = key;
          const parts = structuredClone(a.character.parts);
          for (const [id, part] of Object.entries(parts)) part.enabled = part.enabled && shown.includes(id);
          a.renderer.setCharacter({ ...a.character, parts });
        },
        emotes: local(s.emotes),
      };
    }
    case 'temper':
      return {
        room: 'stage',
        duration,
        cam: new CamPath(s.cam ?? STAGE_CAMS.temper),
        warmup: 0.5,
        async setup(scene) {
          scene.addActor(await character(scene, s.player), 0, 0);
        },
        update(scene, t) {
          const a = scene.actors[0]!;
          a.motion = 'walk';
          a.speed = 1.3;
          a.facing = 1;
          const now = [...s.tempers].reverse().find(([, , from]) => t + s.from >= from - 0.02) ?? s.tempers[0]!;
          if (a.character.profileId === now[0]) return;
          a.character = { ...a.character, profileId: now[0] };
          a.renderer.setCharacter(a.character);
        },
        emotes: [],
      };
    case 'room': {
      /** Air cues already played (indices into s.air). */
      const airDone = new Set<number>();
      return {
        room: s.room,
        duration,
        cam: new CamPath(s.cam),
        warmup: s.warmup ?? 1.5,
        async setup(scene) {
          await addActors(scene, s.actors);
          if (s.build) scene.hold(s.build.flatMap(([, ids]) => ids));
          airDone.clear();
          // Settings at the scene's start are set before the warmup, so the room settles into them;
          // one-off effects (flash, lightning, shake) on the first frame play on it, not in the warmup.
          (s.air ?? []).forEach(([at, cue], k) => {
            const once = cue.kind === 'flash' || cue.kind === 'lightning' || cue.kind === 'shake';
            if (at > s.from + 1e-3 || (once && at > s.from - 1e-2)) return;
            airDone.add(k);
            scene.air(cue);
          });
        },
        update(scene, t) {
          moveActors(scene, s.actors, t + s.from);
          for (const [at, ids] of s.build ?? []) if (t + s.from >= at - 0.05) scene.release(ids);
          (s.air ?? []).forEach(([at, cue], k) => {
            if (airDone.has(k) || t + s.from < at) return;
            airDone.add(k);
            scene.air(cue);
          });
        },
        emotes: local(s.emotes),
      };
    }
    case 'stage':
      return {
        room: 'stage',
        duration,
        cam: new CamPath(s.cam),
        warmup: 0.5,
        async setup(scene) {
          await addActors(scene, s.actors);
        },
        update(scene, t) {
          moveActors(scene, s.actors, t + s.from);
        },
        emotes: local(s.emotes),
      };
    default:
      return null;
  }
}
