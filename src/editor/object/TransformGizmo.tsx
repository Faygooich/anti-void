import * as THREE from 'three';
import { useEffect, useRef, useState } from 'react';
import type { GameSession } from '../../game/GameSession';
import type { MessageKey } from '../../i18n/ru';
import { useI18n } from '../../i18n';
import { groupAnchor } from '../../model/groups';
import { descendants, thingsOf } from '../../model/tree';
import { followLinked, linkedWith, sameLinked } from '../../model/linked';
import { gridSnapStep } from '../../game/editor/editorGrid';
import { manyAxis, movable, moveMembers, scaleMembers, selectionCenter, sized, sizeAxes, SNAP, turnAxes, turnMembers, turned, turnOf, type ManyTurn, type MoveAxis, type SizeAxis, type TransformMode, type TurnAxis } from '../../model/transform';
import { objectFrame } from '../../model/walls';
import { isGroup, isThing, type GroupObject, type SubspaceObject, type ThingObject } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import type { EditorMode } from './editorMode';
import { transformBusy, transformTool } from './transformTool';
import './transform.css';

/** Lengths on the screen, px: they stay the same however near or far the object is (as in Blender). */
const ARM = 78;
const GAP = 13;
const HEAD = 12;
const RING = 64;
const SIZE_RING = 58;
const KNOB = 5;
/** A handle pointing almost straight at the camera is too short to aim at: it hides. */
const MIN_ARM = 16;
/** After a drag the object shows as dragged until the room answers; past this the room's word is taken as it is. */
const ANSWER_MS = 1500;

type Tone = 'x' | 'y' | 'z' | 'ink';

/** One handle: what it does, and the colour of the axis it stands for. */
type Handle =
  | { id: string; kind: 'axis'; axis: MoveAxis; tone: Tone; dir: THREE.Vector3 }
  | { id: string; kind: 'free'; tone: Tone }
  | { id: string; kind: 'ring'; turn: TurnAxis; tone: Tone }
  | { id: string; kind: 'size'; size: SizeAxis; tone: Tone };

/** What the tool works on: one object, or many (a group, or the objects picked together), whose locked ones stay put. `group` is true for many. */
interface Target {
  ids: string[];
  members: ThingObject[];
  group: boolean;
  /** The groups whose points go along (a picked group and the groups inside it). */
  points: GroupObject[];
}

function targetOf(game: GameSession): Target | null {
  const e = game.stores.editor.get();
  const state = game.session.client.state;
  const objects = state.subspace.objects;
  const many = (picked: readonly SubspaceObject[]): Target | null => {
    const members = [...new Map(picked.flatMap((o) => thingsOf(o, objects)).map((o) => [o.id, o])).values()];
    const points = picked.filter(isGroup).flatMap((g) => [g, ...descendants(g.id, objects).filter(isGroup)]);
    if (!members.length) return null;
    if (members.length === 1 && !points.length) return { ids: [members[0]!.id], members, group: false, points };
    return { ids: members.map((o) => o.id), members, group: true, points };
  };
  if (e.selectedId) {
    const o = state.getObject(e.selectedId);
    return o && isThing(o) ? { ids: [o.id], members: [o], group: false, points: [] } : null;
  }
  if (e.multi?.length) return many(e.multi.map((id) => state.getObject(id)).filter((o): o is SubspaceObject => !!o));
  if (e.groupId) {
    const g = state.getObject(e.groupId);
    return g ? many([g]) : null;
  }
  return null;
}

/** The groups' points carried the way the drag carried their objects: shifted, turned round the pivot, or spread from it. */
function carriedPoints(d: Drag): GroupObject[] {
  if (!d.points.length || !d.result) return [];
  const first = d.start[0];
  const after = d.result.find((o) => o.id === first?.id);
  if (!first || !after) return [];
  const tidy = (v: number) => Number(v.toFixed(4));
  return d.points.map((g) => {
    const p = new THREE.Vector3(g.position.x, g.position.y, g.position.z);
    if (d.mode === 'move') {
      const a = first.kind === 'wall' || after.kind === 'wall' ? null : first.position;
      const b = after.kind === 'wall' ? null : after.position;
      if (a && b) p.add(new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z));
    } else if (d.mode === 'rotate' && d.handle.kind === 'ring') {
      p.sub(d.center).applyAxisAngle(manyAxis(d.handle.turn as ManyTurn), (d.amount * Math.PI) / 180).add(d.center);
    } else if (d.mode === 'scale') {
      p.sub(d.center).multiplyScalar(d.amount || 1).add(d.center);
    }
    return { ...g, position: { x: tidy(p.x), y: tidy(p.y), z: tidy(p.z) } };
  });
}

