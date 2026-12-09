import { useEffect, useState, type RefObject } from 'react';

/**
 * A big pin's face drawn as one smooth dome in WebGL instead of a stack of flat rings: the stack,
 * seen turned, showed each ring's picture a little apart (rings and repeated outlines at the edge).
 * The same shape and look: the dome is the one Pin.tsx steps (shrunk by the perspective, so from the
 * front it is the picture as it is), the finish is the one badges.css lays on the rings, the outline
 * the same ink disc behind. The turn is read each frame from .bpin-tilt (its transition, the mouse,
 * the award scene's spin), so all of that works as before; the glint and the back stay CSS over the
 * canvas. What doesn't move with the turn (filters, grain) is painted into the picture once; what
 * does (the holo film, the riso pass's offset, the velvet sheen, the glitter's flakes) is worked out per pixel here.
 */

/** As in Pin.tsx and badges.css (in pin diameters / shares of the radius). */
const DEPTH = 0.09;
const EYE = 8;
const FLAT = 0.72;
const CROWN = 0.15;
/** How many canvas pixels to a screen pixel each way: Firefox gives WebGL no smoothed edges, the outline came out stepped. */
const SUPER = 2;

/** The dome's height (share of --depth) at a radius (share of the pin's). */
export function domeHeight(r: number): number {
  if (r <= FLAT) return 1 + CROWN * (1 - (r / FLAT) ** 2);
  const c = Math.min(1, (r - FLAT) / (1 - FLAT));
  return Math.sqrt(1 - c * c);
}

/** The rings' radii of the big pin's dome in Pin.tsx (DOME_FINE): how many stood over each spot. */
const RING_RADII = [...Array.from({ length: 14 }, (_, i) => FLAT + (1 - FLAT) * Math.cos(((i + 1) / 14) * (Math.PI / 2))), 0.6, 0.46, 0.32, 0.18];

