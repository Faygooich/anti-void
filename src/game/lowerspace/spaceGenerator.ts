import * as THREE from 'three';

/**
 * The skies inside snocubes, made the way Not Jam's «Space Generator» makes its pixel-art space
 * backgrounds (CC0: https://not-jam.itch.io/space-generator, github.com/NotJamGames/SpaceGenerator):
 * nebula layers are fractal noise looked up in a small palette with a 4x4 Bayer dither and tinted by a
 * second, stepped noise; star layers are the same 1, 3 and 5 pixel star sprites strewn about. The
 * palettes and layer settings are its own presets («Blue Planet», «Cosmic Kale», «Void Fire») and its
 * default palettes. Every layer is a tile that repeats; the cube shows the layers at different depths.
 */

/** Side of every layer's tile, texels. */
export const SKY_TILE = 256;
/** The generator's own canvas: densities and star counts were set for it. */
const BASE_W = 360;
const BASE_H = 240;

interface NebulaLayer {
  kind: 'nebula';
  seed: number;
  palette: readonly string[];
  threshold: number;
  density: number;
  alpha: number;
  dither: boolean;
  modulation: { seed: number; color: string; intensity: number; alphaIntensity: number; density: number; steps: number } | null;
  /** How fast the generator scrolls it: the slower, the further away. */
  speed: number;
}

interface StarLayer {
  kind: 'stars';
  seed: number;
  maxStars: number;
  ratio: readonly [number, number, number];
  speed: number;
}

type SkyLayer = NebulaLayer | StarLayer;

/** The generator's default palettes (its plain purple sky). */
const DEFAULT_BG = ['#0b0909', '#151218', '#151218', '#231321', '#231321', '#2c182c'];
const DEFAULT_FG = ['#171726', '#433059', '#433059', '#924e84', '#924e84', '#ca818b'];

/**
 * The skies, in the order of a snocube's `theme`: violet (default), blue, green, red (the generator's
 * own), then ours made the same way: teal, gold, pink, peach, black and white, stars only.
 */