/** The world axis a direction mostly runs along: its colour and its snapping axis. */
function mainAxis(v: { x: number; y: number; z: number }): MoveAxis {
  const ax = Math.abs(v.x);
  const ay = Math.abs(v.y);
  const az = Math.abs(v.z);
  return ax >= ay && ax >= az ? 'x' : ay >= az ? 'y' : 'z';
}

const WORLD = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) } as const;

/** The handles of a mode for this target. Many objects turn about the world's axes through the selection's centre and resize as one; a poster slides along its surface. */
function handlesFor(mode: TransformMode, t: Target, full: boolean, game: GameSession): Handle[] {
  const o = t.members[0]!;
  if (mode === 'move') {
    if (!t.group && o.kind === 'wall') {
      const f = objectFrame(o, game.session.client.state.subspace.room);
      const right = new THREE.Vector3(f.right.x, f.right.y, f.right.z);
      const up = new THREE.Vector3(f.up.x, f.up.y, f.up.z);
      return [
        { id: 'free', kind: 'free', tone: 'ink' },
        { id: 'a-right', kind: 'axis', axis: mainAxis(right), tone: mainAxis(right), dir: right },
        { id: 'a-up', kind: 'axis', axis: mainAxis(up), tone: mainAxis(up), dir: up },
      ];
    }
    return [{ id: 'free', kind: 'free', tone: 'ink' }, ...(['x', 'y', 'z'] as const).map((a): Handle => ({ id: `a-${a}`, kind: 'axis', axis: a, tone: a, dir: WORLD[a].clone() }))];
  }
  if (t.group) {
    if (mode === 'rotate') return (['yaw', 'tiltX', 'tiltZ'] as const).map((turn): Handle => ({ id: `r-${turn}`, kind: 'ring', turn, tone: turn === 'yaw' ? 'y' : turn === 'tiltX' ? 'x' : 'z' }));
    return [{ id: 's-all', kind: 'size', size: 'all', tone: 'ink' }];
  }
  if (mode === 'rotate') {
    return turnAxes(o).map((turn): Handle => {
      const tone: Tone = turn === 'yaw' || turn === 'tiltY' ? 'y' : turn === 'tiltX' ? 'x' : turn === 'tiltZ' ? 'z' : o.kind === 'wall' ? mainAxis(objectFrame(o, game.session.client.state.subspace.room).normal) : 'ink';
      return { id: `r-${turn}`, kind: 'ring', turn, tone };
    });
  }
  return sizeAxes(full && o.kind !== 'npc').map((size): Handle => ({ id: `s-${size}`, kind: 'size', size, tone: size === 'w' ? 'x' : size === 'h' ? 'y' : 'ink' }));
}

/** The handle a key picks while G, R or T is held to one axis (null: the key means nothing here). */
function handleForKey(mode: TransformMode, key: MoveAxis | null, t: Target, full: boolean, game: GameSession): Handle | null {
  const all = handlesFor(mode, t, full, game);
  if (mode === 'move') return key ? (all.find((h) => h.kind === 'axis' && h.axis === key) ?? null) : (all.find((h) => h.kind === 'free') ?? null);
  if (mode === 'rotate') {
    // R then X/Y/Z: the ring about that world axis. A poster has no world-y turn: its y is the side leaning out, and z its turn in the plane.
    const first = t.members[0];
    const wall = first?.kind === 'wall';
    const faces = first?.kind === 'spatial' && first.billboard !== 'none';
    const turn: TurnAxis | undefined = key === null ? undefined : t.group ? ({ x: 'tiltX', y: 'yaw', z: 'tiltZ' } as const)[key] : wall ? ({ x: 'tiltX', y: 'tiltY', z: 'roll' } as const)[key] : ({ x: 'tiltX', y: faces ? 'roll' : 'yaw', z: 'tiltZ' } as const)[key];
    return (turn && all.find((h) => h.kind === 'ring' && h.turn === turn)) || (key === null ? (all[0] ?? null) : null);
  }
  const size: SizeAxis | null = key === null ? 'all' : key === 'x' ? 'w' : key === 'y' ? 'h' : null;
  return all.find((h) => h.kind === 'size' && h.size === size) ?? null;
}

// ── drawing: a pen line, not a ruler's ──

const P = (x: number, y: number) => `${x.toFixed(1)} ${y.toFixed(1)}`;

/** A line with a slight bow in it, the same bow every frame (`bow` px to one side). */
export function penLine(ax: number, ay: number, bx: number, by: number, bow: number): string {
  const len = Math.hypot(bx - ax, by - ay) || 1;
  const nx = -(by - ay) / len;
  const ny = (bx - ax) / len;
  return `M${P(ax, ay)}Q${P((ax + bx) / 2 + nx * bow, (ay + by) / 2 + ny * bow)} ${P(bx, by)}`;
}