const VERT = `
attribute vec3 aPos;
attribute vec2 aUv;
uniform mat4 uM;
uniform vec2 uHalf;
uniform float uP;
uniform float uShrink;
uniform mat3 uR;
varying vec2 vUv;
varying float vT;
varying vec3 vN;
void main() {
  // shrunk back by as much as the perspective enlarges it at its height (the rings' scale in Pin.tsx)
  vec4 p = uM * vec4(aPos.xy * (1.0 - uShrink * aPos.z), aPos.z, 1.0);
  p /= p.w;
  float w = (uP - p.z) / uP;
  gl_Position = vec4(p.x / uHalf.x, -p.y / uHalf.y, (-p.z / (uP * 0.25)) * w, w);
  vUv = aUv;
  vT = aPos.z / ${(1 + CROWN).toFixed(2)};
  // the dome's normal where it is (its slope in the pin's units: the height is ${DEPTH} of the diameter), turned as the pin
  float r = length(aPos.xy);
  float c = clamp((r - ${FLAT.toFixed(2)}) / ${(1 - FLAT).toFixed(2)}, 0.0, 0.999);
  float dh = r <= ${FLAT.toFixed(2)} ? -${CROWN.toFixed(2)} * 2.0 * r / ${(FLAT * FLAT).toFixed(4)} : -c / sqrt(1.0 - c * c) / ${(1 - FLAT).toFixed(2)};
  float k = max(dh * ${(DEPTH * 2).toFixed(2)}, -8.0);
  vN = normalize(uR * normalize(vec3(r > 0.0 ? -k * aPos.xy / r : vec2(0.0), 1.0)));
}`;
const FRAG = `
#define RINGS ${RING_RADII.length}
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform sampler2D uTex;
uniform sampler2D uTex2;
uniform vec4 uInk;
uniform float uUseTex;
uniform float uFin;
uniform vec2 uHoloC;
uniform float uHoloDeg;
uniform vec2 uRisoOff;
uniform vec2 uVelC;
uniform float uVelR;
uniform float uVelA;
uniform float uRings[RINGS];
uniform float uTime;
varying vec2 vUv;
varying float vT;
varying vec3 vN;
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec2 h22(vec2 p) { float n = h21(p); return vec2(n, h21(p + n + 17.0)); }
// the nearest of scattered points: its distance and two numbers of its own
vec3 flake(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float d1 = 8.0;
  vec2 id = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 q = g + h22(i + g) * 0.85 - f;
    float d = dot(q, q);
    if (d < d1) { d1 = d; id = i + g; }
  }
  return vec3(sqrt(d1), h21(id), h21(id + 3.1));
}
vec3 unpre(vec4 c) { return c.a > 0.0 ? c.rgb / c.a : vec3(0.0); }
vec3 hue(float f) {
  // the film's colours round the cone (badges.css: #ff6fae #ffe36f #6fffc3 #6fb4ff #c46fff)
  vec3 c0 = vec3(1.0, 0.435, 0.682);
  vec3 c1 = vec3(1.0, 0.890, 0.435);
  vec3 c2 = vec3(0.435, 1.0, 0.765);
  vec3 c3 = vec3(0.435, 0.706, 1.0);
  vec3 c4 = vec3(0.769, 0.435, 1.0);
  float x = f * 5.0;
  if (x < 1.0) return mix(c0, c1, x);
  if (x < 2.0) return mix(c1, c2, x - 1.0);
  if (x < 3.0) return mix(c2, c3, x - 2.0);
  if (x < 4.0) return mix(c3, c4, x - 3.0);
  return mix(c4, c0, x - 4.0);
}
vec3 overlay(vec3 b, vec3 s) {
  return vec3(
    b.r <= 0.5 ? 2.0 * b.r * s.r : 1.0 - 2.0 * (1.0 - b.r) * (1.0 - s.r),
    b.g <= 0.5 ? 2.0 * b.g * s.g : 1.0 - 2.0 * (1.0 - b.g) * (1.0 - s.g),
    b.b <= 0.5 ? 2.0 * b.b * s.b : 1.0 - 2.0 * (1.0 - b.b) * (1.0 - s.b));
}
// one layer of the finish blended over the picture (CSS compositing, the picture may be see-through)
vec4 over(vec4 p, vec3 cs, float as, vec3 b) {
  return vec4(as * (1.0 - p.a) * cs + as * p.a * b + (1.0 - as) * p.rgb, as + p.a * (1.0 - as));
}
void main() {
  if (uUseTex < 0.5) { gl_FragColor = uInk; return; }
  vec4 t = texture2D(uTex, vUv);
  vec3 c = unpre(t);
  vec4 o = t;
  if (uFin > 0.5 && uFin < 1.5) {
    // holo: a cone of colours (its turn by the pin's and the dome's height there) and a soft white ellipse over it, laid on by overlay at 0.45
    vec2 d = vUv - uHoloC;
    float ang = degrees(atan(d.x, -d.y));
    float f = fract((ang - uHoloDeg - vT * 140.0) / 360.0);
    float fa = 136.0 / 255.0;
    float q = length(vec2(d.x / 0.3, d.y / 0.7));
    float wa = 0.55 * clamp(1.0 - q / 0.7, 0.0, 1.0);
    float la = wa + fa * (1.0 - wa);
    vec3 lc = (vec3(1.0) * wa + hue(f) * fa * (1.0 - wa)) / max(la, 0.0001);
    o = over(t, lc, la * 0.45, overlay(c, lc));
  } else if (uFin > 1.5 && uFin < 2.5) {
    // riso: the tinted second pass, a little off, multiplied at 0.5 (the grain is in the picture already)
    vec2 u2 = vUv - uRisoOff;
    if (u2.x >= 0.0 && u2.y >= 0.0 && u2.x <= 1.0 && u2.y <= 1.0) {
      vec4 r = texture2D(uTex2, u2);
      vec3 cs = unpre(r);
      o = over(t, cs, 0.5 * r.a, c * cs);
    }
  } else if (uFin > 3.5) {
    // glitter: a flake per cell, each tipped its own way off the dome, flashing when it turns the lamp
    // to the eye (a fixed lamp up left) and breathing a little on its own; gold, silver, pink, violet
    vec3 v = flake((vUv - 0.5) * 84.0);
    vec3 ng = normalize(normalize(vN) + vec3(v.y - 0.5, v.z - 0.5, 0.0) * 1.3);
    float g = pow(max(dot(reflect(vec3(0.0, 0.0, -1.0), ng), normalize(vec3(-0.45, -0.6, 1.0))), 0.0), 50.0);
    float tw = 0.55 + 0.45 * sin(uTime * 2.2 + v.y * 60.0);
    vec3 fc = v.z < 0.35 ? vec3(1.0, 0.83, 0.45) : v.z < 0.65 ? vec3(0.92, 0.96, 1.0) : v.z < 0.85 ? vec3(1.0, 0.6, 0.85) : vec3(0.75, 0.62, 1.0);
    float pt = smoothstep(0.42, 0.18, v.x);
    vec3 cg = min(c * 0.92 + fc * c * 0.14 + fc * g * pt * 2.4 * tw, vec3(1.0));
    o = vec4(cg * t.a, t.a);
  } else if (uFin > 2.5) {
    // velvet: a pale sheen round the edge, stronger as the pin leans
    float g = length(vUv - uVelC) / uVelR;
    float a = g < 0.58 ? 0.0 : g < 0.76 ? mix(0.0, 0.18, (g - 0.58) / 0.18) : mix(0.18, 0.55, (g - 0.76) / 0.24);
    vec3 sh = vec3(1.0, 0.980, 0.957);
    o = over(t, sh, clamp(a, 0.0, 1.0) * uVelA, sh);
  }
  // the rings stood one over another, each with the picture and its finish: where these are
  // see-through they built up (a see-through holo pin was all rainbow), so as many layers as stood here
  float r = length(vUv - 0.5) * 2.0;
  float n = 1.0;
  for (int i = 0; i < RINGS; i++) n += uRings[i] > r ? 1.0 : 0.0;
  float a = 1.0 - pow(1.0 - clamp(o.a, 0.0, 1.0), n);
  gl_FragColor = vec4(o.a > 0.0 ? o.rgb / o.a * a : vec3(0.0), a);
}`;

