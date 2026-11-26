/**
 * The contrast test of the HUD's bare words (the ones with no plate under them: «Музыка», the emote
 * button, the chat opener, the room's name line, «В сабспейсе»). Each one looks at the picture that is
 * really behind it, the room with its vignette, and turns paper-coloured (data-tone="dark") when the ink
 * would not read on it. Called by the Engine right after it has drawn a frame, while the canvas can still
 * be read without preserveDrawingBuffer.
 */

const TARGETS = ".hud-tl > .tiny, .hud-tr > .tiny, .hud-br .btn-ghost:not(.menu-pop *), .chat-open";

/** The picture is read this small: a mean over a few pixels is all the test needs. */
const W = 192;
const H = 108;
/** Relative luminance (WCAG) where ink and paper read equally well; two thresholds so it never blinks. */
const TO_PAPER_BELOW = 0.19;
const TO_INK_ABOVE = 0.25;
/** How often the test runs (ms). */
const EVERY_MS = 160;

let probe: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
let last = 0;

const lin = (c: number): number => {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};

/** The Engine's vignette (see VignetteOverlay): how much of the colour is left at `e` screen heights from the middle. */
function vignetteKeep(v: number, e: number): number {
  const t = Math.min(1, Math.max(0, (1.25 * e - 0.25) / 0.7));
  const smooth = t * t * (3 - 2 * t);
  return Math.pow(1 - v * smooth, 1 / 2.2);
}

/**
 * The picture read the cheap way: the GPU shrinks the frame to W×H itself (a blit), copies those
 * few pixels into a buffer of its own and says when it is done (a fence); the CPU takes them a
 * frame or two later. Drawing the WebGL canvas into a 2D one instead made the browser wait for the
 * whole frame, full size, six times a second — a hitch on weak graphics cards.
 */
interface GpuProbe {
  gl: WebGL2RenderingContext;
  fbo: WebGLFramebuffer;
  pbo: WebGLBuffer;
  sync: WebGLSync | null;
  pixels: Uint8Array;
}

/** Per context (each room has its own renderer); null: this one can't, the 2D way is used. */
const probes = new WeakMap<WebGL2RenderingContext, GpuProbe | null>();

function gpuProbe(gl: WebGL2RenderingContext): GpuProbe | null {
  const known = probes.get(gl);
  if (known !== undefined) return known;
  const made = makeProbe(gl);
  probes.set(gl, made);
  return made;
}

function makeProbe(gl: WebGL2RenderingContext): GpuProbe | null {
  try {
    const fbo = gl.createFramebuffer();
    const rb = gl.createRenderbuffer();
    const pbo = gl.createBuffer();
    if (!fbo || !rb || !pbo) return null;
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, pbo);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, W * H * 4, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindRenderbuffer(gl.RENDERBUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return ok ? { gl, fbo, pbo, sync: null, pixels: new Uint8Array(W * H * 4) } : null;
  } catch {
    return null;
  }
}

/** Asks the GPU for a small copy of the frame just drawn (to the screen). */
function requestFrame(p: GpuProbe): void {
  const { gl } = p;
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.fbo);
  gl.blitFramebuffer(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.LINEAR);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, p.fbo);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, p.pbo);
  gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, 0);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  p.sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
}

/** The small copy once the GPU has it ready (rows top first), else null: not yet. */
function takeFrame(p: GpuProbe): Uint8Array | null {
  const { gl } = p;
  if (!p.sync) return null;
  const status = gl.clientWaitSync(p.sync, 0, 0);
  if (status === gl.TIMEOUT_EXPIRED) return null;
  gl.deleteSync(p.sync);
  p.sync = null;
  if (status === gl.WAIT_FAILED) return null;
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, p.pbo);
  gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, p.pixels);
  gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
  // readPixels gives the bottom row first; the words are placed from the top.
  const out = new Uint8Array(W * H * 4);
  const row = W * 4;
  for (let y = 0; y < H; y++) out.set(p.pixels.subarray((H - 1 - y) * row, (H - y) * row), y * row);
  return out;
}

/**
 * Called by the Engine right after each frame is drawn. With WebGL2 the frame is read without a
 * stall (see GpuProbe); without it, as before, through a 2D canvas.
 */
