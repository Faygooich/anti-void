import { useEffect, useMemo, useRef, useState } from 'react';
import { EMOTE_KEYS, isActionKey } from '../../../game/input/keybinds';
import { useI18n } from '../../../i18n';
import { EMOTE_NAMES } from '../../../model/emotes';
import type { EmoteId } from '../../../types/character';
import { penStroke } from '../../sketch/handDrawn';
import { isLoopEmote } from '../../../game/character/emoteTable';
import { GAP, layoutLabel, layoutTitle, mid, PLATE, R0, ringOf, TAG_H, TAG_SIZE, UNDERLINE_DROP, type Measure } from './emoteWheelLayout';

/** One sector: a key slot (0..9) and the emote on it. */
export type WheelSlot = { slot: number; id: EmoteId };

type Pt = [number, number];
const arc = (c: number, r: number, a0: number, a1: number): Pt[] => {
  const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / 6));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [c + r * Math.cos(a), c + r * Math.sin(a)];
  });
};
/** An arc round any centre (the pill's ends). */
const arcAt = (cx: number, cy: number, r: number, a0: number, a1: number): Pt[] =>
  Array.from({ length: 9 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / 8;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
const closed = (p: readonly Pt[]) => 'M' + p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L') + ' Z';

/** Text widths in the game's own fonts (a canvas), a rough guess where there is none. */
let ctx: CanvasRenderingContext2D | null | undefined;
function measurer(cssVar: '--font' | '--font-heading'): Measure {
  if (ctx === undefined) ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  const family = typeof document !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue(cssVar).trim() || 'sans-serif' : 'sans-serif';
  return (text, size) => {
    if (!ctx) return text.length * size * 0.6;
    ctx.font = `${size}px ${family}`;
    return ctx.measureText(text).width;
  };
}

/**
 * The emote wheel (variant A, the author's pick): a ring of sectors in the middle of the screen, one
 * per emote the Матия has on a key, a pencil stroke drawn under the pointed one's name (H4), that
 * name large in the centre. No shade over the room. A click (a tap) plays it and the wheel goes; a click past the ring, Esc or the wheel key
 * again closes it. The wheel key held and let go over a sector plays that one too.
 */
export function EmoteWheel({
  slots,
  keyOf,
  touch,
  className,
  onPick,
  onClose,
}: {
  slots: readonly WheelSlot[];
  keyOf: (slot: number) => string;
  touch: boolean;
  className: string;
  onPick: (id: EmoteId) => void;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const svg = useRef<SVGSVGElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const n = slots.length;
  const ring = ringOf(n);
  const { size: SIZE, c: C, r1: R1 } = ring;
  // Measured once the fonts are in (before, the fallback font's widths would be laid out).
  const [fontsIn, setFontsIn] = useState(() => typeof document === 'undefined' || document.fonts?.status === 'loaded');
  useEffect(() => {
    if (!fontsIn) void document.fonts?.ready.then(() => setFontsIn(true));
  }, [fontsIn]);

  /** Which sector is under a point of the screen, or null in the centre or past the ring. */
  const sectorAt = (x: number, y: number): number | null => {
    const box = svg.current?.getBoundingClientRect();
    if (!box || !n) return null;
    const scale = box.width / SIZE;
    const dx = (x - box.left) / scale - C;
    const dy = (y - box.top) / scale - C;
    const d = Math.hypot(dx, dy);
    if (d < PLATE || d > R1 + 40) return null;
    const step = (Math.PI * 2) / n;
    const a = Math.atan2(dy, dx) + Math.PI / 2 + step / 2;
    return Math.floor((((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / step) % n;
  };

  const shapes = useMemo(() => {
    const step = (Math.PI * 2) / Math.max(1, n);
    const measure = measurer('--font');
    return slots.map((s, i) => {
      const a = mid(i, n);
      const a0 = a - step / 2 + GAP;
      const a1 = a + step / 2 - GAP;
      const outline = [...arc(C, R1, a0, a1), ...arc(C, R0, a1, a0)];
      // The pen goes round once and stops a hair short of where it began, as a hand does.
      const pen = penStroke([...outline, outline[0]!, outline[1]!].slice(0, outline.length + 1), `wheel${i}of${n}`);
      const name = EMOTE_NAMES[s.id][lang];
      const loop = isLoopEmote(s.id);
      const label = layoutLabel(name, i, n, !touch, measure, loop ? t('emoteLoop') : undefined);
      // The «цикл» plate: a small pill drawn by hand, as the pills of the interface.
      let tag: string | null = null;
      if (label.tagW) {
        const r = TAG_H / 2;
        const x0 = label.x - label.tagW / 2 + r;
        const x1 = label.x + label.tagW / 2 - r;
        const cy = label.tagTop + r;
        const pill = [...arcAt(x0, cy, r, Math.PI / 2, Math.PI * 1.5), ...arcAt(x1, cy, r, -Math.PI / 2, Math.PI / 2)];
        tag = penStroke([...pill, pill[0]!, pill[1]!], `wheelTag${i}`);
      }
      // The pencil stroke under the name: a little wider than it, dipping and rising as a hand draws it.
      const y = label.y + label.step * (label.lines.length - 1) + UNDERLINE_DROP;
      const w = label.width / 2 + 4;
      const under = penStroke(
        [
          [label.x - w, y - 0.5],
          [label.x - w * 0.3, y + 1.5],
          [label.x + w * 0.4, y + 0.5],
          [label.x + w + 3, y - 2],
        ],
        `wheelUnder${i}`,
      );
      return { id: s.id, slot: s.slot, name, label, fill: closed(outline), pen, under, tag };
    });
    // fontsIn: measured again once the fonts are in
  }, [slots, n, lang, touch, fontsIn, C, R1, t]); // eslint-disable-line react-hooks/exhaustive-deps

  // Esc and a played key close it (the key plays the emote itself, in the game).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (EMOTE_KEYS.some((k) => isActionKey(e, k))) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // Let go of the wheel key over a sector (held, not tapped): that emote.
  const hoverRef = useRef(hover);
  hoverRef.current = hover;
  useEffect(() => {
    const opened = performance.now();
    const onUp = (e: KeyboardEvent) => {
      if (!isActionKey(e, 'emoteWheel') || performance.now() - opened < 350) return;
      const h = hoverRef.current;
      if (h !== null && shapes[h]) onPick(shapes[h].id);
    };
    window.addEventListener('keyup', onUp);
    return () => window.removeEventListener('keyup', onUp);
  }, [shapes, onPick]);

  const pointed = hover !== null ? shapes[hover] : undefined;
  const title = useMemo(() => (pointed ? layoutTitle(ring, pointed.name, !touch, measurer('--font-heading')) : null), [pointed, touch, ring]);

  return (
    <div
      className={`emote-wheel ${className}`}
      onPointerMove={(e) => e.pointerType === 'mouse' && setHover(sectorAt(e.clientX, e.clientY))}
      onPointerLeave={() => setHover(null)}
      onClick={(e) => {
        const i = sectorAt(e.clientX, e.clientY);
        if (i !== null && shapes[i]) onPick(shapes[i].id);
        else onClose();
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        onClose();
      }}
    >
      <svg ref={svg} className="emote-wheel-ring" viewBox={`0 0 ${SIZE} ${SIZE}`} style={{ width: `min(${SIZE}px, 90vmin)` }} role="menu" aria-label={t('emotes')}>
        {/* The gap round the plate is paper too, so nothing of the world (a name over a head) shows in it. */}
        <circle className="ew-hole" cx={C} cy={C} r={R0 - 1} />
        <circle className="ew-hole-tint" cx={C} cy={C} r={R0 - 1} />
        {shapes.map((s, i) => {
          const l = s.label;
          return (
            <g key={s.slot} className={i === hover ? 'ew-sector ew-on' : 'ew-sector'} role="menuitem" aria-label={s.name}>
              <path className="ew-fill" d={s.fill} />
              <path className="ew-pen" d={s.pen} />
              {l.keyTop !== null && (
                <g className="ew-kbd">
                  <rect x={l.x - 10} y={l.keyTop} width={20} height={20} rx={6} />
                  <text x={l.x} y={l.keyTop + 14.5}>
                    {keyOf(s.slot)}
                  </text>
                </g>
              )}
              {s.tag && (
                <g className="ew-tag">
                  <path d={s.tag} />
                  <text x={l.x} y={l.tagTop + TAG_H / 2 + TAG_SIZE * 0.36} fontSize={TAG_SIZE}>
                    {t('emoteLoop')}
                  </text>
                </g>
              )}
              <text className="ew-name" fontSize={l.size}>
                {l.lines.map((line, k) => (
                  <tspan key={k} x={l.x} y={l.y + k * l.step}>
                    {line}
                  </tspan>
                ))}
              </text>
            </g>
          );
        })}
        {pointed && <path key={`under${hover}`} className="ew-under" pathLength={1} d={pointed.under} />}
        <circle className="ew-plate" cx={C} cy={C} r={PLATE} />
        <path className="ew-pen" d={penStroke([...arc(C, PLATE, 0, 6.2), ...arc(C, PLATE, 6.2, 6.5)], 'wheelPlate')} />
        {pointed && title ? (
          <>
            <text className="ew-title" fontSize={title.size}>
              {title.lines.map((line, k) => (
                <tspan key={k} x={C} y={title.y + k * title.step}>
                  {line}
                </tspan>
              ))}
            </text>
            {!touch && (
              <text className="ew-hint" x={C} y={title.y + title.step * (title.lines.length - 1) + 22}>
                {t('emoteWheelKey', { key: keyOf(pointed.slot) })}
              </text>
            )}
          </>
        ) : (
          <text className="ew-title ew-quiet" x={C} y={C + 8}>
            {t('emotes')}
          </text>
        )}
      </svg>
    </div>
  );
}