export const SNOCUBE_THEMES: readonly (readonly SkyLayer[])[] = [
  [
    { kind: 'nebula', seed: 11, palette: DEFAULT_BG, threshold: 0, density: 0.008, alpha: 1, dither: true, modulation: null, speed: 4 },
    { kind: 'stars', seed: 12, maxStars: 256, ratio: [0.65, 0.2, 0.15], speed: 6 },
    { kind: 'nebula', seed: 13, palette: DEFAULT_FG, threshold: 0.3, density: 0.01, alpha: 0.9, dither: true, modulation: null, speed: 18 },
    { kind: 'stars', seed: 14, maxStars: 180, ratio: [0.65, 0.2, 0.15], speed: 30 },
  ],
  // «Blue Planet» (its planets left out).
  [
    { kind: 'nebula', seed: -21856650, palette: ['#201533', '#201533', '#201533', '#252446', '#252446', '#203562', '#1e579c'], threshold: 0.11, density: 0.00628793386092472, alpha: 0.69, dither: false, modulation: { seed: -1642326966, color: '#3f05ffff', intensity: 0.25, alphaIntensity: 0.22, density: 0.00511629662784208, steps: 10 }, speed: 6.7 },
    { kind: 'stars', seed: 77, maxStars: 256, ratio: [0.65, 0.2, 0.15], speed: 6 },
    { kind: 'nebula', seed: 1821316500, palette: ['#201533', '#252446', '#203562', '#203562', '#1e579c', '#1e579c', '#0098db', '#0ce6f2', '#ffffff'], threshold: 0.47, density: 0.01, alpha: 0.97, dither: false, modulation: { seed: 1819532500, color: '#963bffff', intensity: 0.22, alphaIntensity: 0.82, density: 0.00917673011472872, steps: 10 }, speed: 35.3 },
  ],
  // «Cosmic Kale».
  [
    { kind: 'nebula', seed: -632747766, palette: ['#040c06', '#112318', '#1e3a29', '#305d42', '#4d8061', '#89a257', '#bedc7f', '#eeffcc'], threshold: 0.36, density: 0.01, alpha: 0.63, dither: false, modulation: { seed: -725822097, color: '#baa51aff', intensity: 0.5, alphaIntensity: 0.38, density: 0.00275983119418487, steps: 13 }, speed: 11.5 },
    { kind: 'stars', seed: 31, maxStars: 256, ratio: [0.65, 0.2, 0.15], speed: 6 },
    { kind: 'stars', seed: 32, maxStars: 256, ratio: [0.65, 0.2, 0.15], speed: 6 },
    { kind: 'nebula', seed: -1634480612, palette: ['#1e3a298b', '#1e3a298b', '#1e3a298b', '#1e3a298b', '#4d8061d9', '#4d8061d9', '#4d8061d9', '#bedc7fff', '#4d8061c3', '#4d8061c3', '#4d8061c3', '#1e3a298f', '#1e3a298f', '#1e3a298f', '#1e3a298f'], threshold: 0, density: 0.01, alpha: 0.69, dither: false, modulation: { seed: 680920105, color: '#42ff1cff', intensity: 0.73, alphaIntensity: 0.6, density: 0.0050061825498589, steps: 12 }, speed: 29.2 },
  ],
  // «Void Fire».
  [
    { kind: 'stars', seed: 51, maxStars: 360, ratio: [0.65, 0.2, 0.15], speed: 6 },
    { kind: 'nebula', seed: -2026998170, palette: ['#130208a7', '#130208a7', '#130208a7', '#130208a7', '#130208a7', '#1f0510db', '#1f0510db', '#1f0510db', '#31051eff', '#31051eff', '#460e2bff', '#7c183cff', '#d53c6aff', '#ff8274ff'], threshold: 0.25, density: 0.00532018091088416, alpha: 1, dither: true, modulation: { seed: -258823677, color: '#ad1818ff', intensity: 0.56, alphaIntensity: 0.22, density: 0.0052951897902873, steps: 10 }, speed: 6 },
    { kind: 'nebula', seed: -1741850454, palette: ['#130208b0', '#130208b0', '#130208b0', '#130208b0', '#130208b0', '#1f0510cb', '#1f0510cb', '#1f0510cb', '#31051eff', '#31051eff', '#460e2bff', '#7c183cff', '#d53c6aff', '#ff8274ff'], threshold: 0.42, density: 0.00548032065799488, alpha: 0.89, dither: false, modulation: { seed: -742708638, color: '#ffbb00ff', intensity: 1, alphaIntensity: 0.39, density: 0.00548033786733446, steps: 16 }, speed: 6 },
    { kind: 'stars', seed: 52, maxStars: 360, ratio: [0.65, 0.2, 0.15], speed: 6 },
    { kind: 'nebula', seed: 364549687, palette: ['#130208', '#1f0510', '#31051e', '#460e2b', '#7c183c', '#d53c6a', '#ff8274'], threshold: 0, density: 0.112781858847192, alpha: 0.56, dither: false, modulation: { seed: -1149699550, color: '#ffc524ff', intensity: 0.26, alphaIntensity: 1, density: 0.00248612437373037, steps: 16 }, speed: 19.6 },
    { kind: 'nebula', seed: -1232351302, palette: ['#130208', '#1f0510', '#31051e', '#460e2b', '#7c183c', '#d53c6a', '#ff8274'], threshold: 0.03, density: 0.0324423671178528, alpha: 0.78, dither: true, modulation: { seed: -1275973336, color: '#fc0004ff', intensity: 0.44, alphaIntensity: 1, density: 0.00266302079694548, steps: 10 }, speed: 29.6 },
  ],
  // Teal: a cold sea of turquoise and emerald.
  [
    { kind: 'nebula', seed: 601, palette: ['#020b0b', '#05201e', '#05201e', '#0a2f2c', '#0f4440'], threshold: 0, density: 0.008, alpha: 1, dither: true, modulation: { seed: 602, color: '#00ffd0ff', intensity: 0.25, alphaIntensity: 0.3, density: 0.005, steps: 10 }, speed: 5 },
    { kind: 'stars', seed: 603, maxStars: 256, ratio: [0.65, 0.2, 0.15], speed: 7 },
    { kind: 'nebula', seed: 604, palette: ['#0a2f2c', '#11524c', '#1a7a6e', '#2aa58f', '#5fd4b6', '#b8f5e2'], threshold: 0.35, density: 0.011, alpha: 0.9, dither: true, modulation: null, speed: 20 },
    { kind: 'stars', seed: 605, maxStars: 160, ratio: [0.6, 0.25, 0.15], speed: 32 },
  ],
  // Gold: amber and gold, like a sunset out in space.
  [
    { kind: 'nebula', seed: 611, palette: ['#0d0803', '#1a1006', '#1a1006', '#2a1a08', '#3d260c'], threshold: 0, density: 0.007, alpha: 1, dither: true, modulation: { seed: 612, color: '#ff9a00ff', intensity: 0.3, alphaIntensity: 0.3, density: 0.004, steps: 12 }, speed: 4 },
    { kind: 'stars', seed: 613, maxStars: 220, ratio: [0.65, 0.2, 0.15], speed: 6 },
    { kind: 'nebula', seed: 614, palette: ['#2a1a08', '#5a3510', '#8f5a16', '#c98b22', '#f0c050', '#fff0b8'], threshold: 0.38, density: 0.009, alpha: 0.92, dither: false, modulation: { seed: 615, color: '#ffe066ff', intensity: 0.35, alphaIntensity: 0.5, density: 0.006, steps: 12 }, speed: 18 },
    { kind: 'stars', seed: 616, maxStars: 140, ratio: [0.6, 0.25, 0.15], speed: 28 },
  ],
  // Pink: soft light clouds.
  [
    { kind: 'nebula', seed: 621, palette: ['#12060d', '#220b19', '#220b19', '#331127', '#471a37'], threshold: 0, density: 0.008, alpha: 1, dither: true, modulation: null, speed: 4 },
    { kind: 'stars', seed: 622, maxStars: 200, ratio: [0.7, 0.2, 0.1], speed: 6 },
    { kind: 'nebula', seed: 623, palette: ['#331127', '#6b2550', '#a63d78', '#db6aa3', '#f5a6c9', '#ffe3ef'], threshold: 0.3, density: 0.008, alpha: 0.85, dither: true, modulation: { seed: 624, color: '#ffb3e6ff', intensity: 0.3, alphaIntensity: 0.4, density: 0.005, steps: 10 }, speed: 16 },
    { kind: 'nebula', seed: 625, palette: ['#a63d7880', '#db6aa3a0', '#f5a6c9c0', '#ffe3efd0'], threshold: 0.55, density: 0.014, alpha: 0.6, dither: false, modulation: null, speed: 30 },
  ],
  // Peach: warm and pale.
  [
    { kind: 'nebula', seed: 631, palette: ['#120a08', '#22130e', '#22130e', '#331d15', '#47291d'], threshold: 0, density: 0.008, alpha: 1, dither: true, modulation: null, speed: 5 },
    { kind: 'stars', seed: 632, maxStars: 220, ratio: [0.65, 0.2, 0.15], speed: 7 },
    { kind: 'nebula', seed: 633, palette: ['#331d15', '#6e3a26', '#a85e3c', '#e08b5e', '#f7b98f', '#ffe6d1'], threshold: 0.33, density: 0.01, alpha: 0.88, dither: true, modulation: { seed: 634, color: '#ffcf99ff', intensity: 0.28, alphaIntensity: 0.35, density: 0.005, steps: 11 }, speed: 19 },
    { kind: 'stars', seed: 635, maxStars: 150, ratio: [0.6, 0.25, 0.15], speed: 30 },
  ],
  // Black and white: grey clouds and a lot of stars, like an old photograph of the sky.
  [
    { kind: 'nebula', seed: 641, palette: ['#060606', '#0e0e0e', '#0e0e0e', '#161616', '#1f1f1f'], threshold: 0, density: 0.008, alpha: 1, dither: true, modulation: null, speed: 4 },
    { kind: 'stars', seed: 642, maxStars: 380, ratio: [0.7, 0.2, 0.1], speed: 6 },
    { kind: 'nebula', seed: 643, palette: ['#1f1f1f', '#3a3a3a', '#5c5c5c', '#8a8a8a', '#c4c4c4', '#f0f0f0'], threshold: 0.4, density: 0.01, alpha: 0.8, dither: true, modulation: null, speed: 17 },
    { kind: 'stars', seed: 644, maxStars: 300, ratio: [0.6, 0.25, 0.15], speed: 26 },
    { kind: 'stars', seed: 645, maxStars: 120, ratio: [0.4, 0.35, 0.25], speed: 40 },
  ],
  // Stars only: black, no clouds, thick layers of stars going deep.
  [
    { kind: 'stars', seed: 651, maxStars: 500, ratio: [0.85, 0.12, 0.03], speed: 3 },
    { kind: 'stars', seed: 652, maxStars: 380, ratio: [0.75, 0.2, 0.05], speed: 8 },
    { kind: 'stars', seed: 653, maxStars: 260, ratio: [0.6, 0.28, 0.12], speed: 16 },
    { kind: 'stars', seed: 654, maxStars: 160, ratio: [0.45, 0.35, 0.2], speed: 28 },
    { kind: 'stars', seed: 655, maxStars: 70, ratio: [0.3, 0.4, 0.3], speed: 42 },
  ],
];

