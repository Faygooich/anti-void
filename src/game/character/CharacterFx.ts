import * as THREE from 'three';
import { particleKey, type ParticleKey } from '../../model/particles';
import type { SpriteTexture } from '../rendering/TextureCache';
import type { CharacterFxEvent } from './CharacterAnimator';

const GLYPH_SECONDS = 1.2;
const GLYPH_RISE = 0.5;
const GLYPH_SIZE = 0.32;
const RING_SECONDS = 1.1;
const RING_SIZE = { from: 0.25, to: 1.4 } as const;
/** Effects over one Матия at once; poked or clicked fast, the oldest make way. */
const MAX_ITEMS = 12;

/** Shared canvas textures: a handful of glyphs, drawn once each. */
const textures = new Map<string, THREE.CanvasTexture>();

function glyphTexture(text: string): THREE.CanvasTexture {
  const key = `g:${text}`;
  let tex = textures.get(key);
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.font = `800 ${text.length > 1 ? 72 : 92}px "Inter Variable", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  // Dark ink with a white halo reads on the white void and over any artwork.
  ctx.lineWidth = 14;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.strokeText(text, 64, 68);
  ctx.fillStyle = '#2a2833';
  ctx.fillText(text, 64, 68);
  tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  textures.set(key, tex);
  return tex;
}

function ringTexture(): THREE.CanvasTexture {
  let tex = textures.get('ring');
  if (tex) return tex;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = 'rgba(120,130,170,0.9)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(64, 64, 58, 0, Math.PI * 2);
  ctx.stroke();
  tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  textures.set('ring', tex);
  return tex;
}

interface Item {
  sprite: THREE.Sprite;
  kind: CharacterFxEvent['kind'];
  age: number;
  x: number;
  y: number;
  /** Width and height against the square a drawn glyph fills (an own picture keeps its shape). */
  aspect: { w: number; h: number };
}

/** A picture fitted into the unit square, keeping its proportions. */
function fit(tex: THREE.Texture): { w: number; h: number } {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const w = img?.width ?? 1;
  const h = img?.height ?? 1;
  if (!w || !h) return { w: 1, h: 1 };
  return w >= h ? { w: 1, h: h / w } : { w: w / h, h: 1 };
}

/**
 * Little effects over a Матия: digits the Counter counts, sparkles under the Diva's flashes,
 * ripples of the Void Spirit. Camera-facing sprites, so text never shows mirrored.
 */
export class CharacterFx {
  readonly group = new THREE.Group();
  private items: Item[] = [];
  /** The owner's own pictures for some particles; a picture not loaded yet leaves the drawn one. */
  private images = new Map<ParticleKey, SpriteTexture>();

  setImages(images: Map<ParticleKey, SpriteTexture>): void {
    this.images = images;
  }

  /** `height` is the top of the head above the feet. */
  spawn(ev: CharacterFxEvent, height: number): void {
    while (this.items.length >= MAX_ITEMS) {
      const old = this.items.shift()!;
      old.sprite.removeFromParent();
      old.sprite.material.dispose();
    }
    const key = particleKey(ev);
    const own = key ? this.images.get(key) : undefined;
    const map = own?.ready ? own.texture : ev.kind === 'glyph' ? glyphTexture(ev.text) : ringTexture();
    const material = new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false });
    const aspect = own?.ready ? fit(map) : { w: 1, h: 1 };
    const sprite = new THREE.Sprite(material);
    sprite.renderOrder = 10_000;
    const x = ev.kind === 'glyph' ? (Math.random() - 0.5) * 0.3 : 0;
    const y = ev.kind === 'glyph' ? height + 0.2 : height * 0.55;
    sprite.position.set(x, y, 0);
    this.group.add(sprite);
    this.items.push({ sprite, kind: ev.kind, age: 0, x, y, aspect });
  }

  update(dt: number): void {
    if (!this.items.length) return;
    for (const it of this.items) {
      it.age += dt;
      const life = it.kind === 'glyph' ? GLYPH_SECONDS : RING_SECONDS;
      const u = Math.min(1, it.age / life);
      if (it.kind === 'glyph') {
        const pop = Math.min(1, it.age / 0.12);
        it.sprite.position.y = it.y + GLYPH_RISE * (1 - (1 - u) * (1 - u));
        const s = GLYPH_SIZE * (0.6 + 0.4 * pop);
        it.sprite.scale.set(s * it.aspect.w, s * it.aspect.h, 1);
        it.sprite.material.opacity = u < 0.6 ? 1 : 1 - (u - 0.6) / 0.4;
      } else {
        const s = RING_SIZE.from + (RING_SIZE.to - RING_SIZE.from) * (1 - (1 - u) * (1 - u));
        it.sprite.scale.set(s * it.aspect.w, s * it.aspect.h, 1);
        it.sprite.material.opacity = 1 - u;
      }
    }
    const done = this.items.filter((it) => it.age >= (it.kind === 'glyph' ? GLYPH_SECONDS : RING_SECONDS));
    if (done.length) {
      for (const it of done) {
        it.sprite.removeFromParent();
        it.sprite.material.dispose();
      }
      this.items = this.items.filter((it) => !done.includes(it));
    }
  }

  dispose(): void {
    for (const it of this.items) it.sprite.material.dispose();
    this.items = [];
    this.group.removeFromParent();
  }
}
