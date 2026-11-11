import { useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../../app/App';
import { ROOM_DEFAULTS } from '../../config/render';
import { editorColors } from '../../game/editor/editorColors';
import { useI18n } from '../../i18n';
import { normalizeHandle } from '../../model/handle';
import { arrivalInRoom, type RoomScheme, type RoomSchemeAnswer } from '../../model/roomScheme';
import { inShape, shapeOf } from '../../model/roomShape';
import type { Vec3 } from '../../types/character';
import { penStroke } from '../../ui/sketch/handDrawn';
import { useStore } from '../../ui/hooks';

/** The drawing's size in its own units; the block is this tall on screen and as wide as the panel lets it. */
const VIEW = { w: 320, h: 160, pad: 10 };
/**
 * Shade of each side over the panel's paper, told apart by shade alone like the Матия editor's
 * diorama (scaleMarks.ts), a step darker: the panel is whiter than the stage, and the drawing small.
 */
const SHADE = { floor: 0.11, back: 0.07, side: 0.17, flat: 0.12 };
/** How long typing has to pause before the scheme is fetched. */
const LOOKUP_DELAY_MS = 450;
/** A fetched scheme is asked again after this long, so edits to that room show up. */
const CACHE_MS = 30_000;
/** The arrival's ring on the floor: this share of the room's larger side, never under RING_MIN_PX across. */
const RING = 0.05;
const RING_MIN_PX = 8;
/** The target room's own spawn, smaller. */
const SPAWN_RING = 0.025;
/** A drag lands on steps of this many metres; an arrow key moves by KEY_STEP (Shift: ×4). */
const STEP = 0.05;
const KEY_STEP = 0.25;

/** Answers already fetched, by @handle: switching between Blinkies doesn't ask again. */
const cache = new Map<string, { answer: RoomSchemeAnswer; at: number }>();
const cached = (handle: string) => {
  const c = cache.get(handle);
  return c && Date.now() - c.at < CACHE_MS ? c.answer : undefined;
};

/**
 * Where an eye stands to see the room: in front of it, above its walls, looking straight in. One
 * point of perspective, so the back wall is a smaller box in the middle, the floor and the sides
 * slope towards it, and a spot on the floor is easy to tell back from a spot on the drawing.
 */
function eye(room: RoomScheme['room']) {
  // Over the middle of the room's bounding box (a room drawn from cells needn't sit round the origin).
  const b = shapeOf(room).box;
  const w = b.maxX - b.minX;
  const d = b.maxZ - b.minZ;
  return { x: (b.minX + b.maxX) / 2, y: room.height * 1.7, z: b.maxZ + Math.max(w, d, room.height) };
}

type Projection = { at(p: Vec3): [number, number]; floor(sx: number, sy: number): { x: number; z: number } | null };

/** The room's view and its inverse on the floor, fitted into the drawing. */
function projection(room: RoomScheme['room']): Projection {
  const e = eye(room);
  const raw = (p: Vec3): [number, number] => {
    const k = 1 / Math.max(0.05, e.z - p.z);
    return [(p.x - e.x) * k, (e.y - p.y) * k];
  };
  const h = room.height;
  const b = shapeOf(room).box;
  const box = [raw({ x: b.minX, y: 0, z: b.maxZ }), raw({ x: b.maxX, y: 0, z: b.maxZ }), raw({ x: b.minX, y: h, z: b.minZ }), raw({ x: b.minX, y: h, z: b.maxZ })];
  const minX = Math.min(...box.map((p) => p[0]));
  const maxX = Math.max(...box.map((p) => p[0]));
  const minY = Math.min(...box.map((p) => p[1]));
  const maxY = Math.max(...box.map((p) => p[1]));
  const scale = Math.min((VIEW.w - VIEW.pad * 2) / (maxX - minX), (VIEW.h - VIEW.pad * 2) / (maxY - minY));
  const ox = VIEW.w / 2 - ((minX + maxX) / 2) * scale;
  const oy = VIEW.h / 2 - ((minY + maxY) / 2) * scale;
  return {
    at: (p) => {
      const [x, y] = raw(p);
      return [ox + x * scale, oy + y * scale];
    },
    floor: (sx, sy) => {
      const y = (sy - oy) / scale;
      if (y <= 0) return null;
      const depth = e.y / y;
      const p = { x: e.x + ((sx - ox) / scale) * depth, z: e.z - depth };
      // Only the floor itself counts: a click on a wall (or a cut-out corner) is not a spot to land on.
      return inShape(room, p.x, p.z) ? p : null;
    },
  };
}

const d2 = (pts: [number, number][]) => `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')} Z`;

/**
 * The room's floor and the walls the eye sees from its room side, as shaded paths: the floor (every
 * row of cells), then the walls far to near — the far ones (north) and the sides turned to the eye.
 * The near walls (south) would hide the room, as in the game's own camera; they are left out.
 */
function planes(view: Projection, room: RoomScheme['room'], removed: Set<string>) {
  const h = room.height;
  const shape = shapeOf(room);
  const ex = eye(room).x;
  const P = (x: number, y: number, z: number) => view.at({ x, y, z });
  const out = shape.rects.map((r) => ({ d: d2([P(r.minX, 0, r.maxZ), P(r.maxX, 0, r.maxZ), P(r.maxX, 0, r.minZ), P(r.minX, 0, r.minZ)]), shade: SHADE.floor }));
  const walls: { z: number; d: string; shade: number }[] = [];
  if (!removed.has('north')) for (const p of shape.parts.north) walls.push({ z: p.line, d: d2([P(p.from, 0, p.line), P(p.to, 0, p.line), P(p.to, h, p.line), P(p.from, h, p.line)]), shade: SHADE.back });
  // A side wall shows its room side to an eye standing on that side of it.
  for (const side of ['west', 'east'] as const) {
    if (removed.has(side)) continue;
    for (const p of shape.parts[side]) {
      if (side === 'west' ? ex <= p.line : ex >= p.line) continue;
      walls.push({ z: p.from, d: d2([P(p.line, 0, p.to), P(p.line, 0, p.from), P(p.line, h, p.from), P(p.line, h, p.to)]), shade: SHADE.side });
    }
  }
  walls.sort((a, b) => a.z - b.z);
  return [...out, ...walls.map(({ d, shade }) => ({ d, shade }))];
}

/** A ring on the floor around (x, z), `r` metres, never under `minPx` across. */
function floorRing(view: Projection, x: number, z: number, r: number, minPx: number): string {
  const [cx] = view.at({ x, y: 0, z });
  const [ex] = view.at({ x: x + r, y: 0, z });
  const k = Math.max(1, minPx / 2 / Math.max(0.01, Math.abs(ex - cx)));
  const pts: [number, number][] = [];
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    pts.push(view.at({ x: x + Math.cos(a) * r * k, y: 0, z: z + Math.sin(a) * r * k }));
  }
  return d2(pts);
}

