import * as THREE from 'three';
import type { ToggleMode } from '../../types/interaction';
import type { GlowFlicker, ObjectGlow, SubspaceObject, ThingObject } from '../../types/subspace';
import { graphicsPref } from '../graphics';
import { ambienceUniforms, MAX_LAMPS, setUnlit } from './lightingChunk';
import { SHADOW_LAMPS, type ShadowLamp } from './realShadows';

/** Halo picture: a soft round glow, white (each halo tints it). */
function haloTexture(): THREE.Texture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Cheap smooth noise in 0..1 from a time and a per-lamp seed. */
function noise(t: number, seed: number): number {
  return 0.5 + 0.25 * Math.sin(t * 1.7 + seed) + 0.15 * Math.sin(t * 3.9 + seed * 2.3) + 0.1 * Math.sin(t * 9.1 + seed * 5.1);
}

/** How bright a lamp is at time `t` (1 = steady). */
export function flicker(kind: GlowFlicker, t: number, seed: number): number {
  switch (kind) {
    case 'none':
      return 1;
    case 'candle':
      return 0.78 + 0.22 * noise(t * 2.2, seed);
    case 'pulse':
      return 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 2.4 + seed));
    case 'faulty': {
      // Mostly steady, now and then a stutter of drop-outs.
      const n = noise(t * 0.9, seed);
      if (n < 0.28) return Math.sin(t * 43 + seed) > 0.1 ? 0.12 : 0.9;
      return 0.95 + 0.05 * noise(t * 6, seed);
    }
  }
}

/** Added to the rank of a lamp whose light is out of view: any lamp in view comes before it. */
const OUT_OF_VIEW = 1e6;

function seedOf(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
  return (h % 1000) / 37;
}

interface Halo {
  sprite: THREE.Sprite;
  material: THREE.SpriteMaterial;
}

/** A personal "lamp on/off" layer: what this player switched for themselves only. */
interface PersonalGlow {
  on: boolean;
  color: string | null;
}

/**
 * Objects that glow: collects the lamps nearest to the camera into the shared uniforms each
 * frame (with their flicker), keeps their own pictures bright in the dark, and draws a soft halo
 * around each one — the darker the room, the more the halo shows.
 */
export class Lamps {
  readonly group = new THREE.Group();
  private readonly halos = new Map<string, Halo>();
  private readonly personal = new Map<string, PersonalGlow>();
  private readonly texture = haloTexture();
  private readonly pos = new THREE.Vector3();
  private readonly color = new THREE.Color();
  private readonly frustum = new THREE.Frustum();
  /** The lamps casting real shadows this frame, in slots 0.. of the shader's lamps (RealShadows reads it). */
  readonly shadowLamps: ShadowLamp[] = [];
  private readonly viewProj = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere();
  private time = 0;

  /** The glow in effect for this player (the room's, or what they switched for themselves). */
  glowOf(o: SubspaceObject): ObjectGlow | null {
    if (o.kind === 'group') return null;
    const own = this.personal.get(o.id);
    if (!o.glow && !own) return null;
    const base = o.glow ?? { on: false, color: '#ffd9a0', radius: 4, intensity: 1, flicker: 'none', unlit: true, halo: true };
    if (!own) return base;
    return { ...base, on: own.on, color: own.color ?? base.color };
  }

  /** "Lamp on/off" for this player only; it stays until they leave the room. */
  switchPersonal(o: SubspaceObject, mode: ToggleMode, color: string | null): void {
    const current = this.glowOf(o);
    const on = mode === 'toggle' ? !(current?.on ?? false) : mode === 'on';
    this.personal.set(o.id, { on, color: color ?? this.personal.get(o.id)?.color ?? null });
  }