/** The generator's 1, 3 and 5 pixel stars: white, by opacity (0 empty). */
const STAR_SPRITES: readonly (readonly (readonly number[])[])[][] = [
  // small
  [[[0xa8]], [[0xff]]],
  // medium
  [
    [[0, 0xbf, 0], [0xbf, 0xff, 0xbf], [0, 0xbf, 0]],
    [[0, 0xa8, 0], [0xa8, 0xff, 0xa8], [0, 0xa8, 0]],
    [[0, 0x54, 0], [0x54, 0xff, 0x54], [0, 0x54, 0]],
  ],
  // large
  [
    [
      [0, 0, 0x54, 0, 0],
      [0, 0, 0xa8, 0, 0],
      [0x54, 0xa8, 0xff, 0xa8, 0x54],
      [0, 0, 0xa8, 0, 0],
      [0, 0, 0x54, 0, 0],
    ],
  ],
];

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

/** Numbers from a seed, the same every time. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) >>> 0;
    s ^= s >>> 12;
    s = Math.imul(s, 0x297a2d39) >>> 0;
    return ((s ^ (s >>> 15)) >>> 0) / 0x100000000;
  };
}

/** Fractal gradient noise that tiles over the square (5 octaves, as the generator's default noise), 0..1 over the tile. */
function tileNoise(seed: number, density: number): Float32Array {
  const S = SKY_TILE;
  const next = rng(seed);
  const grads = new Float32Array(512 * 2);
  for (let i = 0; i < 512; i++) {
    const a = next() * Math.PI * 2;
    grads[i * 2] = Math.cos(a);
    grads[i * 2 + 1] = Math.sin(a);
  }
  const perm = Array.from({ length: 512 }, (_, i) => i);
  for (let i = 511; i > 0; i--) {
    const j = Math.floor(next() * (i + 1));
    [perm[i], perm[j]] = [perm[j]!, perm[i]!];
  }
  const grad = (ix: number, iy: number, period: number, dx: number, dy: number) => {
    const h = perm[(perm[(((ix % period) + period) % period) & 511]! + (((iy % period) + period) % period)) & 511]!;
    return grads[h * 2]! * dx + grads[h * 2 + 1]! * dy;
  };
  const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
  // The noise's features keep the generator's size per pixel; the tile only rounds them to repeat.
  const base = Math.max(1, Math.round(density * S));
  const out = new Float32Array(S * S);
  let lo = Infinity;
  let hi = -Infinity;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      let v = 0;
      let amp = 1;
      let period = base;
      for (let o = 0; o < 5; o++) {
        const fx = (x / S) * period;
        const fy = (y / S) * period;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const tx = fx - ix;
        const ty = fy - iy;
        const a = grad(ix, iy, period, tx, ty);
        const b = grad(ix + 1, iy, period, tx - 1, ty);
        const c = grad(ix, iy + 1, period, tx, ty - 1);
        const d = grad(ix + 1, iy + 1, period, tx - 1, ty - 1);
        const u = fade(tx);
        v += amp * (a + (b - a) * u + (c - a + (a - b + d - c) * u) * fade(ty));
        amp *= 0.5;
        period *= 2;
      }
      out[y * S + x] = v;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  // Stretched over 0..1, as the generator's noise textures are.
  for (let i = 0; i < out.length; i++) out[i] = (out[i]! - lo) / (hi - lo || 1);
  return out;
}