/** The subspace at `handle` as fetched for the editor; undefined while it comes. */
function useScheme(rawHandle: string): RoomSchemeAnswer | undefined {
  const app = useApp();
  const handle = normalizeHandle(rawHandle);
  const [got, setGot] = useState<{ handle: string; answer: RoomSchemeAnswer } | null>(null);
  useEffect(() => {
    if (!handle || cached(handle) !== undefined) return;
    let live = true;
    const timer = setTimeout(() => {
      void app.roomScheme(handle).then((answer) => {
        cache.set(handle, { answer, at: Date.now() });
        if (live) setGot({ handle, answer });
      });
    }, LOOKUP_DELAY_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [app, handle]);
  if (!handle) return null;
  return cached(handle) ?? (got?.handle === handle ? got.answer : undefined);
}

/**
 * The room a Blinkie leads to, drawn light under its arrival fields: shaded walls and floor, its
 * objects as pen outlines, its own spawn, and the arrival as a ring on the floor. A click (or, with
 * a mouse, a drag) on the floor puts the arrival there; arrows move it. No pictures are fetched for it.
 */
export function ArrivalScheme(props: { handle: string; x: number; z: number; onChange(p: { x: number; z: number }): void }) {
  const { t } = useI18n();
  const answer = useScheme(props.handle);
  const colors = useStore(editorColors);
  const svg = useRef<SVGSVGElement>(null);
  const [dragging, setDragging] = useState(false);
  const scheme = answer && answer !== 'closed' ? answer : null;
  const room = scheme?.room ?? ROOM_DEFAULTS;
  const view = useMemo(() => projection(room), [room]);
  const handle = normalizeHandle(props.handle);

  // No such room, or one closed to this player: nothing to draw, and nothing said about it.
  if (answer === null || answer === 'closed' || !handle) return null;
  if (!scheme) {
    // Coming: an empty room of the usual size, pale, where the drawing will be.
    return (
      <div className="arrival-scheme" aria-busy="true">
        <svg viewBox={`0 0 ${VIEW.w} ${VIEW.h}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true" className="arrival-scheme-wait">
          {planes(view, room, new Set()).map((p, i) => (
            <path key={i} d={p.d} fill="var(--ink)" fillOpacity={p.shade} />
          ))}
        </svg>
      </div>
    );
  }

  // Far ones first, so the near ones are drawn over them.
  const outlines = scheme.objects
    .map((o, i) => {
      let corners: Vec3[];
      if (o.kind === 'flat') corners = o.corners;
      else {
        // A card turned to the eye faces straight out of the room in this view.
        const yaw = ((o.yaw ?? 0) * Math.PI) / 180;
        const dx = (Math.cos(yaw) * o.w) / 2;
        const dz = (-Math.sin(yaw) * o.w) / 2;
        corners = [
          { x: o.x - dx, y: o.y, z: o.z - dz },
          { x: o.x + dx, y: o.y, z: o.z + dz },
          { x: o.x + dx, y: o.y + o.h, z: o.z + dz },
          { x: o.x - dx, y: o.y + o.h, z: o.z - dz },
        ];
      }
      const pts = corners.map((c) => view.at(c));
      return { key: i, z: corners.reduce((s, c) => s + c.z, 0) / corners.length, flat: o.kind === 'flat', d: penStroke([...pts, pts[0]!], `scheme${i}`) };
    })
    .sort((a, b) => a.z - b.z);

  const box = shapeOf(room).box;
  const size = Math.max(box.maxX - box.minX, box.maxZ - box.minZ);
  const at = arrivalInRoom(props, room);
  const dot = view.at({ x: at.x, y: 0, z: at.z });
  const spawn = arrivalInRoom({ x: scheme.spawn.x, z: scheme.spawn.y }, room);
  const label = `${t('marker_arrivalTo', { handle: `@${handle}` })}: X ${at.x}, Z ${at.z}`;

  const set = (p: { x: number; z: number }) => {
    const inside = arrivalInRoom(p, room);
    const snap = (v: number) => Math.round(Math.round(v / STEP) * STEP * 1000) / 1000;
    props.onChange({ x: snap(inside.x), z: snap(inside.z) });
  };
  const pick = (e: React.PointerEvent) => {
    const m = svg.current?.getScreenCTM();
    if (!m) return;
    const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    const p = view.floor(local.x, local.y);
    if (p) set(p);
  };

  return (
    <div className="arrival-scheme">
      <svg
        ref={svg}
        viewBox={`0 0 ${VIEW.w} ${VIEW.h}`}
        preserveAspectRatio="xMidYMid meet"
        role="application"
        tabIndex={0}
        aria-label={label}
        data-dragging={dragging || undefined}
        // A finger only taps (a drag would fight the panel's scrolling); a mouse or a pen also drags.
        onPointerDown={(e) => {
          if (e.button !== 0 || e.pointerType === 'touch') return;
          setDragging(true);
          e.currentTarget.setPointerCapture(e.pointerId);
          pick(e);
        }}
        onPointerMove={(e) => dragging && pick(e)}
        onPointerUp={(e) => {
          if (e.pointerType === 'touch') pick(e);
          setDragging(false);
        }}
        onPointerCancel={() => setDragging(false)}
        onKeyDown={(e) => {
          const k = KEY_STEP * (e.shiftKey ? 4 : 1);
          const move = { ArrowLeft: [-k, 0], ArrowRight: [k, 0], ArrowUp: [0, -k], ArrowDown: [0, k] }[e.key];
          if (!move) return;
          e.preventDefault();
          set({ x: at.x + move[0]!, z: at.z + move[1]! });
        }}
      >
        {planes(view, room, new Set(scheme.removed)).map((p, i) => (
          <path key={i} d={p.d} fill="var(--ink)" fillOpacity={p.shade} />
        ))}
        {outlines.map((o) =>
          o.flat ? (
            <path key={o.key} d={o.d} fill="var(--ink)" fillOpacity={SHADE.flat} stroke="var(--ink-soft)" strokeWidth={1.1} strokeLinejoin="round" />
          ) : (
            <path key={o.key} d={o.d} fill="var(--surface)" stroke="var(--ink-soft)" strokeWidth={1.1} strokeLinejoin="round" />
          ),
        )}
        <path d={floorRing(view, spawn.x, spawn.z, size * SPAWN_RING, 5)} fill="none" stroke={colors.spawn} strokeWidth={1.4} />
        <path d={floorRing(view, at.x, at.z, size * RING, RING_MIN_PX * 2)} fill={colors.arrival} fillOpacity={0.25} stroke={colors.arrival} strokeWidth={dragging ? 3 : 2} />
        <circle cx={dot[0]} cy={dot[1]} r={dragging ? 3.6 : 3} fill={colors.arrival} />
      </svg>
    </div>
  );
}
