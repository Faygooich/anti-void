import * as THREE from 'three';
import type { Fx } from '../../core/ops';
import type { AssetStore } from '../../storage/AssetStore';
import { loadImageCanvas } from '../room/imageCanvas';
import type { RoomAmbience, RoomDimensions, SubspaceObject } from '../../types/subspace';
import { AmbienceMixer, type PersonalAmbience } from './AmbienceMixer';
import { Lamps } from './Lamps';
import { thingsAsShown } from '../../model/tree';
import type { ShadowLamp } from './realShadows';
import { ambienceUniforms } from './lightingChunk';
import { ParticleField } from './ParticleField';
import { ScreenFx } from './ScreenFx';
import { seasonParticles } from './seasonSnow';

/** A new kind of particle never pops in faster than this, seconds. */
const MIN_PARTICLE_FADE = 0.8;
/** Particle pictures are scaled down to this: they are never drawn bigger. */
const PARTICLE_TEXTURE_SIDE = 256;
/** Pictures this small are pixel art: kept sharp. */
const PIXEL_ART_SIDE = 64;

/** What the room's air hands to the engine and the camera each frame. */
export interface AmbienceFrame {
  vignette: number;
  flash: number;
  flashColor: THREE.Color;
  /** Multiplies the sky (a colour fully, a picture by its brightness). */
  skyDim: THREE.Color;
  shake: THREE.Vector3;
}

export interface AmbienceScene {
  room: RoomDimensions;
  objects: readonly SubspaceObject[];
  camera: THREE.PerspectiveCamera;
  /** Where the fog is measured from: the Матия (or the editor's focus), the eye in first person. */
  focus: THREE.Vector3;
  /** Drawing-buffer height in pixels, to size particles. */
  viewHeight: number;
  centre(id: string, target: THREE.Vector3): boolean;
  mesh(id: string): THREE.Mesh | undefined;
  /** How much darker the picture is made on top of the room's light (out in the void), 0..1: the HUD follows it. */
  extraDark: number;
}

const WHITE = new THREE.Color(1, 1, 1);

/** Pixels per metre at 1 m away, for a picture `viewHeight` px tall. */
function particlePixelScale(viewHeight: number, camera: THREE.PerspectiveCamera): number {
  return viewHeight / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
}

function luminance(c: THREE.Color): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

/**
 * The room's air: fog, how light it is, lamps, what floats about, and one-off screen effects.
 * Keeps the shared ambience uniforms up to date; everything drawn with `withAmbience` follows.
 */
export class AmbienceView {
  readonly group = new THREE.Group();
  private readonly mixer: AmbienceMixer;
  private readonly lamps = new Lamps();

  /** The lamps casting «Реалистичный свет» shadows this frame. */
  get shadowLamps(): readonly ShadowLamp[] {
    return this.lamps.shadowLamps;
  }
  private readonly screen: ScreenFx;
  private fields: ParticleField[] = [];
  private time = 0;
  /** Uploaded particle pictures: loaded, loading (null) or still on their way from the room. */
  private readonly maps = new Map<string, THREE.Texture | null>();
  private readonly unsubscribe: () => void;
  private disposed = false;
  private readonly ambient = new THREE.Color();
  private readonly tmp = new THREE.Color();
  private readonly frame: AmbienceFrame = { vignette: 0, flash: 0, flashColor: new THREE.Color(), skyDim: new THREE.Color(1, 1, 1), shake: new THREE.Vector3() };

  constructor(
    room: RoomAmbience,
    skyColor: THREE.Color,
    private readonly particleCap: number,
    reducedMotion: () => boolean,
    private readonly assets: AssetStore,
  ) {
    // A picture that had not arrived yet: try again once it has.
    this.unsubscribe = assets.events.on('added', (id) => {
      if (this.maps.has(id) && this.maps.get(id) === null) this.maps.delete(id);
    });
    this.mixer = new AmbienceMixer(room, skyColor);
    this.screen = new ScreenFx(reducedMotion);
    this.group.add(this.lamps.group);
    this.syncParticles(0);
  }

  /** The ambience in effect for this player. */
  get effective(): RoomAmbience {
    return this.mixer.effective;
  }

  /** The New Year event's snow (seasonSnow.ts): falling instead of the room's particles, lying on the room. */
  private seasonSnow = false;

  /** `fade` 0: at once (coming into a room, the snow is already lying there and falling). */
  setSeasonSnow(on: boolean, fade: number): void {
    if (fade <= 0) ambienceUniforms.avSnow.value = on ? 1 : 0;
    if (on === this.seasonSnow) return;
    this.seasonSnow = on;
    this.syncParticles(fade);
  }

  setRoom(room: RoomAmbience, fade: number): void {
    this.mixer.setRoom(room, fade);
    this.syncParticles(fade);
  }

  setSkyColor(color: THREE.Color): void {
    this.mixer.setSkyColor(color);
  }

  setPersonal(patch: PersonalAmbience, fade: number): void {
    this.mixer.setPersonal(patch, fade);
    this.syncParticles(fade);
  }

  clearPersonal(fade: number): void {
    this.mixer.clearPersonal(fade);
    this.syncParticles(fade);
  }

