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

export function sampleHudTone(canvas: HTMLCanvasElement, vignette: number): void {
  const now = performance.now();
  if (now - last < EVERY_MS) return;
  last = now;
  const els = document.querySelectorAll<HTMLElement>(TARGETS);
  if (!els.length) return;
  if (!probe) {
    probe = document.createElement('canvas');
    probe.width = W;
    probe.height = H;
    ctx = probe.getContext('2d', { willReadFrequently: true });
  }
  if (!ctx) return;
  const cr = canvas.getBoundingClientRect();
  if (cr.width < 1 || cr.height < 1) return;
  try {
    ctx.drawImage(canvas, 0, 0, W, H);
  } catch {
    return;
  }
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
    const px = ctx.getImageData(x0, y0, x1 - x0, y1 - y0).data;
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