  /**
   * `centre` finds an object's middle in the world (false = no view for it yet); `mesh` its
   * picture; `darkness` is 0 in full light, 1 in the pitch dark.
   */
  update(
    dt: number,
    objects: readonly ThingObject[],
    camera: THREE.Camera,
    centre: (id: string, target: THREE.Vector3) => boolean,
    mesh: (id: string) => THREE.Mesh | undefined,
    darkness: number,
    focus: THREE.Vector3 | null = null,
  ): void {
    this.time += dt;
    const lit: { id: string; glow: ObjectGlow; pos: THREE.Vector3; d: number; k: number }[] = [];
    const seen = new Set<string>();
    this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const o of objects) {
      const glow = this.glowOf(o);
      const m = mesh(o.id);
      const on = !!glow && glow.on && o.visible;
      if (m) setUnlit(m.material as THREE.Material, on && glow!.unlit);
      if (!on || !centre(o.id, this.pos)) continue;
      const k = flicker(glow!.flicker, this.time, seedOf(o.id));
      // Which lamps light what is seen: those whose pool of light is in view come first, nearest
      // first by the edge of their pool (a big lamp lighting the whole room is "here" from anywhere),
      // so a cluster of small lamps by the camera never pushes the room's main light out of the slots.
      const reach = Math.max(0, this.pos.distanceTo(camera.position) - glow!.radius);
      const inView = this.frustum.intersectsSphere(this.sphere.set(this.pos, glow!.radius));
      lit.push({ id: o.id, glow: glow!, pos: this.pos.clone(), d: (inView ? 0 : OUT_OF_VIEW) + reach, k });
      seen.add(o.id);
    }
    lit.sort((a, b) => a.d - b.d);

    const u = ambienceUniforms;
    // A lamp of no strength (a picture that only glows itself) lights nothing: it takes no slot.
    const lighting = lit.filter((l) => l.glow.intensity > 0);
    const count = Math.min(MAX_LAMPS, lighting.length);
    // «Реалистичный свет»: of the lamps lighting the view, those nearest the Матия (by the edge of
    // their light) cast, and the shader finds them in the first slots.
    this.shadowLamps.length = 0;
    if (focus && graphicsPref('shadows') === 'real') {
      const slots = lighting.slice(0, count);
      const casting = slots
        .map((l) => ({ l, d: l.pos.distanceTo(focus) - l.glow.radius }))
        .sort((a, b) => a.d - b.d)
        .slice(0, SHADOW_LAMPS)
        .map((x) => x.l);
      lighting.splice(0, count, ...casting, ...slots.filter((l) => !casting.includes(l)));
      for (const l of casting) this.shadowLamps.push({ id: l.id, pos: l.pos, radius: l.glow.radius });
    }
    u.avLampCount.value = count;
    for (let i = 0; i < count; i++) {
      const l = lighting[i]!;
      u.avLampPos.value[i]!.copy(l.pos);
      u.avLampColor.value[i]!.set(l.glow.color).multiplyScalar(l.glow.intensity * l.k);
      u.avLampRadius.value[i] = l.glow.radius;
    }

    for (const l of lit) this.halo(l.id, l.glow, l.pos, l.k, darkness);
    for (const [id, h] of this.halos) {
      if (seen.has(id)) continue;
      this.group.remove(h.sprite);
      h.material.dispose();
      this.halos.delete(id);
    }
  }

  private halo(id: string, glow: ObjectGlow, pos: THREE.Vector3, k: number, darkness: number): void {
    let h = this.halos.get(id);
    // «Ореолы ламп» off in «Настройки графики»: the lamp still lights the room, only the ring goes.
    if (!glow.halo || !graphicsPref('halos')) {
      if (h) h.sprite.visible = false;
      return;
    }
    if (!h) {
      const material = new THREE.SpriteMaterial({ map: this.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
      const sprite = new THREE.Sprite(material);
      sprite.renderOrder = 20;
      this.group.add(sprite);
      h = { sprite, material };
      this.halos.set(id, h);
    }
    const size = Math.min(4, 0.6 + glow.radius * 0.35);
    h.sprite.visible = true;
    h.sprite.position.copy(pos);
    h.sprite.scale.set(size, size, 1);
    // In full light a halo would only grey the white; it grows in as the room darkens.
    h.material.color.copy(this.color.set(glow.color));
    h.material.opacity = Math.min(1, glow.intensity) * k * 0.75 * darkness;
  }

  dispose(): void {
    for (const h of this.halos.values()) h.material.dispose();
    this.halos.clear();
    this.texture.dispose();
    this.group.removeFromParent();
  }
}
