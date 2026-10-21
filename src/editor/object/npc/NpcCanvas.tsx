import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useI18n } from '../../../i18n';
import type { NpcBrain, NpcState, NpcTransition } from '../../../types/npc';
import { Icon } from '../../../ui/icons';
import { Button } from '../../../ui/primitives/controls';
import { stateLine, whenLine } from './npcWords';

/** A state's card on the canvas, px (its height is fixed: the arrows are drawn to its edges). */
export const CARD_W = 184;
export const CARD_H = 62;
const ZOOM = { min: 0.55, max: 1.4 } as const;
/** How long the arrow the NPC just went along stays lit, ms. */
const FLASH_MS = 1200;

export type NpcPick = { kind: 'state'; id: string } | { kind: 'arrow'; id: string } | null;

interface View {
  x: number;
  y: number;
  z: number;
}

type Pt = { x: number; y: number };

/** Where a line from a card's middle towards (dx, dy) leaves the card. */
function edge(c: Pt, dx: number, dy: number): Pt {
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const k = Math.min(CARD_W / 2 / Math.max(1e-6, Math.abs(ux)), CARD_H / 2 / Math.max(1e-6, Math.abs(uy)));
  return { x: c.x + ux * (k + 4), y: c.y + uy * (k + 4) };
}

/** An arrow between two cards, bowed a little (both ways between the same two: to either side). */
function arrowPath(a: Pt, b: Pt, bend: number): { d: string; head: string; mid: Pt } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const k = Math.min(54, len * 0.18) * bend;
  const c = { x: (a.x + b.x) / 2 + nx * k, y: (a.y + b.y) / 2 + ny * k };
  const s = edge(a, c.x - a.x, c.y - a.y);
  const e = edge(b, c.x - b.x, c.y - b.y);
  return {
    d: `M ${s.x} ${s.y} Q ${c.x} ${c.y} ${e.x} ${e.y}`,
    head: head(e, c),
    mid: {
      x: 0.25 * s.x + 0.5 * c.x + 0.25 * e.x,
      y: 0.25 * s.y + 0.5 * c.y + 0.25 * e.y,
    },
  };
}

/** The open tip of an arrow ending at `e`, coming from `from`. */
function head(e: Pt, from: Pt): string {
  const a = Math.atan2(e.y - from.y, e.x - from.x);
  const l = 9;
  const p1 = {
    x: e.x - l * Math.cos(a - 0.45),
    y: e.y - l * Math.sin(a - 0.45),
  };
  const p2 = {
    x: e.x - l * Math.cos(a + 0.45),
    y: e.y - l * Math.sin(a + 0.45),
  };
  return `M ${p1.x} ${p1.y} L ${e.x} ${e.y} L ${p2.x} ${p2.y}`;
}

/** A state's arrow back into itself: a loop over its top edge. */
function selfLoop(c: Pt): { d: string; head: string; mid: Pt } {
  const top = c.y - CARD_H / 2 - 2;
  const s = { x: c.x + 34, y: top };
  const e = { x: c.x + 62, y: top };
  return {
    d: `M ${s.x} ${s.y} C ${s.x - 6} ${top - 52}, ${e.x + 30} ${top - 52}, ${e.x} ${e.y}`,
    head: head(e, { x: e.x + 14, y: top - 30 }),
    mid: { x: c.x + 54, y: top - 42 },
  };
}

/**
 * An NPC's states as cards on a sheet of paper and its arrows between them. Cards are moved by
 * dragging, an arrow is drawn by dragging from a card's dot onto another card; the sheet moves by
 * dragging its empty paper and zooms with the wheel. The state the NPC is in now is outlined, and
 * the arrow it just went along lights up for a moment.
 */