  /** Effects meant for this player (the caller has already filtered by `playerId`). */
  play(fx: Fx, objects: readonly SubspaceObject[]): void {
    switch (fx.kind) {
      case 'ambience':
        if (!fx.fog && !fx.light && !fx.particles) this.clearPersonal(fx.fade);
        else this.setPersonal({ fog: fx.fog, light: fx.light, particles: fx.particles }, fx.fade);
        break;
      case 'glow': {
        const o = objects.find((x) => x.id === fx.objectId);
        if (o) this.lamps.switchPersonal(o, fx.mode, fx.color);
        break;
      }
      case 'flash':
        this.screen.flash(fx.color, fx.seconds, fx.strength);
        break;
      case 'lightning':
        this.screen.lightning(fx.strikes);
        break;
      case 'shake':
        this.screen.shake(fx.strength, fx.seconds);
        break;
      default:
        break;
    }
  }

  /**
   * One field per kind: a new kind fades in while the old one fades out. A kind still fading out
   * comes back on the field it had — switching back and forth fast must not stack up new fields.
   */
  private syncParticles(fade: number): void {
    this.swapParticles(fade);
    // At once: every field is where it is going now (coming into a room, its snow is already falling).
    if (fade <= 0) for (const f of this.fields) f.opacity = f.target;
  }

  private swapParticles(fade: number): void {
    const own = this.mixer.effective.particles;
    const p = this.seasonSnow ? seasonParticles(own) : own;
    const seconds = Math.max(MIN_PARTICLE_FADE, fade);
    let current: ParticleField | undefined;
    for (const f of this.fields) {
      if (f.kind === p.kind && (!current || f.opacity > current.opacity)) current = f;
    }
    for (const f of this.fields) {
      if (f === current) continue;
      f.target = 0;
      f.fadeOver(seconds);
    }
    if (p.kind === 'none') return;
    if (current) {
      if (current.target === 0) {
        current.target = 1;
        current.fadeOver(seconds);
      }
      current.apply(p);
      return;
    }
    const field = new ParticleField({ ...p, kind: p.kind }, this.particleCap);
    field.fadeOver(seconds);
    this.fields.push(field);
    this.group.add(field.points);
  }

  update(dt: number, scene: AmbienceScene): AmbienceFrame {
    this.time += dt;
    // The lying snow comes and goes over 2 s.
    const snow = ambienceUniforms.avSnow;
    snow.value = Math.max(0, Math.min(1, snow.value + (this.seasonSnow ? dt : -dt) / 2));
    const mix = this.mixer.update(dt);
    const fx = this.screen.update(dt);
    const u = ambienceUniforms;

    // Light: brightness × tint, lifted towards white while lightning strikes.
    this.ambient.copy(mix.tint).multiplyScalar(mix.brightness).lerp(WHITE, fx.boost);
    u.avAmbient.value.copy(this.ambient);
    const darkness = 1 - Math.min(1, luminance(this.ambient));
    this.frame.skyDim.copy(WHITE).lerp(this.ambient, mix.sky);

    u.avFogMode.value = mix.fogDensity > 0.001 ? mix.fogMode : 0;
    u.avFogColor.value.copy(mix.fogColor).multiply(this.tmp.copy(WHITE).lerp(this.frame.skyDim, mix.fogSky));
    u.avFogCenter.value.copy(scene.focus);
    u.avFogNear.value = mix.fogNear;
    u.avFogDensity.value = mix.fogDensity;

    this.lamps.update(dt, thingsAsShown(scene.objects), scene.camera, scene.centre, scene.mesh, darkness, scene.focus);

    const pixelScale = particlePixelScale(scene.viewHeight, scene.camera);
    for (const f of this.fields) {
      f.setMap(f.textureId ? this.map(f.textureId) : null);
      f.update(dt, this.time, scene.room, pixelScale);
    }
    this.fields = this.fields.filter((f) => {
      if (f.target > 0 || f.opacity > 0) return true;
      f.dispose();
      return false;
    });

    this.frame.vignette = mix.vignette;
    this.frame.flash = fx.flash;
    this.frame.flashColor.copy(fx.flashColor);
    this.frame.shake.copy(fx.shake);
    return this.frame;
  }

  /** Sizes the particles for a picture `viewHeight` px tall (a screenshot) until the next update. */
  sizeParticlesFor(viewHeight: number, camera: THREE.PerspectiveCamera): void {
    for (const f of this.fields) f.setPixelScale(particlePixelScale(viewHeight, camera));
  }

  /** The loaded picture, or null while it loads (the shape shows meanwhile). */
  private map(id: string): THREE.Texture | null {
    if (this.maps.has(id)) return this.maps.get(id) ?? null;
    this.maps.set(id, null);
    void loadImageCanvas(this.assets, id, PARTICLE_TEXTURE_SIDE).then((canvas) => {
      if (this.disposed || !canvas || canvas === 'missing') return;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      if (Math.max(canvas.width, canvas.height) <= PIXEL_ART_SIDE) {
        tex.magFilter = THREE.NearestFilter;
        tex.minFilter = THREE.NearestFilter;
        tex.generateMipmaps = false;
      }
      this.maps.set(id, tex);
    });
    return null;
  }

  dispose(): void {
    ambienceUniforms.avSnow.value = 0;
    this.disposed = true;
    this.unsubscribe();
    for (const t of this.maps.values()) t?.dispose();
    this.maps.clear();
    for (const f of this.fields) f.dispose();
    this.fields = [];
    this.lamps.dispose();
    this.group.removeFromParent();
    // The uniforms outlive the room: leave them neutral for whatever draws next.
    const u = ambienceUniforms;
    u.avAmbient.value.set(1, 1, 1);
    u.avLampCount.value = 0;
    u.avFogMode.value = 0;
  }
}