/** A closed loop through screen points whose ends overlap a little, as a pen's do. */
export function penLoop(pts: { x: number; y: number }[]): string {
  if (pts.length < 3) return '';
  const extra = Math.max(2, Math.round(pts.length / 24));
  let d = `M${P(pts[0]!.x, pts[0]!.y)}`;
  for (let i = 1; i <= pts.length + extra; i++) {
    const p = pts[i % pts.length]!;
    d += `L${P(p.x, p.y)}`;
  }
  return d;
}

/** A circle on the screen that wanders a pixel in and out. */
export function penCircle(cx: number, cy: number, r: number, seed: number): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const n = Math.max(24, Math.round(r * 0.9));
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + seed;
    const rr = r * (1 + 0.018 * Math.sin(3 * a + seed * 2) + 0.01 * Math.sin(7 * a + seed));
    pts.push({ x: cx + Math.cos(a) * rr, y: cy + Math.sin(a) * rr });
  }
  return pts;
}

export function arrowHead(tx: number, ty: number, ux: number, uy: number): string {
  const bx = tx - ux * HEAD;
  const by = ty - uy * HEAD;
  const w = HEAD * 0.46;
  return `M${P(tx, ty)}L${P(bx - uy * w, by + ux * w)}Q${P(bx + ux * 1.6, by + uy * 1.6)} ${P(bx + uy * w, by - ux * w)}Z`;
}

export function square(cx: number, cy: number, r: number): string {
  // A hand's square: the corners not quite even.
  return `M${P(cx - r, cy - r + 0.4)}L${P(cx + r - 0.3, cy - r)}L${P(cx + r, cy + r - 0.2)}L${P(cx - r + 0.3, cy + r)}Z`;
}

// ── the drag ──

interface Drag {
  handle: Handle;
  /** By G, R or T (follows the mouse until a click) rather than by a handle. */
  keyed: boolean;
  mode: TransformMode;
  key: MoveAxis | null;
  ids: string[];
  start: ThingObject[];
  points: GroupObject[];
  mouse0: { x: number; y: number };
  /** The handles' middle on the screen and in the world when the drag began. */
  o2: { x: number; y: number };
  origin: THREE.Vector3;
  anchor0: THREE.Vector3;
  /** Many objects: the pivot of the turn and the resize (fixed for the drag). */
  center: THREE.Vector3;
  many: boolean;
  /** Many objects: the turn in degrees or the size factor the drag stands at. */
  amount: number;
  t0: number;
  plane: THREE.Plane | null;
  p0: THREE.Vector3 | null;
  angle: { last: number; total: number };
  /** For width and height: the sprite's axis on the screen and how far along it the drag began. */
  axis2: { x: number; y: number };
  d0: number;
  r0: number;
  sign: number;
  result: ThingObject[] | null;
}

const tmpV = new THREE.Vector3();
const tmpQ = new THREE.Quaternion();

/**
 * The «Трансформация» tool in the room: handles drawn in ink over the picked object (arrows to
 * move, rings to turn, a circle and squares to resize) and the keys G, R, T. A drag shows at once
 * on this screen and reaches the room when the mouse lets go: one step of Ctrl+Z.
 */
