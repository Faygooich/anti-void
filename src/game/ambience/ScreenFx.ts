import * as THREE from 'three';
import { graphicsPref } from '../graphics';

interface Flash {
  color: THREE.Color;
  start: number;
  seconds: number;
  strength: number;
  /** How much the flash lights the room itself (lightning does, a camera flash less so). */
  boost: number;
}

interface Shake {
  start: number;
  seconds: number;
  strength: number;
}

const ATTACK = 0.035;
const LIGHTNING = '#f2f5ff';
/** Metres the camera moves at full shake strength. */
const SHAKE_REACH = 0.22;
/**
 * Effects kept at once: triggered over and over they would pile up, and shakes add up — past
 * this the oldest go (the newest flash or storm is what shows anyway).
 */
const MAX_FLASHES = 24;
const MAX_SHAKES = 4;

/** What the screen effects add this frame. */
export interface ScreenFxFrame {
  flash: number;
  flashColor: THREE.Color;
  /** 0..1, how far the room's light is lifted towards full white. */
  boost: number;
  shake: THREE.Vector3;
}

/**
 * Short, one-off effects from interactions: a flash of colour, a lightning storm of a few
 * strikes, a camera shake. With reduced motion there is no shake and no strobe — a flash or a
 * storm becomes one slow, soft brightening.
 */
export class ScreenFx {
  private flashes: Flash[] = [];
  private shakes: Shake[] = [];
  private time = 0;
  private readonly frame: ScreenFxFrame = { flash: 0, flashColor: new THREE.Color(), boost: 0, shake: new THREE.Vector3() };

  constructor(private readonly reducedMotion: () => boolean) {}

  flash(color: string, seconds: number, strength: number): void {
    // «Вспышки и тряска» off in «Настройки графики»: none at all.
    if (!graphicsPref('flashes')) return;
    if (this.reducedMotion()) {
      this.flashes.push({ color: new THREE.Color(color), start: this.time, seconds: Math.max(0.8, seconds), strength: strength * 0.4, boost: 0.2 });
      return;
    }
    this.flashes.push({ color: new THREE.Color(color), start: this.time, seconds, strength, boost: 0.3 * strength });
  }

  lightning(strikes: number): void {
    if (!graphicsPref('flashes')) return;
    if (this.reducedMotion()) {
      this.flashes.push({ color: new THREE.Color(LIGHTNING), start: this.time, seconds: 1, strength: 0.3, boost: 0.4 });
      return;
    }
    let at = this.time;
    for (let i = 0; i < strikes; i++) {
      const strong = i === strikes - 1 ? 0.95 : 0.55 + Math.random() * 0.3;
      this.flashes.push({ color: new THREE.Color(LIGHTNING), start: at, seconds: 0.16 + Math.random() * 0.1, strength: strong, boost: 1 });
      at += 0.09 + Math.random() * 0.22;
    }
    // A faint afterglow once the strikes are over.
    this.flashes.push({ color: new THREE.Color(LIGHTNING), start: at - 0.1, seconds: 0.9, strength: 0.18, boost: 0.5 });
  }

  shake(strength: number, seconds: number): void {
    if (this.reducedMotion() || !graphicsPref('flashes')) return;
    this.shakes.push({ start: this.time, seconds, strength });
  }

  update(dt: number): ScreenFxFrame {
    this.time += dt;
    if (this.flashes.length > MAX_FLASHES) this.flashes.splice(0, this.flashes.length - MAX_FLASHES);
    if (this.shakes.length > MAX_SHAKES) this.shakes.splice(0, this.shakes.length - MAX_SHAKES);
    const f = this.frame;
    f.flash = 0;
    f.boost = 0;
    f.shake.set(0, 0, 0);
    this.flashes = this.flashes.filter((x) => this.time < x.start + x.seconds);
    for (const x of this.flashes) {
      const t = this.time - x.start;
      if (t < 0) continue;
      const decay = t < ATTACK ? t / ATTACK : Math.pow(1 - (t - ATTACK) / Math.max(1e-3, x.seconds - ATTACK), 2);
      const v = x.strength * decay;
      if (v > f.flash) {
        f.flash = v;
        f.flashColor.copy(x.color);
      }
      f.boost = Math.max(f.boost, x.boost * decay);
    }
    this.shakes = this.shakes.filter((s) => this.time < s.start + s.seconds);
    for (const s of this.shakes) {
      const t = this.time - s.start;
      const k = s.strength * SHAKE_REACH * Math.pow(1 - t / s.seconds, 1.5);
      f.shake.x += k * Math.sin(t * 53.1 + 1.3);
      f.shake.y += k * 0.6 * Math.sin(t * 61.7 + 4.1);
      f.shake.z += k * Math.sin(t * 47.3 + 2.7);
    }
    // Several shakes at once feel stronger, never further than one at full strength.
    if (f.shake.length() > SHAKE_REACH) f.shake.setLength(SHAKE_REACH);
    return f;
  }
}
