import { useEffect, useMemo, useRef, useState } from 'react';
import { EMOTE_KEYS, isActionKey } from '../../../game/input/keybinds';
import { useI18n } from '../../../i18n';
import { EMOTE_NAMES } from '../../../model/emotes';
import type { EmoteId } from '../../../types/character';
import { penStroke } from '../../sketch/handDrawn';

/** One sector: a key slot (0..9) and the emote on it. */
export type WheelSlot = { slot: number; id: EmoteId };

/** The ring in the viewBox: outer and inner radius, the centre's plate, where the labels sit. */
const SIZE = 460;
const C = SIZE / 2;
const R1 = 215;
const R0 = 92;
const PLATE = 80;
const LABEL_R = 152;
/** The gap between two sectors, in radians on each side. */
const GAP = 0.035;

type Pt = [number, number];
const arc = (r: number, a0: number, a1: number): Pt[] => {
  const n = Math.max(2, Math.ceil((Math.abs(a1 - a0) * r) / 6));
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / n;
    return [C + r * Math.cos(a), C + r * Math.sin(a)];
  });
};
const closed = (p: readonly Pt[]) => 'M' + p.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L') + ' Z';

/** The middle of sector i of n, from the top, clockwise (key 1 at the top, as on a clock). */
const mid = (i: number, n: number) => -Math.PI / 2 + (i * Math.PI * 2) / n;

/**
 * The emote wheel (variant A, the author's pick): a ring of sectors in the middle of the screen, one
 * per emote the Матия has on a key, the pointed one filled and circled in pencil, its name large in
 * the centre. A click (a tap) plays it and the wheel goes; a click past the ring, Esc or the wheel key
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
  const small = n > 7;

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
    return slots.map((s, i) => {
      const a = mid(i, n);
      const a0 = a - step / 2 + GAP;
      const a1 = a + step / 2 - GAP;
      const outline = [...arc(R1, a0, a1), ...arc(R0, a1, a0)];
      // The pen goes round once and stops a hair short of where it began, as a hand does.
      const pen = penStroke([...outline, outline[0]!, outline[1]!].slice(0, outline.length + 1), `wheel${i}of${n}`);
      // The pencil loop of the pointed one: a little outside, overshooting its start.
      const out = arc(R1 + 6, a0 - 0.03, a1 + 0.03);
      const inn = arc(Math.max(8, R0 - 6), a1 + 0.03, a0 - 0.03);
      const loop = penStroke([...out, ...inn, out[0]!, out[1]!, out[2]!, out[3]!], `wheelLoop${i}`);
      return { id: s.id, slot: s.slot, a, fill: closed(outline), pen, loop };
    });
  }, [slots, n]);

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
      <svg ref={svg} className="emote-wheel-ring" viewBox={`0 0 ${SIZE} ${SIZE}`} role="menu" aria-label={t('emotes')}>
        {/* The gap round the plate is paper too, so nothing of the world (a name over a head) shows in it. */}
        <circle className="ew-hole" cx={C} cy={C} r={R0 - 1} />
        <circle className="ew-hole-tint" cx={C} cy={C} r={R0 - 1} />
        {shapes.map((s, i) => {
          const lx = C + LABEL_R * Math.cos(s.a);
          const ly = C + LABEL_R * Math.sin(s.a);
          const on = i === hover;
          return (
            <g key={s.slot} className={on ? 'ew-sector ew-on' : 'ew-sector'} role="menuitem" aria-label={EMOTE_NAMES[s.id][lang]}>
              <path className="ew-fill" d={s.fill} />
              <path className="ew-pen" d={s.pen} />
              {!touch && (
                <g className="ew-kbd">
                  <rect x={lx - 10} y={ly - 24} width={20} height={20} rx={6} />
                  <text x={lx} y={ly - 9.5}>
                    {keyOf(s.slot)}
                  </text>
                </g>
              )}
              <text className="ew-name" x={lx} y={touch ? ly + 5 : ly + 16} fontSize={small ? 13 : 15}>
                {EMOTE_NAMES[s.id][lang]}
              </text>
            </g>
          );
        })}
        {pointed && <path key={`loop${hover}`} className="ew-loop" pathLength={1} d={pointed.loop} />}
        <circle className="ew-plate" cx={C} cy={C} r={PLATE} />
        <path className="ew-pen" d={penStroke([...arc(PLATE, 0, 6.2), ...arc(PLATE, 6.2, 6.5)], 'wheelPlate')} />
        {pointed ? (
          <>
            <text className="ew-title" x={C} y={touch ? C + 8 : C + 4}>
              {EMOTE_NAMES[pointed.id][lang]}
            </text>
            {!touch && (
              <text className="ew-hint" x={C} y={C + 28}>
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