export function sampleHudTone(canvas: HTMLCanvasElement, vignette: number, renderer?: { getContext(): WebGLRenderingContext | WebGL2RenderingContext; resetState(): void }): void {
  const gl = renderer?.getContext();
  const p = gl && typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? gpuProbe(gl) : null;
  if (p && renderer) {
    if (p.sync) {
      const pixels = takeFrame(p);
      if (pixels) judge(canvas, vignette, (x0, y0, x1, y1) => region(pixels, x0, y0, x1, y1));
      return;
    }
    const now = performance.now();
    if (now - last < EVERY_MS) return;
    last = now;
    if (!document.querySelector(TARGETS)) return;
    try {
      requestFrame(p);
    } catch {
      probes.set(p.gl, null);
    }
    // three keeps its own idea of what is bound: it is told to forget it.
    renderer.resetState();
    return;
  }
  const now = performance.now();
  if (now - last < EVERY_MS) return;
  last = now;
  if (!document.querySelector(TARGETS)) return;
  if (!probe) {
    probe = document.createElement('canvas');
    probe.width = W;
    probe.height = H;
    ctx = probe.getContext('2d', { willReadFrequently: true });
  }
  if (!ctx) return;
  try {
    ctx.drawImage(canvas, 0, 0, W, H);
  } catch {
    return;
  }
  const c = ctx;
  judge(canvas, vignette, (x0, y0, x1, y1) => c.getImageData(x0, y0, x1 - x0, y1 - y0).data);
}

/** The pixels of a W×H picture (rows top first) inside a rectangle, as RGBA. */
function region(pixels: Uint8Array, x0: number, y0: number, x1: number, y1: number): Uint8Array {
  const w = x1 - x0;
  const out = new Uint8Array(w * (y1 - y0) * 4);
  for (let y = y0; y < y1; y++) out.set(pixels.subarray((y * W + x0) * 4, (y * W + x1) * 4), (y - y0) * w * 4);
  return out;
}

/** Turns each word ink or paper by the mean of the W×H picture under it (`read` gives a rectangle of it). */
function judge(canvas: HTMLCanvasElement, vignette: number, read: (x0: number, y0: number, x1: number, y1: number) => ArrayLike<number>): void {
  const els = document.querySelectorAll<HTMLElement>(TARGETS);
  if (!els.length) return;
  const cr = canvas.getBoundingClientRect();
  if (cr.width < 1 || cr.height < 1) return;
  // Words that stand together (the buttons at the bottom right) change colour only at once, by the mean
  // of what is under all of them; every other word decides for itself.
  const groups = new Map<string, { els: HTMLElement[]; sum: number }>();
  let alone = 0;
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const x0 = Math.max(0, Math.floor(((r.left - cr.left) / cr.width) * W));
    const x1 = Math.min(W, Math.max(x0 + 1, Math.ceil(((r.right - cr.left) / cr.width) * W)));
    const y0 = Math.max(0, Math.floor(((r.top - cr.top) / cr.height) * H));
    const y1 = Math.min(H, Math.max(y0 + 1, Math.ceil(((r.bottom - cr.top) / cr.height) * H)));
    if (x1 <= x0 || y1 <= y0) continue;
    const px = read(x0, y0, x1, y1);
    let sum = 0;
    const n = px.length / 4;
    for (let i = 0; i < px.length; i += 4) sum += 0.2126 * lin(px[i]!) + 0.7152 * lin(px[i + 1]!) + 0.0722 * lin(px[i + 2]!);
    let y = sum / n;
    const ex = (r.left + r.width / 2 - cr.left - cr.width / 2) / cr.height;
    const ey = (r.top + r.height / 2 - cr.top - cr.height / 2) / cr.height;
    y *= Math.pow(vignetteKeep(vignette, Math.hypot(ex, ey)), 2.2);
    const key = el.closest('.hud-br') ? 'br' : `alone${alone++}`;
    const g = groups.get(key) ?? { els: [], sum: 0 };
    g.els.push(el);
    g.sum += y;
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    const y = g.sum / g.els.length;
    const dark = g.els[0]!.dataset.tone === 'dark';
    if (dark ? y <= TO_INK_ABOVE : y >= TO_PAPER_BELOW) continue;
    for (const el of g.els) {
      if (dark) delete el.dataset.tone;
      else el.dataset.tone = 'dark';
    }
  }
}
