import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { GameSession } from '../../game/GameSession';
import { accentVars, editorColors } from '../../game/editor/editorColors';
import { signalEdges } from '../../interaction/signalMap';
import { useAnimationFrame, useStore } from '../../ui/hooks';
import { Store } from '../../utils/emitter';
import { useRoomObjects } from './LogicPickers';

/** The signal map is drawn over the room (switched in the logic window). */
export const signalMapOn = new Store(false);

/** How long a wire stays lit after its signal went through, ms. */
const FLASH_MS = 1100;

/** One arrow per pair of objects, carrying every signal that goes that way. */
interface Wire {
  from: string;
  to: string;
  names: string[];
  key: string;
  /** Bent to the other side when the same two objects are wired both ways. */
  bend: number;
}

/** A curve from a to b, bowed sideways; and the point in the middle of it, for the label. */
function curve(ax: number, ay: number, bx: number, by: number, bend: number) {
  if (Math.hypot(bx - ax, by - ay) < 4) {
    // An object that signals itself (a menu's buttons): a loop above it.
    const d = `M ${ax - 6} ${ay - 10} C ${ax - 46} ${ay - 70}, ${ax + 46} ${ay - 70}, ${ax + 6} ${ay - 10}`;
    return { d, mx: ax, my: ay - 56 };
  }
  const len = Math.hypot(bx - ax, by - ay);
  const nx = -(by - ay) / len;
  const ny = (bx - ax) / len;
  const k = Math.min(90, len * 0.22) * bend;
  const cx = (ax + bx) / 2 + nx * k;
  const cy = (ay + by) / 2 + ny * k;
  // Stop short of the objects' middles: the arrow ends at the object, not inside it.
  const cut = Math.min(28, len * 0.2);
  const s = cut / Math.hypot(cx - ax, cy - ay);
  const e = cut / Math.hypot(bx - cx, by - cy);
  const sx = ax + (cx - ax) * s;
  const sy = ay + (cy - ay) * s;
  const ex = bx + (cx - bx) * e;
  const ey = by + (cy - by) * e;
  return { d: `M ${sx} ${sy} Q ${cx} ${cy} ${ex} ${ey}`, mx: (sx + 2 * cx + ex) / 4, my: (sy + 2 * cy + ey) / 4 };
}

/**
 * The room's wiring over the room: an arrow from each object that sends a signal to each one that
 * hears it, with the signal's name. A wire lights up and a dot runs along it when the signal goes
 * through (from the logic log). The picked object's wires are drawn strong, the rest quiet.
 */
