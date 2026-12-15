import type { CSSProperties } from 'react';
import type { ProfileData } from '../../model/profile';
import type { LookParts } from '../../model/look';

type Background = ProfileData['background'];
type Colors = ProfileData['colors'];

/** Ready-made looks: a background and colours that read well together. */
export const PALETTES: readonly { id: string; name: { ru: string; en: string }; background: Partial<Background>; colors: Colors }[] = [
  { id: 'light', name: { ru: 'Светлая', en: 'Light' }, background: { kind: 'none' }, colors: { text: null, accent: null, panel: null, panelOpacity: 0.82 } },
  { id: 'night', name: { ru: 'Ночь', en: 'Night' }, background: { kind: 'gradient', color: '#1b1d33', color2: '#3a2f5c', angle: 160 }, colors: { text: '#ecebff', accent: '#9aa6ff', panel: '#23253f', panelOpacity: 0.72 } },
  { id: 'sakura', name: { ru: 'Сакура', en: 'Sakura' }, background: { kind: 'gradient', color: '#fde7ef', color2: '#f6c6d8', angle: 150 }, colors: { text: '#4a2233', accent: '#d45a86', panel: '#fff6f9', panelOpacity: 0.8 } },
  { id: 'mint', name: { ru: 'Мята', en: 'Mint' }, background: { kind: 'gradient', color: '#e3f6ee', color2: '#bfe8d8', angle: 170 }, colors: { text: '#1f3b31', accent: '#2f9e76', panel: '#f5fcf9', panelOpacity: 0.8 } },
  { id: 'terminal', name: { ru: 'Терминал', en: 'Terminal' }, background: { kind: 'color', color: '#0b0f0c' }, colors: { text: '#b6f5c1', accent: '#4ee06b', panel: '#111a13', panelOpacity: 0.9 } },
  { id: 'sand', name: { ru: 'Песок', en: 'Sand' }, background: { kind: 'gradient', color: '#f7ecd9', color2: '#e9d2ad', angle: 180 }, colors: { text: '#3d2f1d', accent: '#b9793c', panel: '#fffaf1', panelOpacity: 0.78 } },
  { id: 'ocean', name: { ru: 'Океан', en: 'Ocean' }, background: { kind: 'gradient', color: '#0f3b57', color2: '#1f7a8c', angle: 200 }, colors: { text: '#e7f7fb', accent: '#7fdcf0', panel: '#123247', panelOpacity: 0.7 } },
  { id: 'grape', name: { ru: 'Виноград', en: 'Grape' }, background: { kind: 'gradient', color: '#efe6ff', color2: '#cdb7f5', angle: 140 }, colors: { text: '#2e1f4d', accent: '#7a4fd1', panel: '#faf7ff', panelOpacity: 0.8 } },
  { id: 'ember', name: { ru: 'Угли', en: 'Embers' }, background: { kind: 'gradient', color: '#2a1410', color2: '#6b2a17', angle: 170 }, colors: { text: '#ffe9dc', accent: '#ff8a4c', panel: '#2f1813', panelOpacity: 0.74 } },
];

/** True when a look still wears this palette: its background and colours as the palette set them. */
export function paletteOn(look: LookParts, p: (typeof PALETTES)[number]): boolean {
  const bg = look.background as Record<string, unknown>;
  const sameBg = Object.entries(p.background).every(([k, v]) => bg[k] === v);
  const c = look.colors;
  return sameBg && c.text === p.colors.text && c.accent === p.colors.accent && c.panel === p.colors.panel && c.panelOpacity === p.colors.panelOpacity;
}

/** The game's own colours, for what a profile leaves unset. */
const BASE = { text: '#2c2a27', accent: '#2c2a27', panel: '#ffffff', bg: '#f4f3f0' };

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const toHex = (c: readonly number[]) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');

function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1…21. */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Roughly what is behind the text: the panel over the background's middle colour. */
export function effectiveSurface(p: LookParts): string {
  const bg = p.background;
  const under = bg.kind === 'color' ? bg.color : bg.kind === 'gradient' ? toHex(rgb(bg.color).map((v, i) => (v + rgb(bg.color2)[i]!) / 2)) : bg.kind === 'image' ? toHex([128 * (1 - bg.dim), 128 * (1 - bg.dim), 128 * (1 - bg.dim)]) : BASE.bg;
  const panel = rgb(p.colors.panel ?? BASE.panel);
  const o = p.colors.panelOpacity;
  return toHex(panel.map((v, i) => v * o + rgb(under)[i]! * (1 - o)));
}

