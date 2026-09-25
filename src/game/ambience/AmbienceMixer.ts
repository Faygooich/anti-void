import * as THREE from 'three';
import type { AmbienceFog, AmbienceLight, AmbienceParticles, RoomAmbience } from '../../types/subspace';

/** A personal layer over the room's ambience: each part that is set replaces the room's. */
export interface PersonalAmbience {
  fog: AmbienceFog | null;
  light: AmbienceLight | null;
  particles: AmbienceParticles | null;
}

/** The ambience as numbers the renderer can blend; colours are linear. */
export interface AmbienceMix {
  /** 0 off, 1 linear, 2 dense. */
  fogMode: number;
  fogColor: THREE.Color;
  fogNear: number;
  fogDensity: number;
  /** 0..1: how much the fog colour is the sky's (and so darkens with it). */
  fogSky: number;
  brightness: number;
  tint: THREE.Color;
  vignette: number;
  /** 0..1: how much the sky follows the room's light. */
  sky: number;
}

const FOG_MODES = { off: 0, linear: 1, dense: 2 } as const;

function emptyPersonal(): PersonalAmbience {
  return { fog: null, light: null, particles: null };
}

function cloneMix(m: AmbienceMix): AmbienceMix {
  return { ...m, fogColor: m.fogColor.clone(), tint: m.tint.clone() };
}

const ease = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * What the room's air should look like right now: the room's ambience, a player's personal layer
 * over it, and a smooth glide from whatever showed before to the new state.
 */
export class AmbienceMixer {
  private room: RoomAmbience;
  private personal = emptyPersonal();
  private skyColor = new THREE.Color(1, 1, 1);
  private from: AmbienceMix;
  private to: AmbienceMix;
  private elapsed = 0;
  private duration = 0;
  readonly current: AmbienceMix;

  constructor(room: RoomAmbience, skyColor: THREE.Color) {
    this.room = room;
    this.skyColor.copy(skyColor);
    this.to = this.resolve();
    this.from = cloneMix(this.to);
    this.current = cloneMix(this.to);
  }

  /** The ambience in effect: the room's, with the personal layer on top. */
  get effective(): RoomAmbience {
    return {
      fog: this.personal.fog ?? this.room.fog,
      light: this.personal.light ?? this.room.light,
      particles: this.personal.particles ?? this.room.particles,
    };
  }

  setRoom(room: RoomAmbience, fade: number): void {
    this.room = room;
    this.retarget(fade);
  }

  /** Parts left null keep what the personal layer already had. */
  setPersonal(patch: PersonalAmbience, fade: number): void {
    this.personal = {
      fog: patch.fog ?? this.personal.fog,
      light: patch.light ?? this.personal.light,
      particles: patch.particles ?? this.personal.particles,
    };
    this.retarget(fade);
  }

  clearPersonal(fade: number): void {
    this.personal = emptyPersonal();
    this.retarget(fade);
  }

  /** A fog without its own colour takes the sky's. */
  setSkyColor(color: THREE.Color): void {
    if (color.equals(this.skyColor)) return;
    this.skyColor.copy(color);
    this.retarget(this.duration - this.elapsed);
  }

  private retarget(fade: number): void {
    this.from = cloneMix(this.current);
    this.to = this.resolve();
    this.elapsed = 0;
    this.duration = Math.max(0, fade);
    if (this.duration === 0) this.blend(1);
  }

  private resolve(): AmbienceMix {
    const { fog, light } = this.effective;
    return {
      fogMode: FOG_MODES[fog.mode],
      fogColor: fog.color ? new THREE.Color(fog.color) : this.skyColor.clone(),
      fogNear: fog.near,
      fogDensity: fog.mode === 'off' ? 0 : fog.density,
      fogSky: fog.color ? 0 : 1,
      brightness: light.brightness,
      tint: new THREE.Color(light.tint),
      vignette: light.vignette,
      sky: light.sky ? 1 : 0,
    };
  }

  update(dt: number): AmbienceMix {
    if (this.elapsed < this.duration) {
      this.elapsed = Math.min(this.duration, this.elapsed + dt);
      this.blend(this.elapsed / this.duration);
    }
    return this.current;
  }

  private blend(t: number): void {
    const k = ease(Math.min(1, Math.max(0, t)));
    const a = this.from;
    const b = this.to;
    const c = this.current;
    // Fog coming or going thins or thickens in the kind it has; switching kinds switches at once.
    const fromMode = a.fogDensity > 0 ? a.fogMode : b.fogMode;
    c.fogMode = b.fogMode === 0 ? (k < 1 ? fromMode : 0) : b.fogMode;
    c.fogColor.copy(a.fogDensity > 0 ? a.fogColor : b.fogColor).lerp(b.fogDensity > 0 ? b.fogColor : c.fogColor, k);
    c.fogNear = lerp(a.fogDensity > 0 ? a.fogNear : b.fogNear, b.fogDensity > 0 ? b.fogNear : a.fogNear, k);
    c.fogDensity = lerp(a.fogDensity, b.fogDensity, k);
    c.fogSky = lerp(a.fogDensity > 0 ? a.fogSky : b.fogSky, b.fogDensity > 0 ? b.fogSky : a.fogSky, k);
    c.brightness = lerp(a.brightness, b.brightness, k);
    c.tint.copy(a.tint).lerp(b.tint, k);
    c.vignette = lerp(a.vignette, b.vignette, k);
    c.sky = lerp(a.sky, b.sky, k);
  }
}