export function NpcCanvas(props: { brain: NpcBrain; live: string | null; pick: NpcPick; onPick(p: NpcPick): void; onMove(id: string, at: Pt): void; onLink(from: string, to: string): void; onAddState(at: Pt): void }) {
  const { t } = useI18n();
  const { brain } = props;
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>({ x: 24, y: 40, z: 1 });
  // Cards being dragged show where the hand has them; the brain hears of it when they are let go.
  const [dragged, setDragged] = useState<Record<string, Pt>>({});
  const [link, setLink] = useState<{ from: string; to: Pt } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const gesture = useRef<{
    kind: 'pan' | 'card';
    id?: string;
    sx: number;
    sy: number;
    ox: number;
    oy: number;
    moved: boolean;
  } | null>(null);

  const at = (s: NpcState): Pt => dragged[s.id] ?? s.at;
  const middle = (s: NpcState): Pt => ({
    x: at(s).x + CARD_W / 2,
    y: at(s).y + CARD_H / 2,
  });
  const toPlane = (cx: number, cy: number): Pt => {
    const r = box.current!.getBoundingClientRect();
    return {
      x: (cx - r.left - view.x) / view.z,
      y: (cy - r.top - view.y) / view.z,
    };
  };

  const fit = () => {
    const el = box.current;
    if (!el || !brain.states.length) return;
    const xs = brain.states.map((s) => s.at.x);
    const ys = brain.states.map((s) => s.at.y);
    const minX = Math.min(...xs) - 80;
    const minY = Math.min(...ys) - 70;
    const w = Math.max(...xs) + CARD_W + 40 - minX;
    const h = Math.max(...ys) + CARD_H + 40 - minY;
    const z = Math.min(ZOOM.max, Math.max(ZOOM.min, Math.min(el.clientWidth / w, el.clientHeight / h)));
    setView({
      z,
      x: (el.clientWidth - w * z) / 2 - minX * z,
      y: (el.clientHeight - h * z) / 2 - minY * z,
    });
  };
  // The whole logic in view when it opens.
  useLayoutEffect(fit, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The arrow the NPC just went along lights up.
  const prevLive = useRef(props.live);
  useEffect(() => {
    const was = prevLive.current;
    prevLive.current = props.live;
    if (!was || !props.live || was === props.live) return;
    const arrow = brain.transitions.find((x) => x.to === props.live && (x.from === was || x.from === 'any'));
    if (!arrow) return;
    setFlash(arrow.id);
    const timer = setTimeout(() => setFlash(null), FLASH_MS);
    return () => clearTimeout(timer);
  }, [props.live, brain.transitions]);

  const onWheel = (e: React.WheelEvent) => {
    const r = box.current!.getBoundingClientRect();
    const z = Math.min(ZOOM.max, Math.max(ZOOM.min, view.z * Math.exp(-e.deltaY * 0.0015)));
    // Zoomed around the pointer: the point under it stays under it.
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    setView({
      z,
      x: px - ((px - view.x) / view.z) * z,
      y: py - ((py - view.y) / view.z) * z,
    });
  };

  const down = (e: ReactPointerEvent, kind: 'pan' | 'card', id?: string) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const s = id ? brain.states.find((x) => x.id === id) : undefined;
    gesture.current = {
      kind,
      id,
      sx: e.clientX,
      sy: e.clientY,
      ox: kind === 'pan' ? view.x : (s?.at.x ?? 0),
      oy: kind === 'pan' ? view.y : (s?.at.y ?? 0),
      moved: false,
    };
  };
  const move = (e: ReactPointerEvent) => {
    const g = gesture.current;
    if (link) {
      setLink({ ...link, to: toPlane(e.clientX, e.clientY) });
      return;
    }
    if (!g) return;
    const dx = e.clientX - g.sx;
    const dy = e.clientY - g.sy;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    if (g.kind === 'pan') setView((v) => ({ ...v, x: g.ox + dx, y: g.oy + dy }));
    else if (g.id)
      setDragged({
        [g.id]: {
          x: Math.round(g.ox + dx / view.z),
          y: Math.round(g.oy + dy / view.z),
        },
      });
  };
  const up = (e: ReactPointerEvent) => {
    if (link) {
      const target = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-state-id]');
      const to = target?.dataset.stateId;
      setLink(null);
      if (to) props.onLink(link.from, to);
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    if (!g) return;
    if (g.kind === 'card' && g.id) {
      const where = dragged[g.id];
      setDragged({});
      if (g.moved && where) props.onMove(g.id, where);
      else props.onPick({ kind: 'state', id: g.id });
    } else if (!g.moved) props.onPick(null);
  };

  const states = useMemo(() => new Map(brain.states.map((s) => [s.id, s])), [brain.states]);
  const pickedArrow = props.pick?.kind === 'arrow' ? props.pick.id : null;
  const pickedState = props.pick?.kind === 'state' ? props.pick.id : null;

  type Drawn = { x: NpcTransition; d: string; head: string; mid: Pt; tag?: Pt };
  const drawn = brain.transitions.flatMap((x): Drawn[] => {
    const a = states.get(x.from);
    const b = states.get(x.to);
    if (!b) return [];
    if (x.from === 'any') {
      // From any state: a short arrow down into the card from a little «из любого» tag above it.
      const n = brain.transitions.filter((y) => y.from === 'any' && y.to === x.to).indexOf(x);
      const top = { x: at(b).x + 30 + n * 74, y: at(b).y - 2 };
      const tag = { x: top.x, y: top.y - 58 };
      return [
        {
          x,
          d: `M ${tag.x} ${tag.y + 12} L ${top.x} ${top.y - 2}`,
          head: head({ x: top.x, y: top.y - 2 }, { x: top.x, y: top.y - 20 }),
          mid: { x: tag.x, y: tag.y + 28 },
          tag,
        },
      ];
    }
    if (!a) return [];
    if (a.id === b.id) return [{ x, ...selfLoop(middle(a)) }];
    const both = brain.transitions.some((y) => y.from === x.to && y.to === x.from);
    return [{ x, ...arrowPath(middle(a), middle(b), both ? 1 : 0.35) }];
  });

  const start = states.get(brain.start);

  return (
    <div
      className="npc-canvas"
      ref={box}
      style={{ backgroundPosition: `${view.x}px ${view.y}px`, backgroundSize: `${160 * view.z}px ${160 * view.z}px` }}
      onPointerDown={(e) => down(e, 'pan')}
      onPointerMove={move}
      onPointerUp={up}
      onWheel={onWheel}
    >
      <div
        className="npc-plane"
        style={{
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`,
        }}
      >
        <svg className="npc-wires" aria-hidden>
          {drawn.map(({ x, d, head: h }) => (
            <g key={x.id} className="npc-wire" data-picked={x.id === pickedArrow || undefined} data-flash={x.id === flash || undefined}>
              <path d={d} />
              <path d={h} />
            </g>
          ))}
          {link &&
            (() => {
              const from = states.get(link.from);
              if (!from) return null;
              const a = edge(middle(from), link.to.x - middle(from).x, link.to.y - middle(from).y);
              return <path className="npc-wire-draft" d={`M ${a.x} ${a.y} L ${link.to.x} ${link.to.y}`} />;
            })()}
          {start && <path className="npc-start-mark" d={`M ${start.at.x - 34} ${start.at.y - 26} q 14 2 26 18`} />}
          {start && <path className="npc-start-mark" d={head({ x: start.at.x - 8, y: start.at.y - 8 }, { x: start.at.x - 20, y: start.at.y - 22 })} />}
        </svg>
        {start && (
          <span className="npc-start tiny muted" style={{ left: start.at.x - 64, top: start.at.y - 46 }}>
            {t('npcStart')}
          </span>
        )}
        {brain.states.map((s) => (
          <div
            key={s.id}
            className="npc-state"
            data-state-id={s.id}
            data-picked={s.id === pickedState || undefined}
            data-live={s.id === props.live || undefined}
            style={{
              left: at(s).x,
              top: at(s).y,
              width: CARD_W,
              height: CARD_H,
            }}
            onPointerDown={(e) => down(e, 'card', s.id)}
            role="button"
            tabIndex={0}
            aria-label={s.name}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') props.onPick({ kind: 'state', id: s.id });
            }}
          >
            <span className="npc-state-name ellipsis">{s.name}</span>
            <span className="npc-state-line tiny muted ellipsis">{stateLine(s, t)}</span>
            {s.id === props.live && <span className="npc-state-now tiny">{t('npcNow')}</span>}
            <span
              className="npc-knob"
              title={t('npcLinkHint')}
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.stopPropagation();
                box.current?.setPointerCapture(e.pointerId);
                setLink({ from: s.id, to: toPlane(e.clientX, e.clientY) });
              }}
            />
          </div>
        ))}
        {drawn.map(({ x, mid, tag }) => (
          <span key={x.id}>
            {tag && (
              <span className="npc-any tiny" style={{ left: tag.x, top: tag.y }}>
                {t('npcAny')}
              </span>
            )}
            <button
              type="button"
              className="npc-when tiny"
              data-picked={x.id === pickedArrow || undefined}
              data-flash={x.id === flash || undefined}
              style={{ left: mid.x, top: mid.y }}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => props.onPick({ kind: 'arrow', id: x.id })}
            >
              {whenLine(x.when, t, brain)}
            </button>
          </span>
        ))}
      </div>
      <div className="npc-canvas-tools row" onPointerDown={(e) => e.stopPropagation()}>
        <Button
          size="sm"
          onClick={() => {
            const el = box.current!;
            const c = toPlane(el.getBoundingClientRect().left + el.clientWidth / 2, el.getBoundingClientRect().top + el.clientHeight / 3);
            props.onAddState({
              x: Math.round(c.x - CARD_W / 2),
              y: Math.round(c.y - CARD_H / 2),
            });
          }}
        >
          + {t('npcAddState')}
        </Button>
        <span className="grow" />
        <Button size="sm" variant="ghost" className="btn-icon" title={t('npcFit')} aria-label={t('npcFit')} onClick={fit}>
          <Icon name="expand" />
        </Button>
      </div>
      {brain.states.length > 1 && !brain.transitions.length && <p className="npc-canvas-hint tiny muted">{t('npcLinkHint')}</p>}
    </div>
  );
}