type RGBA = [number, number, number, number];

const rgba = (hex: string): RGBA => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255, h.length >= 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1];
};

/** One nebula layer, as the generator's nebula shader draws it. */
function paintNebula(layer: NebulaLayer, out: Uint8ClampedArray): void {
  const S = SKY_TILE;
  const noise = tileNoise(layer.seed, layer.density);
  const mod = layer.modulation ? tileNoise(layer.modulation.seed, layer.modulation.density) : null;
  const palette = layer.palette.map(rgba);
  const n = palette.length;
  const at = (l: number): RGBA => palette[Math.min(n - 1, Math.max(0, Math.floor(l * n)))]!;
  const none: RGBA = [0, 0, 0, 0];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x;
      // The noise is grey: its luminosity is its value.
      const lum = noise[i]! - layer.threshold;
      const high = Math.min(1, lum + 1 / n);
      const pair: [RGBA, RGBA] = lum < 0 && high < 0 ? [none, none] : lum < 0 ? [none, at(high)] : [at(lum), at(high)];
      let c: RGBA = [...(layer.dither ? (lum < BAYER[(x % 4) + (y % 4) * 4]! / 16 ? pair[0] : pair[1]) : pair[0])];
      if (mod && layer.modulation) {
        const m = layer.modulation;
        const q = Math.floor(Math.min(mod[i]!, 0.999) * m.steps) / m.steps;
        const mc = rgba(m.color);
        c[3] *= 1 - (1 - q) * m.alphaIntensity;
        const tint: RGBA = [mc[0] * q, mc[1] * q, mc[2] * q, c[3]];
        c = [c[0] + (tint[0] - c[0]) * m.intensity, c[1] + (tint[1] - c[1]) * m.intensity, c[2] + (tint[2] - c[2]) * m.intensity, c[3]];
      }
      c[3] *= layer.alpha;
      out[i * 4] = c[0] * 255;
      out[i * 4 + 1] = c[1] * 255;
      out[i * 4 + 2] = c[2] * 255;
      out[i * 4 + 3] = c[3] * 255;
    }
  }
}