/** True when the text would be hard to read on its panels. */
export function hardToRead(p: LookParts): boolean {
  return contrast(p.colors.text ?? BASE.text, effectiveSurface(p)) < 3.5;
}

/** The profile's colours as CSS variables on its window. */
export function themeVars(p: LookParts): CSSProperties {
  const c = p.colors;
  const [r, g, b] = rgb(c.panel ?? BASE.panel);
  return {
    ['--pf-text' as string]: c.text ?? BASE.text,
    ['--pf-accent' as string]: c.accent ?? BASE.accent,
    ['--pf-panel' as string]: `rgba(${r}, ${g}, ${b}, ${c.panelOpacity})`,
  };
}

/**
 * What the drawn panels' outline is cut from (surfaces.ts reads it off the root): corners, line width
 * and shadow, as `radius/line/shadow`, and `/pixel` for a pixel one. A change of it cuts them again.
 */
export function panelShape(p: ProfileData['panels']): string {
  // «Пиксельные»: cells as big as the line (4 px at least), cut on a pixel grid; «Рамка»: a thick pen line.
  if (p.style === 'pixel2') return `0/${Math.max(p.borderWidth, 4)}/${p.shadow}/pixel`;
  if (p.style === 'outline2') return `${p.radius}/${Math.max(p.borderWidth, 3)}/${p.shadow}`;
  return `${p.radius}/${p.borderWidth}/${p.shadow}`;
}

/** The panels' look as CSS variables (the style itself is a data attribute on the page). */
export function panelVars(p: ProfileData['panels'], imageUrl: string | null): CSSProperties {
  const out: Record<string, string> = {
    '--pf-radius': `${p.radius}px`,
    '--pf-border-w': `${p.borderWidth}px`,
    '--pf-shadow': p.shadow === 'soft' ? '0 12px 32px rgba(0, 0, 0, 0.2)' : p.shadow === 'hard' ? `6px 6px 0 ${p.borderColor ?? 'rgba(0, 0, 0, 0.55)'}` : '0 0 transparent',
    // The drawn style keeps only a soft shadow as a box-shadow: blurred that far, the box under the drawn
    // outline does not show. Its hard one is a copy of the drawn plate (surfaces.ts panelMasks).
    '--pf-soft-shadow': p.shadow === 'soft' ? '0 12px 32px rgba(0, 0, 0, 0.2)' : '0 0 transparent',
  };
  if (p.borderColor) out['--pf-border-c'] = p.borderColor;
  if (p.image.asset && imageUrl) {
    out['--pf-img'] = `url("${imageUrl}")`;
    out['--pf-img-slice'] = `${p.image.slice}${p.image.fill ? ' fill' : ''}`;
    out['--pf-img-w'] = `${p.image.width}px`;
    out['--pf-img-repeat'] = p.image.repeat;
    out['--pf-img-render'] = p.image.pixelated ? 'pixelated' : 'auto';
  }
  return out;
}

/** The background layer's style; the picture's blob: URL comes from the caller. */
export function backgroundStyle(bg: Background, imageUrl: string | null): CSSProperties | null {
  if (bg.kind === 'color') return { background: bg.color };
  if (bg.kind === 'gradient') return { background: `linear-gradient(${bg.angle}deg, ${bg.color}, ${bg.color2})` };
  if (bg.kind === 'image' && imageUrl) {
    return {
      backgroundImage: `url("${imageUrl}")`,
      backgroundSize: bg.fit === 'tile' ? 'auto' : 'cover',
      backgroundRepeat: bg.fit === 'tile' ? 'repeat' : 'no-repeat',
      backgroundPosition: 'center',
      imageRendering: bg.pixelated ? 'pixelated' : undefined,
      filter: bg.blur ? `blur(${bg.blur}px)` : undefined,
      // A blurred edge would show the window through; grow past it.
      inset: bg.blur ? -bg.blur * 2 : 0,
    };
  }
  return null;
}