/** The front's mesh, in units of the pin's radius (z in units of the depth): rings of points round the centre. */
function domeMesh() {
  const SEG = 160;
  // radii: the crown by radius, the rolled edge by its angle (it is upright at the very edge)
  const radii: number[] = [];
  for (let i = 0; i <= 24; i++) radii.push((i / 24) * FLAT);
  for (let i = 1; i <= 48; i++) radii.push(FLAT + (1 - FLAT) * Math.sin((i / 48) * (Math.PI / 2)));
  const pos: number[] = [];
  const uv: number[] = [];
  for (const r of radii) {
    for (let s = 0; s <= SEG; s++) {
      const a = (s / SEG) * Math.PI * 2;
      pos.push(r * Math.cos(a), r * Math.sin(a), domeHeight(r));
      // not the picture's very last pixels: they are part see-through after scaling
      const t = Math.min(r, 0.996);
      uv.push(0.5 + 0.5 * t * Math.cos(a), 0.5 + 0.5 * t * Math.sin(a));
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < radii.length - 1; i++) {
    for (let s = 0; s < SEG; s++) {
      const a = i * (SEG + 1) + s;
      const b = a + SEG + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  return { pos, uv, idx };
}
let MESH: ReturnType<typeof domeMesh> | null = null;

const grainMatte =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='64' height='64'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='1.3' numOctaves='2' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 .5 0 0 0 0 .45 0 0 0 0 .4 0 0 0 .45 0'/%3E%3C/filter%3E%3Crect width='64' height='64' filter='url(%23n)'/%3E%3C/svg%3E";
const grainRiso =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='90' height='90'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.55' numOctaves='1' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 1 0 0 0 0 .55 0 0 0 0 .75 0 0 0 1.4 -.55'/%3E%3C/filter%3E%3Crect width='90' height='90' filter='url(%23n)'/%3E%3C/svg%3E";
const images = new Map<string, Promise<HTMLImageElement>>();
function load(src: string): Promise<HTMLImageElement> {
  let p = images.get(src);
  if (!p) {
    const img = new Image();
    img.src = src;
    p = img.decode().then(() => img);
    images.set(src, p);
    p.catch(() => images.delete(src));
  }
  return p;
}

const num = (v: string) => parseFloat(v) || 0;
const FIN: Record<string, number> = { holo: 1, riso: 2, velvet: 3, glitter: 4 };

/** The picture as object-fit: cover lays it, with a CSS filter. */
function cover(g: CanvasRenderingContext2D, T: number, pic: HTMLImageElement, filter: string) {
  const k = T / Math.min(pic.naturalWidth, pic.naturalHeight);
  const w = pic.naturalWidth * k;
  const h = pic.naturalHeight * k;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.filter = filter;
  g.drawImage(pic, (T - w) / 2, (T - h) / 2, w, h);
  g.filter = 'none';
}

/** What of the finish doesn't move: the picture's filter and the grain over it (badges.css). */
function paintFace(c: HTMLCanvasElement, s: number, fin: string, pic: HTMLImageElement, grain: HTMLImageElement | null) {
  const T = c.width;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, T, T);
  cover(g, T, pic, fin === 'matte' ? 'saturate(0.82) contrast(0.94)' : fin === 'riso' ? 'contrast(1.08) saturate(1.15)' : fin === 'velvet' ? 'saturate(0.85) brightness(0.97)' : 'none');
  if ((fin === 'matte' || fin === 'riso') && grain) {
    // the grain's tile drawn anew at this size (an SVG stays sharp), not its small picture stretched: that came out in blocks
    const tile = document.createElement('canvas');
    tile.width = tile.height = Math.max(1, Math.round(grain.naturalWidth * (T / s)));
    tile.getContext('2d')!.drawImage(grain, 0, 0, tile.width, tile.height);
    const pat = g.createPattern(tile, 'repeat');
    if (pat) {
      g.globalCompositeOperation = 'multiply';
      g.globalAlpha = fin === 'matte' ? 0.5 : 0.55;
      g.fillStyle = pat;
      g.fillRect(0, 0, T, T);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
    }
  }
}

function compile(gl: WebGLRenderingContext) {
  const sh = (type: number, src: string) => {
    const x = gl.createShader(type)!;
    gl.shaderSource(x, src);
    gl.compileShader(x);
    if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x) ?? 'shader');
    return x;
  };
  const p = gl.createProgram()!;
  gl.attachShader(p, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

/** Parses a computed transform ("none", matrix(...), matrix3d(...)) to a column-major 4x4. */
function matrixOf(t: string): Float32Array {
  const m = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  const n = t.match(/-?[\d.]+(?:e-?\d+)?/g)?.map(Number) ?? [];
  if (t.startsWith('matrix3d') && n.length >= 17) m.set(n.slice(1, 17));
  else if (t.startsWith('matrix(') && n.length >= 6) {
    m[0] = n[0]!;
    m[1] = n[1]!;
    m[4] = n[2]!;
    m[5] = n[3]!;
    m[12] = n[4]!;
    m[13] = n[5]!;
  }
  return m;
}

/** M times a scale (x, y, z) and a lift along z. */
function scaled(M: Float32Array, sx: number, sy: number, sz: number, tz: number): Float32Array {
  const k = [sx, 0, 0, 0, 0, sy, 0, 0, 0, 0, sz, 0, 0, 0, tz, 1];
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) out[c * 4 + r] = M[r]! * k[c * 4]! + M[4 + r]! * k[c * 4 + 1]! + M[8 + r]! * k[c * 4 + 2]! + M[12 + r]! * k[c * 4 + 3]!;
  return out;
}

/**
 * Draws the pin into its canvas (in .bpin-body, under .bpin-tilt) while `on`. True once the first
 * frame is drawn: then Pin.tsx leaves out the rings, the face and the ink disc. False where WebGL
 * is missing or fails: the rings stay.
 */
export function usePinGL(pinRef: RefObject<HTMLElement | null>, canvasRef: RefObject<HTMLCanvasElement | null>, on: boolean, src: string | undefined, fin: string): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const pin = pinRef.current;
    const canvas = canvasRef.current;
    if (!on || !src || !pin || !canvas) return;
    const tilt = pin.querySelector<HTMLElement>('.bpin-tilt');
    const gl = canvas.getContext('webgl', { antialias: true, premultipliedAlpha: true, alpha: true });
    if (!tilt || !gl || gl.isContextLost()) return;
    let alive = true;
    let raf = 0;
    let prog: WebGLProgram;
    try {
      prog = compile(gl);
    } catch {
      return;
    }
    MESH ??= domeMesh();
    const mesh = MESH;
    const buf = (data: number[] | Uint16Array, target: number = gl.ARRAY_BUFFER) => {
      const b = gl.createBuffer();
      gl.bindBuffer(target, b);
      gl.bufferData(target, target === gl.ARRAY_BUFFER ? new Float32Array(data as number[]) : (data as Uint16Array), gl.STATIC_DRAW);
      return b;
    };
    const pos = buf(mesh.pos);
    const uv = buf(mesh.uv);
    const idx = buf(new Uint16Array(mesh.idx), gl.ELEMENT_ARRAY_BUFFER);
    const INK_SEG = 160;
    const inkPos = buf([0, 0, 0, ...Array.from({ length: INK_SEG + 1 }, (_, i) => [Math.cos((i / INK_SEG) * Math.PI * 2), Math.sin((i / INK_SEG) * Math.PI * 2), 0]).flat()]);
    const inkUv = buf(new Array((INK_SEG + 2) * 2).fill(0));
    const aPos = gl.getAttribLocation(prog, 'aPos');
    const aUv = gl.getAttribLocation(prog, 'aUv');
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const U = {
      M: u('uM'),
      half: u('uHalf'),
      P: u('uP'),
      ink: u('uInk'),
      useTex: u('uUseTex'),
      shrink: u('uShrink'),
      tex: u('uTex'),
      tex2: u('uTex2'),
      fin: u('uFin'),
      holoC: u('uHoloC'),
      holoDeg: u('uHoloDeg'),
      risoOff: u('uRisoOff'),
      velC: u('uVelC'),
      velR: u('uVelR'),
      velA: u('uVelA'),
      rings: u('uRings'),
      R: u('uR'),
      time: u('uTime'),
    };
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    const upload = (t: WebGLTexture | null, c: HTMLCanvasElement) => {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    };
    const tex = gl.createTexture();
    const tex2 = gl.createTexture();
    let pic: HTMLImageElement | null = null;
    let grain: HTMLImageElement | null = null;
    let lastKey = '';
    let lastFace = '';
    let visible = true;
    const io = new IntersectionObserver((e) => {
      visible = e.some((x) => x.isIntersecting);
      if (visible) loop();
    });
    io.observe(canvas);

    const draw = () => {
      if (!pic) return;
      const s = pin.offsetWidth;
      if (!s) return;
      const dpr = window.devicePixelRatio || 1;
      const bw = canvas.clientWidth;
      const bh = canvas.clientHeight;
      const W = Math.round(bw * dpr * SUPER);
      const H = Math.round(bh * dpr * SUPER);
      const ps = getComputedStyle(pin);
      const v = { rx: num(ps.getPropertyValue('--rx')), ry: num(ps.getPropertyValue('--ry')), tx: num(ps.getPropertyValue('--tx')), ty: num(ps.getPropertyValue('--ty')), lean: num(ps.getPropertyValue('--lean')) };
      const m = getComputedStyle(tilt).transform;
      const faceKey = `${s}|${dpr}`;
      // glitter breathes on its own: drawn every frame
      const key = `${faceKey}|${m}|${W}x${H}|${v.rx}|${v.ry}|${v.tx}|${v.ty}|${v.lean}${fin === 'glitter' ? `|${performance.now()}` : ''}`;
      if (key === lastKey) return;
      lastKey = key;
      if (canvas.width !== W || canvas.height !== H) {
        canvas.width = W;
        canvas.height = H;
      }
      if (faceKey !== lastFace) {
        lastFace = faceKey;
        // as fine as the canvas (twice the screen), each picture pixel scaled down well: a small one came out pixelated
        // a power of two, for the smaller copies a turned (squeezed) part reads from instead of skipping pixels
        const T = 2 ** Math.ceil(Math.log2(Math.max(64, Math.min(2048, Math.round(s * dpr * SUPER)))));
        const face = document.createElement('canvas');
        face.width = face.height = T;
        paintFace(face, s, fin, pic, grain);
        upload(tex, face);
        if (fin === 'riso') {
          // the second pass, tinted (badges.css .bpin-riso); laid on a little off in the shader
          const c2 = document.createElement('canvas');
          c2.width = c2.height = T;
          cover(c2.getContext('2d')!, T, pic, 'sepia(1) hue-rotate(290deg) saturate(4) brightness(1.05)');
          upload(tex2, c2);
        }
      }
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 0);
      gl.clearDepth(1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      // a see-through bit of the picture shows the ink disc behind it, as on the rings (not the page)
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.useProgram(prog);
      const P = s * EYE;
      const R = s / 2;
      gl.uniform2f(U.half, bw / 2, bh / 2);
      gl.uniform1f(U.P, P);
      const M = matrixOf(m);
      const bind = (b: WebGLBuffer | null, loc: number, n: number) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
      };
      // the outline: an ink disc a little larger, just behind the face
      const inkR = R + s * 0.024 + 0.6;
      gl.uniformMatrix4fv(U.M, false, scaled(M, inkR, inkR, 1, -0.25));
      gl.uniform1f(U.useTex, 0);
      gl.uniform1f(U.shrink, 0);
      gl.uniform4f(U.ink, 0x2c / 255, 0x2a / 255, 0x27 / 255, 1);
      bind(inkPos, aPos, 3);
      bind(inkUv, aUv, 2);
      gl.drawArrays(gl.TRIANGLE_FAN, 0, INK_SEG + 2);
      // the dome, with the moving part of its finish (badges.css; tx/ty in px, as there)
      gl.uniformMatrix4fv(U.M, false, scaled(M, R, R, s * DEPTH, 0));
      gl.uniform1f(U.useTex, 1);
      gl.uniform1f(U.shrink, DEPTH / EYE);
      gl.uniform1f(U.fin, FIN[fin] ?? 0);
      gl.uniform2f(U.holoC, 0.34 + (v.tx * 4) / s, 0.28 + (v.ty * 4) / s);
      gl.uniform1f(U.holoDeg, v.ry * 8 - v.rx * 6);
      gl.uniform2f(U.risoOff, (v.tx * 3 + s * 0.012) / s, (v.ty * 3 - s * 0.008) / s);
      const vx = 0.5 - (v.tx * 6) / s;
      const vy = 0.5 - (v.ty * 6) / s;
      gl.uniform2f(U.velC, vx, vy);
      gl.uniform1f(U.velR, Math.max(Math.hypot(vx, vy), Math.hypot(1 - vx, vy), Math.hypot(vx, 1 - vy), Math.hypot(1 - vx, 1 - vy)));
      gl.uniform1f(U.velA, 0.25 + v.lean * 0.75);
      gl.uniform1fv(U.rings, RING_RADII);
      // the turn alone (the matrix's axes without their scale), for the glitter's flakes
      const ax = (i: number) => Math.hypot(M[i]!, M[i + 1]!, M[i + 2]!) || 1;
      const [a0, a1, a2] = [ax(0), ax(4), ax(8)];
      gl.uniformMatrix3fv(U.R, false, [M[0]! / a0, M[1]! / a0, M[2]! / a0, M[4]! / a1, M[5]! / a1, M[6]! / a1, M[8]! / a2, M[9]! / a2, M[10]! / a2]);
      gl.uniform1f(U.time, performance.now() / 1000);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, tex2);
      gl.uniform1i(U.tex2, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(U.tex, 0);
      bind(pos, aPos, 3);
      bind(uv, aUv, 2);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, idx);
      gl.drawElements(gl.TRIANGLES, mesh.idx.length, gl.UNSIGNED_SHORT, 0);
      if (alive) setReady(true);
    };
    const loop = () => {
      cancelAnimationFrame(raf);
      if (!alive || !visible) return;
      draw();
      raf = requestAnimationFrame(loop);
    };
    void Promise.all([load(src), fin === 'matte' ? load(grainMatte) : fin === 'riso' ? load(grainRiso) : Promise.resolve(null)])
      .then(([p, gr]) => {
        if (!alive) return;
        pic = p;
        grain = gr;
        loop();
      })
      .catch(() => undefined);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      io.disconnect();
      setReady(false);
      // freed once its canvas is gone (not on a re-run over the same canvas: StrictMode runs effects twice)
      setTimeout(() => !canvas.isConnected && gl.getExtension('WEBGL_lose_context')?.loseContext(), 0);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs are stable
  }, [on, src, fin]);
  return ready;
}