export function SignalMap(props: { game: GameSession }) {
  const { game } = props;
  const objects = useRoomObjects(game);
  const accent = useStore(editorColors).accent;
  const selected = useStore(game.stores.editor).selectedId;
  const log = useStore(game.session.client.logicLog);
  const wires = useMemo<Wire[]>(() => {
    const byPair = new Map<string, Wire>();
    for (const e of signalEdges(objects)) {
      const key = `${e.from}>${e.to}`;
      const wire = byPair.get(key);
      if (wire) wire.names.push(e.name);
      else byPair.set(key, { from: e.from, to: e.to, names: [e.name], key, bend: 1 });
    }
    for (const w of byPair.values()) if (byPair.has(`${w.to}>${w.from}`) && w.from > w.to) w.bend = -1;
    return [...byPair.values()];
  }, [objects]);
  const [lit, setLit] = useState<ReadonlyMap<string, number>>(new Map());
  const seen = useRef(log.at(-1)?.seq ?? 0);
  const paths = useRef(new Map<string, SVGPathElement>());
  const labels = useRef(new Map<string, HTMLElement>());

  // The objects on a wire are projected to the screen every frame while the map is up.
  useEffect(() => {
    const ids = new Set(wires.flatMap((w) => [w.from, w.to]));
    for (const id of ids) game.stores.tracked.add(id);
    return () => {
      for (const id of ids) game.stores.tracked.delete(id);
    };
  }, [game, wires]);

  // A signal that went through (a log line that came by a signal) lights its wire.
  useEffect(() => {
    const fresh = log.filter((l) => l.seq > seen.current && l.signal !== undefined && l.from);
    if (log.length) seen.current = Math.max(seen.current, log.at(-1)!.seq);
    if (!fresh.length) return;
    const now = performance.now();
    setLit((old) => {
      const next = new Map(old);
      for (const l of fresh) next.set(`${l.from}>${l.objectId}`, now);
      return next;
    });
  }, [log]);

  useEffect(() => {
    if (!lit.size) return;
    const timer = setTimeout(() => {
      const now = performance.now();
      setLit((old) => new Map([...old].filter(([, at]) => now - at < FLASH_MS)));
    }, FLASH_MS);
    return () => clearTimeout(timer);
  }, [lit]);

  useAnimationFrame(() => {
    const anchors = game.stores.anchors.points;
    const placed: { el: HTMLElement; x: number; y: number }[] = [];
    for (const w of wires) {
      const path = paths.current.get(w.key);
      const label = labels.current.get(w.key);
      const a = anchors.get(`obj:${w.from}`);
      const b = anchors.get(`obj:${w.to}`);
      const on = !!a?.visible && !!b?.visible;
      if (path) path.style.display = on ? '' : 'none';
      if (label) label.style.opacity = on ? '' : '0';
      if (!on) continue;
      const c = curve(a.x, a.y, b.x, b.y, w.bend);
      path?.setAttribute('d', c.d);
      path?.previousElementSibling?.setAttribute('d', c.d);
      if (label) placed.push({ el: label, x: c.mx, y: c.my });
    }
    // Labels that would land on each other are stacked one under the other instead.
    placed.sort((a, b) => a.y - b.y);
    const taken: { x: number; y: number; w: number; h: number }[] = [];
    for (const p of placed) {
      const w = p.el.offsetWidth + 6;
      const h = p.el.offsetHeight + 3;
      let y = p.y;
      for (let tries = 0; tries < 12; tries++) {
        const hit = taken.find((r) => Math.abs(r.x - p.x) < (r.w + w) / 2 && Math.abs(r.y - y) < (r.h + h) / 2);
        if (!hit) break;
        y = hit.y + (hit.h + h) / 2;
      }
      taken.push({ x: p.x, y, w, h });
      p.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(y)}px) translate(-50%, -50%)`;
    }
  });

  if (!wires.length) return null;
  return (
    <div className="signal-map" style={accentVars(accent) as CSSProperties} aria-hidden>
      <svg className="signal-map-svg">
        <defs>
          <marker id="signal-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path className="signal-arrow" d="M 1 1.5 L 8.5 5 L 1 8.5" />
          </marker>
        </defs>
        {wires.map((w) => {
          const strong = !selected || w.from === selected || w.to === selected;
          return (
            <g key={w.key} className="signal-wire" data-strong={strong || undefined} data-lit={lit.has(w.key) || undefined}>
              <path className="signal-wire-halo" />
              <path
                className="signal-wire-line"
                markerEnd="url(#signal-arrow)"
                ref={(el) => {
                  if (el) paths.current.set(w.key, el);
                  else paths.current.delete(w.key);
                }}
              />
              {lit.has(w.key) && (
                <circle key={lit.get(w.key)} className="signal-wire-pulse" r="4">
                  <animateMotion dur="0.7s" fill="freeze" repeatCount="1" path={paths.current.get(w.key)?.getAttribute('d') ?? ''} />
                </circle>
              )}
            </g>
          );
        })}
      </svg>
      {wires.map((w) => (
        <span
          key={w.key}
          className="signal-label"
          data-strong={!selected || w.from === selected || w.to === selected || undefined}
          data-lit={lit.has(w.key) || undefined}
          ref={(el) => {
            if (el) labels.current.set(w.key, el);
            else labels.current.delete(w.key);
          }}
        >
          {w.names.join(', ')}
        </span>
      ))}
    </div>
  );
}