/** One star layer: its count kept per pixel of the generator's canvas, the sprites wrapping round the tile. */
function paintStars(layer: StarLayer, out: Uint8ClampedArray): void {
  const S = SKY_TILE;
  const next = rng(layer.seed);
  const count = Math.round((layer.maxStars * S * S) / (BASE_W * BASE_H));
  const sum = layer.ratio[0] + layer.ratio[1] + layer.ratio[2];
  for (let k = 0; k < count; k++) {
    let roll = next() * sum;
    let kind = 0;
    while (kind < 2 && roll > layer.ratio[kind]!) roll -= layer.ratio[kind++]!;
    const options = STAR_SPRITES[kind]!;
    const sprite = options[Math.floor(next() * options.length)]!;
    const sx = Math.floor(next() * S);
    const sy = Math.floor(next() * S);
    sprite.forEach((row, dy) =>
      row.forEach((a, dx) => {
        if (!a) return;
        const i = (((sy + dy) % S) * S + ((sx + dx) % S)) * 4;
        // A star over a star: the brighter wins.
        out[i] = out[i + 1] = out[i + 2] = 255;
        out[i + 3] = Math.max(out[i + 3]!, a);
      }),
    );
  }
}

/** A sky's layers, one tile per row of a tall texture, and how deep in the cube each one lies (0 near, 1 far). */
export interface SkyAtlas {
  texture: THREE.CanvasTexture;
  layers: number;
  depths: number[];
  /** The colour behind every layer. */
  base: THREE.Color;
}

const atlases = new Map<number, SkyAtlas>();

/** The atlas of a theme, painted the first time it is asked for and kept (a few hundred KB each). */
export function skyAtlas(theme: number): SkyAtlas {
  const found = atlases.get(theme);
  if (found) return found;
  const layers = SNOCUBE_THEMES[theme % SNOCUBE_THEMES.length]!;
  const S = SKY_TILE;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S * layers.length;
  const ctx = canvas.getContext('2d')!;
  layers.forEach((layer, row) => {
    const img = ctx.createImageData(S, S);
    if (layer.kind === 'nebula') paintNebula(layer, img.data);
    else paintStars(layer, img.data);
    ctx.putImageData(img, 0, row * S);
  });
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.flipY = false;
  // Slow layers lie deep, fast ones near the glass, as the generator's parallax has them.
  const fastest = Math.max(...layers.map((l) => l.speed));
  const depths = layers.map((l) => 0.12 + 0.82 * (1 - l.speed / fastest));
  const first = layers.find((l): l is NebulaLayer => l.kind === 'nebula');
  const base = new THREE.Color(first ? first.palette[0]!.slice(0, 7) : '#05040a');
  const atlas = { texture, layers: layers.length, depths, base };
  atlases.set(theme, atlas);
  return atlas;
}