export function TransformGizmo(props: { game: GameSession; editorMode: EditorMode }) {
  const { game } = props;
  const { t } = useI18n();
  const tool = useStore(transformTool);
  const editor = useStore(game.stores.editor);
  const full = props.editorMode === 'full';
  const svg = useRef<SVGSVGElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const lockRef = useRef<SVGGElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const mouse = useRef<{ x: number; y: number } | null>(null);
  const ctrl = useRef(false);
  const answer = useRef<{ ids: string[]; timer: number } | null>(null);

  const target = tool.on && editor.active ? targetOf(game) : null;
  const free = target ? movable(target.members) : [];
  const locked = !!target && free.length === 0;
  // The structure of the handles (React); their shapes follow every frame (below, without React).
  const shown: Handle[] = drag ? [drag.handle] : target && !locked ? handlesFor(tool.mode, target, full, game) : [];
  const shownKey = shown.map((h) => h.id).join('|');
  const shownRef = useRef(shown);
  shownRef.current = shown;

  // ── a frame: where everything is on the screen now ──
  useEffect(() => {
    if (!tool.on) return;
    const camera = game.engine.camera;
    const frame = { o: new THREE.Vector3(), q: new THREE.Quaternion(), s: { w: 1, h: 1 } };
    const toScreen = (p: THREE.Vector3, rect: DOMRect) => {
      tmpV.copy(p).project(camera);
      return { x: ((tmpV.x + 1) / 2) * rect.width, y: ((1 - tmpV.y) / 2) * rect.height, behind: tmpV.z > 1 };
    };
    return game.onFrame(() => {
      const el = svg.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const tg = targetOf(game);
      const d = dragRef.current;
      const hide = () => {
        el.dataset.shown = 'false';
      };
      if (!tg) return hide();
      // Many objects' handles stand at the selection's centre (the pivot of their turn and size); an object's at its turning point.
      if (tg.group) {
        const a = d && d.mode !== 'move' ? d.center : selectionCenter(d?.result ?? tg.members, game.session.client.state.subspace.room);
        frame.o.set(a.x, a.y, a.z);
      } else if (!game.objectFrame(tg.ids[0]!, frame.o, frame.q, frame.s)) return hide();
      const o = toScreen(frame.o, rect);
      if (o.behind) return hide();
      el.dataset.shown = 'true';
      // Metres per pixel at the object: the handles keep their size on the screen.
      tmpV.set(1, 0, 0).applyQuaternion(camera.quaternion).add(frame.o);
      const side = toScreen(tmpV, rect);
      const mpp = 1 / Math.max(1e-6, Math.hypot(side.x - o.x, side.y - o.y));
      const obj = d?.result?.[0] ?? tg.members[0]!;
      if (lockRef.current) lockRef.current.setAttribute('transform', `translate(${(o.x + 14).toFixed(1)} ${(o.y - 30).toFixed(1)})`);

      for (const h of shownRef.current) {
        const g = el.querySelector<SVGGElement>(`[data-h="${h.id}"]`);
        if (!g) continue;
        const parts = g.querySelectorAll<SVGPathElement>('path');
        const set = (dLine: string, dHead = '') => {
          parts.forEach((p) => p.setAttribute('d', p.dataset.part === 'head' ? dHead : dLine));
          g.style.display = dLine ? '' : 'none';
        };
        if (h.kind === 'free') {
          set(penLoop(penCircle(o.x, o.y, 7, 0.7)));
        } else if (h.kind === 'axis') {
          const e = toScreen(tmpV.copy(h.dir).multiplyScalar(ARM * mpp).add(frame.o), rect);
          const len = Math.hypot(e.x - o.x, e.y - o.y);
          if (len < MIN_ARM) {
            set('');
            continue;
          }
          const ux = (e.x - o.x) / len;
          const uy = (e.y - o.y) / len;
          const bow = h.axis === 'x' ? 1.3 : h.axis === 'y' ? -1.1 : 0.9;
          set(penLine(o.x + ux * GAP, o.y + uy * GAP, e.x - ux * (HEAD - 2), e.y - uy * (HEAD - 2), bow), arrowHead(e.x, e.y, ux, uy));
        } else if (h.kind === 'ring') {
          const n = tg.group ? manyAxis(h.turn as ManyTurn) : ringNormal(h.turn, obj, frame.q);
          if (!n) {
            set(penLoop(penCircle(o.x, o.y, RING, 1.9)));
            continue;
          }
          const u = new THREE.Vector3().copy(Math.abs(n.y) < 0.9 ? WORLD.y : WORLD.x).cross(n).normalize();
          const v = new THREE.Vector3().copy(n).cross(u).normalize();
          const r = RING * mpp;
          const pts: { x: number; y: number }[] = [];
          for (let i = 0; i < 72; i++) {
            const a = (i / 72) * Math.PI * 2;
            const k = 1 + 0.012 * Math.sin(3 * a + (h.turn.length % 5));
            tmpV.copy(frame.o).addScaledVector(u, Math.cos(a) * r * k).addScaledVector(v, Math.sin(a) * r * k);
            pts.push(toScreen(tmpV, rect));
          }
          set(penLoop(pts));
        } else {
          if (h.size === 'all') {
            const pts = penCircle(o.x, o.y, SIZE_RING, 0.4);
            const k = SIZE_RING * Math.SQRT1_2;
            const knobs = [
              [1, 1],
              [-1, 1],
              [-1, -1],
              [1, -1],
            ]
              .map(([sx, sy]) => square(o.x + sx! * k, o.y + sy! * k, KNOB))
              .join('');
            set(penLoop(pts), knobs);
          } else {
            // Width runs along the picture's own right, height along its up.
            const dir = (h.size === 'w' ? WORLD.x : WORLD.y).clone().applyQuaternion(frame.q);
            const e = toScreen(tmpV.copy(dir).multiplyScalar(ARM * mpp).add(frame.o), rect);
            const len = Math.hypot(e.x - o.x, e.y - o.y);
            if (len < MIN_ARM) {
              set('');
              continue;
            }
            const ux = (e.x - o.x) / len;
            const uy = (e.y - o.y) / len;
            set(penLine(o.x + ux * GAP, o.y + uy * GAP, e.x - ux * KNOB, e.y - uy * KNOB, h.size === 'w' ? 1 : -1), square(e.x, e.y, KNOB + 0.5));
          }
        }
      }
    });
  }, [game, tool.on, shownKey]);

  // ── starting, following and ending a drag ──
  const ray = (cx: number, cy: number): THREE.Ray => {
    const r = game.engine.canvas.getBoundingClientRect();
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), game.engine.camera);
    return rc.ray;
  };

  /** Where along the axis line through `origin` the ray from the mouse comes closest. */
  const alongAxis = (origin: THREE.Vector3, dir: THREE.Vector3, cx: number, cy: number): number | null => {
    const r = ray(cx, cy);
    const w0 = tmpV.copy(origin).sub(r.origin);
    const b = dir.dot(r.direction);
    const denom = 1 - b * b;
    if (denom < 1e-4) return null;
    return (b * r.direction.dot(w0) - dir.dot(w0)) / denom;
  };

  const begin = (handle: Handle, mode: TransformMode, keyed: boolean, key: MoveAxis | null, at: { x: number; y: number }, keepStart?: Drag): Drag | null => {
    const tg = targetOf(game);
    if (!tg) return null;
    const start = keepStart?.start ?? movable(tg.members).map((o) => structuredClone(o));
    if (!start.length) return null;
    // A form still holding a typed value sends it now, so it can't land on top of the drag later.
    if (!keepStart) game.session.client.history.events.emit('flush', undefined);
    const rect = game.engine.canvas.getBoundingClientRect();
    const origin = new THREE.Vector3();
    const q = new THREE.Quaternion();
    if (tg.group) {
      const a = selectionCenter(tg.members, game.session.client.state.subspace.room);
      origin.set(a.x, a.y, a.z);
    } else game.objectFrame(tg.ids[0]!, origin, q, { w: 1, h: 1 });
    tmpV.copy(origin).project(game.engine.camera);
    const o2 = { x: rect.left + ((tmpV.x + 1) / 2) * rect.width, y: rect.top + ((1 - tmpV.y) / 2) * rect.height };
    const room = game.session.client.state.subspace.room;
    const anchor = groupAnchor(start, room);
    const d: Drag = {
      handle,
      keyed,
      mode,
      key,
      ids: tg.ids,
      start,
      points: tg.points.filter((g) => !g.locked),
      mouse0: keepStart?.mouse0 ?? at,
      o2: keepStart?.o2 ?? o2,
      origin,
      anchor0: new THREE.Vector3(anchor.x, anchor.y, anchor.z),
      center: origin.clone(),
      many: tg.group,
      amount: 0,
      t0: 0,
      plane: null,
      p0: null,
      angle: { last: Math.atan2(at.y - o2.y, at.x - o2.x), total: 0 },
      axis2: { x: 1, y: 0 },
      d0: 1,
      r0: Math.max(8, Math.hypot(at.x - o2.x, at.y - o2.y)),
      sign: 1,
      result: null,
    };
    const m0 = d.mouse0;
    if (handle.kind === 'axis') d.t0 = alongAxis(origin, handle.dir, m0.x, m0.y) ?? 0;
    if (handle.kind === 'free') {
      const first = start[0]!;
      const normal = !tg.group && first.kind === 'wall' ? objectFrame(first, room).normal : { x: 0, y: 1, z: 0 };
      d.plane = new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(normal.x, normal.y, normal.z), origin);
      d.p0 = ray(m0.x, m0.y).intersectPlane(d.plane, new THREE.Vector3());
    }
    if (handle.kind === 'ring') {
      d.angle = { last: Math.atan2(m0.y - d.o2.y, m0.x - d.o2.x), total: 0 };
      const n = tg.group ? manyAxis(handle.turn as ManyTurn) : ringNormal(handle.turn, start[0]!, q);
      const toCam = game.engine.camera.getWorldPosition(new THREE.Vector3()).sub(origin);
      // A turn seen from behind its axis goes the other way round on the screen.
      const facing = n ? Math.sign(n.dot(toCam)) || 1 : 1;
      d.sign = handle.turn === 'roll' ? facing : -facing;
    }
    if (handle.kind === 'size' && handle.size !== 'all') {
      const dir = (handle.size === 'w' ? WORLD.x : WORLD.y).clone().applyQuaternion(q);
      tmpV.copy(origin).addScaledVector(dir, 1).project(game.engine.camera);
      const e = { x: rect.left + ((tmpV.x + 1) / 2) * rect.width, y: rect.top + ((1 - tmpV.y) / 2) * rect.height };
      const len = Math.hypot(e.x - d.o2.x, e.y - d.o2.y) || 1;
      d.axis2 = { x: (e.x - d.o2.x) / len, y: (e.y - d.o2.y) / len };
      d.d0 = (m0.x - d.o2.x) * d.axis2.x + (m0.y - d.o2.y) * d.axis2.y;
      if (Math.abs(d.d0) < 8) d.d0 = 8 * (Math.sign(d.d0) || 1);
    }
    if (handle.kind === 'size' && handle.size === 'all') d.r0 = Math.max(8, Math.hypot(m0.x - d.o2.x, m0.y - d.o2.y));
    transformBusy.set(true);
    game.setMarkersHidden(true);
    return d;
  };

  /** The objects as the drag has them with the mouse at `at`. */
  const follow = (d: Drag, at: { x: number; y: number }, snap: boolean): ThingObject[] => {
    const room = game.session.client.state.subspace.room;
    const h = d.handle;
    // «Притягивать к сетке»: a move steps along the grid's lines; Ctrl then takes the fine 0.1 m steps.
    const grid = gridSnapStep();
    const moveSnap = snap || grid !== null;
    const moveStep = grid !== null && !snap ? grid : SNAP.move;
    if (h.kind === 'axis') {
      const t1 = alongAxis(d.origin, h.dir, at.x, at.y);
      if (t1 === null) return d.result ?? d.start;
      const s = h.dir.clone().multiplyScalar(t1 - d.t0);
      return moveMembers(d.start, { x: s.x, y: s.y, z: s.z }, room, moveSnap, [h.axis], moveStep);
    }
    if (h.kind === 'free') {
      if (!d.plane || !d.p0) return d.start;
      const p = ray(at.x, at.y).intersectPlane(d.plane, new THREE.Vector3());
      if (!p) return d.result ?? d.start;
      const s = p.sub(d.p0);
      const first = d.start[0]!;
      const wall = first.kind === 'wall' && !targetOf(game)?.group;
      const axes: MoveAxis[] = wall
        ? (() => {
            const f = objectFrame(first, room);
            return [mainAxis(f.right), mainAxis(f.up)];
          })()
        : ['x', 'z'];
      return moveMembers(d.start, { x: s.x, y: wall ? s.y : 0, z: s.z }, room, moveSnap, axes, moveStep);
    }
    if (h.kind === 'ring') {
      const a = Math.atan2(at.y - d.o2.y, at.x - d.o2.x);
      let step = a - d.angle.last;
      if (step > Math.PI) step -= Math.PI * 2;
      if (step < -Math.PI) step += Math.PI * 2;
      d.angle.total += step;
      d.angle.last = a;
      const deg = ((d.angle.total * 180) / Math.PI) * d.sign;
      if (d.many) {
        d.amount = snap ? Math.round(deg / SNAP.turn) * SNAP.turn : deg;
        return turnMembers(d.start, h.turn as ManyTurn, d.amount, d.center, room);
      }
      return d.start.map((o) => turned(o, h.turn, deg, snap));
    }
    if (h.size === 'all') {
      const r = Math.hypot(at.x - d.o2.x, at.y - d.o2.y);
      if (d.many) {
        const out = scaleMembers(d.start, r / d.r0, d.center, room, snap);
        d.amount = out.factor;
        return out.list;
      }
      return d.start.map((o) => sized(o, 'all', r / d.r0, snap));
    }
    const along = (at.x - d.o2.x) * d.axis2.x + (at.y - d.o2.y) * d.axis2.y;
    return d.start.map((o) => sized(o, h.size, along / d.d0, snap));
  };

  /** What the pill at the top says while dragging. */
  const describe = (d: Drag, list: ThingObject[]): string => {
    const h = d.handle;
    const o = list[0]!;
    const room = game.session.client.state.subspace.room;
    if (h.kind === 'axis' || h.kind === 'free') {
      const a = groupAnchor(list, room);
      const dx = a.x - d.anchor0.x;
      const dy = a.y - d.anchor0.y;
      const dz = a.z - d.anchor0.z;
      if (h.kind === 'axis') {
        const v = dx * h.dir.x + dy * h.dir.y + dz * h.dir.z;
        return t('transformMoveAxis', { axis: h.axis.toUpperCase(), value: signed(v) });
      }
      return t('transformMoveBy', { value: Math.hypot(dx, dy, dz).toFixed(2) });
    }
    if (d.many && h.kind === 'ring') return t('transformTurned', { axis: TURN_LABEL[h.turn] ? t(TURN_LABEL[h.turn]!) : '', value: String(Math.round(d.amount)) });
    if (d.many && h.kind === 'size') return t('transformSized', { value: d.amount.toFixed(2) });
    if (h.kind === 'ring') return t('transformTurned', { axis: TURN_LABEL[h.turn] ? t(TURN_LABEL[h.turn]!) : '', value: String(Math.round(turnOf(o, h.turn))) });
    if (h.size === 'all') return t('transformSized', { value: o.scale.toFixed(2) });
    return t(h.size === 'w' ? 'transformWidth' : 'transformHeight', { value: (h.size === 'w' ? o.size.w : o.size.h).toFixed(2) });
  };

  const show = (d: Drag, at: { x: number; y: number }) => {
    const list = follow(d, at, ctrl.current);
    d.result = list;
    game.previewObjects(list);
    if (readout.current) readout.current.firstChild!.textContent = describe(d, list);
  };

  const end = (d: Drag, keep: boolean) => {
    transformBusy.set(false);
    game.setMarkersHidden(false);
    dragRef.current = null;
    setDrag(null);
    if (!keep || !d.result) {
      game.unpreviewObjects(d.ids);
      return;
    }
    const client = game.session.client;
    const changed = d.result.filter((o) => {
      const now = client.state.getObject(o.id);
      return now && JSON.stringify(now) !== JSON.stringify(o);
    });
    game.previewObjects(d.result, changed.length > 0);
    if (!changed.length) return;
    const points = carriedPoints(d);
    // One step of Ctrl+Z, linked copies included (they share the turn and the size, not the place).
    client.history.together(() => {
      for (const g of points) client.updateObject(g);
      for (const o of changed) {
        client.updateObject(o);
        const copies = linkedWith(client.state.subspace.objects, o).filter((c) => !c.temp && !sameLinked(c, o) && !changed.some((x) => x.id === c.id));
        for (const c of copies) {
          const next = followLinked(c, o);
          if (next) client.updateObject(next);
        }
      }
    });
    if (answer.current) window.clearTimeout(answer.current.timer);
    const ids = d.ids;
    answer.current = { ids, timer: window.setTimeout(() => game.unpreviewObjects(ids), ANSWER_MS) };
  };

  // A handle pressed: the drag runs until the button lets go.
  const onHandleDown = (h: Handle) => (e: React.PointerEvent) => {
    if (e.button !== 0 || dragRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const at = { x: e.clientX, y: e.clientY };
    ctrl.current = e.ctrlKey || e.metaKey;
    const d = begin(h, tool.mode, false, null, at);
    if (!d) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag(d);
  };

  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.keyed) return;
    ctrl.current = e.ctrlKey || e.metaKey;
    show(d, { x: e.clientX, y: e.clientY });
  };

  const onUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d || d.keyed) return;
    end(d, e.type === 'pointerup');
  };

  // ── the keys: G, R, T, then X/Y/Z, Ctrl, a click or Enter, Esc or the right button ──
  useEffect(() => {
    if (!tool.on || !editor.active) return;
    const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
    const twitch = () => {
      const g = lockRef.current;
      if (!g) return;
      g.classList.remove('gz-twitch');
      void g.getBoundingClientRect();
      g.classList.add('gz-twitch');
    };
    const at = () => mouse.current ?? (() => {
      const r = game.engine.canvas.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })();
    const onKey = (e: KeyboardEvent) => {
      const d = dragRef.current;
      if (e.key === 'Control' || e.key === 'Meta') {
        ctrl.current = e.type === 'keydown';
        if (d) show(d, d.keyed ? at() : (mouse.current ?? d.mouse0));
        return;
      }
      if (e.type !== 'keydown') return;
      if (d) {
        // While a drag runs, its keys are its own: no camera turn on Z, no letting go of the object on Esc.
        if (e.code === 'Escape') end(d, false);
        else if (d.keyed && (e.code === 'Enter' || e.code === 'NumpadEnter')) end(d, true);
        else if (d.keyed && (e.code === 'KeyX' || e.code === 'KeyY' || e.code === 'KeyZ')) {
          const key = e.code.slice(3).toLowerCase() as MoveAxis;
          const next = d.key === key ? null : key;
          const tg = targetOf(game);
          const h = tg ? handleForKey(d.mode, next, tg, full, game) : null;
          if (h) {
            const nd = begin(h, d.mode, true, next, d.mouse0, d);
            if (nd) {
              setDrag(nd);
              dragRef.current = nd;
              show(nd, at());
            }
          }
        } else return;
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      const mode: TransformMode | null = e.code === 'KeyG' ? 'move' : e.code === 'KeyR' ? 'rotate' : e.code === 'KeyT' ? 'scale' : null;
      if (!mode) return;
      const tg = targetOf(game);
      if (!tg) return;
      e.preventDefault();
      e.stopPropagation();
      if (!movable(tg.members).length) return twitch();
      const h = handleForKey(mode, null, tg, full, game);
      if (!h) return;
      const nd = begin(h, mode, true, null, at());
      if (!nd) return;
      setDrag(nd);
      dragRef.current = nd;
    };
    const onPointerMove = (e: PointerEvent) => {
      mouse.current = { x: e.clientX, y: e.clientY };
      const d = dragRef.current;
      if (d?.keyed) {
        ctrl.current = e.ctrlKey || e.metaKey;
        show(d, mouse.current);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d?.keyed) return;
      // The click that ends a G/R/T drag is the drag's: it picks nothing and turns no camera.
      e.preventDefault();
      e.stopPropagation();
      end(d, e.button === 0);
    };
    const onContext = (e: MouseEvent) => {
      if (dragRef.current?.keyed) e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('keyup', onKey, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('contextmenu', onContext, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('contextmenu', onContext, true);
    };
    // `begin`, `show` and `end` read the game and refs only; `full` picks the handles.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game, tool.on, editor.active, full]);

  // The pill at the top tells what the drag does from its first frame.
  useEffect(() => {
    if (drag) show(drag, drag.keyed ? (mouse.current ?? drag.mouse0) : drag.mouse0);
    // Only when a drag starts or changes its axis.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag]);

  // The tool switched off or the editor left mid-drag: the drag is called off.
  useEffect(() => {
    if (tool.on && editor.active) return;
    const d = dragRef.current;
    if (d) end(d, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool.on, editor.active]);
  useEffect(() => () => {
    transformBusy.set(false);
    game.setMarkersHidden(false);
    if (answer.current) window.clearTimeout(answer.current.timer);
  }, [game]);

  if (!tool.on || !editor.active) return null;
  return (
    <>
      <svg ref={svg} className="transform-gizmo" data-shown="false" data-dragging={drag ? 'true' : undefined} aria-hidden onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {shown.map((h) => (
          <g key={h.id} data-h={h.id} className={`gz-handle gz-${h.kind}`} data-tone={h.tone}>
            <path data-part="ink" className="gz-ink" />
            <path data-part="core" className="gz-core" />
            {(h.kind === 'axis' || h.kind === 'size') && <path data-part="head" className="gz-head" />}
            <path data-part="hit" className="gz-hit" onPointerDown={onHandleDown(h)} />
            {(h.kind === 'axis' || h.kind === 'size') && <path data-part="head" className="gz-hit gz-hit-head" onPointerDown={onHandleDown(h)} />}
          </g>
        ))}
        {target && locked && (
          <g ref={lockRef} className="gz-lock">
            <g className="gz-lock-body">
              <path className="gz-lock-plate" d={penLoop(penCircle(8, 8, 12, 2.3))} />
              <g className="gz-lock-icon">
                <rect x="3.5" y="7" width="9" height="6.5" rx="1.3" />
                <path d="M5.5 7V5a2.5 2.5 0 015 0v2M8 9.6v1.3" />
              </g>
            </g>
          </g>
        )}
      </svg>
      {drag && (
        <div ref={readout} className="hint-pill transform-readout float-in" role="status">
          <span />
          {drag.keyed && <span className="tiny muted">{t('transformKeysHint')}</span>}
        </div>
      )}
    </>
  );
}

const TURN_LABEL: Partial<Record<TurnAxis, MessageKey>> = { yaw: 'transformAroundY', tiltX: 'transformAroundX', tiltZ: 'transformAroundZ', tiltY: 'transformAroundY' };

const signed = (v: number) => `${v >= 0 ? '+' : '-'}${Math.abs(v).toFixed(2)}`;

/**
 * The axis a ring turns around, in the world: y for the turn of a standing sprite, its tips after
 * that turn (the order is y, then x, then z, as the view applies them), and the picture's own
 * normal for a turn in its plane.
 */
function ringNormal(turn: TurnAxis, o: ThingObject, q: THREE.Quaternion): THREE.Vector3 | null {
  const rad = Math.PI / 180;
  if (turn === 'yaw') return WORLD.y.clone();
  if (o.kind === 'spatial' && o.billboard === 'none') {
    if (turn === 'tiltX') return WORLD.x.clone().applyEuler(new THREE.Euler(0, o.rotation * rad, 0, 'YXZ'));
    if (turn === 'tiltZ') return WORLD.z.clone().applyEuler(new THREE.Euler(o.tilt.x * rad, o.rotation * rad, 0, 'YXZ'));
  }
  // The turn in the picture's plane is about the picture's own normal.
  if (turn === 'roll') return WORLD.z.clone().applyQuaternion(tmpQ.copy(q));
  // The tips come after what faces the camera (or lies on the surface) and before the turn in the plane:
  // peel the inner turns off the picture's own turn to get that outer frame.
  const tx = (o.kind === 'wall' ? (o.tilt?.x ?? 0) : o.tilt.x) * rad;
  const inner = o.kind === 'wall' ? new THREE.Euler(tx, (o.tilt?.y ?? 0) * rad, -o.rotation * rad, 'XYZ') : new THREE.Euler(tx, 0, o.tilt.z * rad, 'YXZ');
  const base = q.clone();
  // A sprite's own turn in its plane is its innermost one (an NPC has none).
  if (o.kind === 'spatial') base.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -o.rotation * rad)).invert());
  base.multiply(new THREE.Quaternion().setFromEuler(inner).invert());
  const tipped = new THREE.Quaternion().setFromEuler(new THREE.Euler(tx, 0, 0));
  if (turn === 'tiltX') return WORLD.x.clone().applyQuaternion(base);
  if (turn === 'tiltY') return WORLD.y.clone().applyQuaternion(base.multiply(tipped));
  return WORLD.z.clone().applyQuaternion(base.multiply(tipped));
}