/** The sky's palettes, one row per sky: the brightest nebula palette of each of the generator's skies. */
const SKY_PALETTES: readonly (readonly string[])[] = [
  ['#0b0909', '#151218', '#231321', '#2c182c', '#433059', '#924e84', '#ca818b'],
  ['#201533', '#252446', '#203562', '#1e579c', '#0098db', '#0ce6f2', '#ffffff'],
  ['#040c06', '#112318', '#1e3a29', '#305d42', '#4d8061', '#89a257', '#bedc7f', '#eeffcc'],
  ['#130208', '#1f0510', '#31051e', '#460e2b', '#7c183c', '#d53c6a', '#ff8274'],
];
/** Entries per palette row in the sky's palette texture. */
export const SKY_PALETTE_WIDTH = 16;

/** What the sky is made of: grey noises the shader colours with the palettes, and a star layer. */
export interface SkyTextures {
  /** r, g: two nebula noises; b: thin ridges (the veins); a: when along a ridge a vein reaches (its growth). */
  noise: THREE.DataTexture;
  /** r: where each sky's colours lie (a slow, broad noise); g: stars (white, by opacity). */
  extra: THREE.DataTexture;
  /** One row per sky, SKY_PALETTE_WIDTH entries each. */
  palette: THREE.DataTexture;
}

let sky: SkyTextures | null = null;

/** The sky's textures, made once and kept. */
export function skyTextures(): SkyTextures {
  if (sky) return sky;
  const S = SKY_TILE;
  const gasA = tileNoise(901, 0.008);
  const gasB = tileNoise(902, 0.016);
  const ridgeSrc = tileNoise(903, 0.012);
  const age = tileNoise(904, 0.006);
  const region = tileNoise(905, 0.004);
  const stars = new Uint8ClampedArray(S * S * 4);
  paintStars({ kind: 'stars', seed: 906, maxStars: 300, ratio: [0.7, 0.2, 0.1], speed: 0 }, stars);
  const noise = new Uint8Array(S * S * 4);
  const extra = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    // A ridge is where the noise crosses its middle: thin, branching lines.
    const ridge = Math.pow(1 - Math.abs(ridgeSrc[i]! * 2 - 1), 6);
    noise[i * 4] = gasA[i]! * 255;
    noise[i * 4 + 1] = gasB[i]! * 255;
    noise[i * 4 + 2] = ridge * 255;
    noise[i * 4 + 3] = age[i]! * 255;
    extra[i * 4] = region[i]! * 255;
    extra[i * 4 + 1] = stars[i * 4 + 3]!;
  }
  const data = (bytes: Uint8Array, w: number, h: number) => {
    const t = new THREE.DataTexture(bytes, w, h, THREE.RGBAFormat);
    t.magFilter = t.minFilter = THREE.NearestFilter;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  };
  const pal = new Uint8Array(SKY_PALETTE_WIDTH * SKY_PALETTES.length * 4);
  SKY_PALETTES.forEach((row, y) => {
    for (let x = 0; x < SKY_PALETTE_WIDTH; x++) {
      const c = rgba(row[Math.min(row.length - 1, Math.floor((x / SKY_PALETTE_WIDTH) * row.length))]!);
      const i = (y * SKY_PALETTE_WIDTH + x) * 4;
      pal[i] = c[0] * 255;
      pal[i + 1] = c[1] * 255;
      pal[i + 2] = c[2] * 255;
      pal[i + 3] = 255;
    }
  });
  const palette = data(pal, SKY_PALETTE_WIDTH, SKY_PALETTES.length);
  palette.wrapS = palette.wrapT = THREE.ClampToEdgeWrapping;
  palette.colorSpace = THREE.SRGBColorSpace;
  sky = { noise: data(noise, S, S), extra: data(extra, S, S), palette };
  return sky;
}
