import * as THREE from 'three';
import { useEffect, useRef, useState } from 'react';
import type { GameSession } from '../../game/GameSession';
import { placeShapes, shapeWorld, type ShapeFrame } from '../../game/objects/colliders';
import { useI18n } from '../../i18n';
import type { ColliderShape, SubspaceObject } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import { frameEdges } from './colliderFrame';
import { colliderEdit, pickCollider } from './colliderView';
import { square } from './TransformGizmo';
import { transformBusy } from './transformTool';
import './collider.css';

/** The knob on a face, px on the screen: it keeps its size near or far, as the transform handles do. */
const KNOB = 5.5;
/** Ctrl: sizes in steps of 5 cm. */
const SNAP = 0.05;
/** After a drag the object shows as dragged until the room answers; past this the room's word is taken as it is. */
const ANSWER_MS = 1500;

type Axis = 'x' | 'y' | 'z' | 'r';
/** A face of a shape: the way it stands (along which of the shape's axes) and which end of that axis. */
interface Face {
  id: string;
  axis: Axis;
  sign: 1 | -1;
}

/** The faces a shape has to drag: a box its six sides, a cylinder its radius and its two ends. */
function facesOf(sh: ColliderShape): Face[] {
  const ends = (axis: 'x' | 'y' | 'z'): Face[] => [
    { id: `${axis}+`, axis, sign: 1 },
    { id: `${axis}-`, axis, sign: -1 },
  ];
  return sh.kind === 'box' ? [...ends('x'), ...ends('y'), ...ends('z')] : [{ id: 'r+', axis: 'r', sign: 1 }, ...ends('y')];
}

/** The direction a face looks along in the room, for a shape turned by `yaw`. */
function faceDir(axis: Axis, yaw: number): THREE.Vector3 {
  if (axis === 'y') return new THREE.Vector3(0, 1, 0);
  if (axis === 'z') return new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  return new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
}

/** How far a face stands from the shape's centre (half its size), in the shape's own units. */
function half(sh: ColliderShape, axis: Axis): number {
  if (axis === 'y') return sh.h / 2;
  if (sh.kind === 'cylinder') return sh.r;
  return axis === 'x' ? sh.w / 2 : sh.d / 2;
}

const label: Record<Axis, 'colliderW' | 'colliderH' | 'colliderD' | 'colliderRadius'> = { x: 'colliderW', y: 'colliderH', z: 'colliderD', r: 'colliderRadius' };

const KEY = { x: 'w', y: 'h', z: 'd' } as const;
const round3 = (v: number) => Math.round(v * 1000) / 1000;
const within = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * What the handles work on: shapes in a frame, held by an object (a hand-made collider's, or a
 * zone's, which the object's rule holds). `withShapes` gives the object as it is with these shapes.
 */
export interface GizmoTarget {
  object: SubspaceObject;
  kind: 'collider' | 'zone';
  frame: ShapeFrame;
  shapes: ColliderShape[];
  withShapes(shapes: ColliderShape[]): SubspaceObject;
}

interface Drag {
  face: Face;
  index: number;
  target: GizmoTarget;
  shapes: ColliderShape[];
  draft: SubspaceObject;
  origin: THREE.Vector3;
  dir: THREE.Vector3;
  t0: number;
  moved: boolean;
}

const tmpV = new THREE.Vector3();

/**
 * The faces of a hand-made collider's shape as squares on its sides, drawn in ink like the
 * transform handles: pull one and that side goes with the mouse (Alt: both sides together, Ctrl: in
 * 5 cm steps). A click on any shape's frame picks it. A drag shows at once on this screen and reaches
 * the room when the mouse lets go: one step of Ctrl+Z.
 */
export function ColliderGizmo(props: { game: GameSession; target: GizmoTarget | null }) {
  const { game, target } = props;
  const { t } = useI18n();
  const edit = useStore(colliderEdit);
  const editor = useStore(game.stores.editor);
  const svg = useRef<SVGSVGElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const targetRef = useRef(target);
  targetRef.current = target;
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const answer = useRef<{ id: string; timer: number } | null>(null);
  const alt = useRef(false);
  const ctrl = useRef(false);

  const shapes = target?.shapes ?? [];
  const on = !!target && edit.on && editor.active && shapes.length > 0;
  const index = Math.min(edit.index, shapes.length - 1);
  const picked = shapes[index];
  const faces = picked ? facesOf(picked) : [];
  const structure = `${target?.object.id}|${target?.kind}|${shapes.length}|${picked?.kind}|${index}`;

  // ── a frame: where everything is on the screen now ──
  useEffect(() => {
    if (!on) return;
    const camera = game.engine.camera;
    return game.onFrame(() => {
      const el = svg.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const tg = targetRef.current;
      if (!tg) return;
      const list = dragRef.current?.shapes ?? tg.shapes;
      const toScreen = (x: number, y: number, z: number) => {
        tmpV.set(x, y, z).project(camera);
        return { x: ((tmpV.x + 1) / 2) * rect.width, y: ((1 - tmpV.y) / 2) * rect.height, behind: tmpV.z > 1 };
      };
      el.dataset.shown = 'true';
      const roomH = game.session.client.state.subspace.room.height;
      const cols = placeShapes(tg.frame, list, tg.object.id);
      const at = Math.min(colliderEdit.get().index, list.length - 1);
      cols.forEach((b, i) => {
        const d = frameEdges(b, roomH, toScreen, 0) ?? '';
        el.querySelector(`[data-hit="${i}"]`)?.setAttribute('d', d);
        if (i === at) {
          el.querySelector('[data-pick="ink"]')?.setAttribute('d', d);
          el.querySelector('[data-pick="core"]')?.setAttribute('d', d);
        }
      });
      const sh = list[at];
      if (!sh) return;
      const w = shapeWorld(tg.frame, sh);
      for (const f of facesOf(sh)) {
        const g = el.querySelector<SVGGElement>(`[data-f="${f.id}"]`);
        if (!g) continue;
        const dir = faceDir(f.axis, w.yaw);
        const reach = half(sh, f.axis) * tg.frame.scale * f.sign;
        const p = toScreen(w.x + dir.x * reach, w.y + dir.y * reach, w.z + dir.z * reach);
        const d = p.behind ? '' : square(p.x, p.y, KNOB);
        g.querySelectorAll('path').forEach((path) => path.setAttribute('d', d));
      }
    });
  }, [game, on, structure]);

  // ── the drag ──
  const ray = (cx: number, cy: number): THREE.Ray => {
    const r = game.engine.canvas.getBoundingClientRect();
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), game.engine.camera);
    return rc.ray;
  };

  /** Where along the line through `origin` the ray from the mouse comes closest. */
  const alongAxis = (origin: THREE.Vector3, dir: THREE.Vector3, cx: number, cy: number): number | null => {
    const r = ray(cx, cy);
    const w0 = tmpV.copy(origin).sub(r.origin);
    const b = dir.dot(r.direction);
    const denom = 1 - b * b;
    if (denom < 1e-4) return null;
    return (b * r.direction.dot(w0) - dir.dot(w0)) / denom;
  };

  /** The shapes as the drag has them with the mouse at `at`. */
  const follow = (d: Drag, at: { x: number; y: number }): ColliderShape[] => {
    const t1 = alongAxis(d.origin, d.dir, at.x, at.y);
    if (t1 === null) return d.shapes;
    const sh = d.target.shapes[d.index]!;
    const dk = (d.face.sign * (t1 - d.t0)) / d.target.frame.scale;
    const both = alt.current;
    let next: ColliderShape;
    if (sh.kind === 'cylinder' && d.face.axis === 'r') {
      const r = ctrl.current ? Math.max(SNAP, Math.round((sh.r + dk) / SNAP) * SNAP) : sh.r + dk;
      next = { ...sh, r: round3(within(r, 0.01, 25)) };
    } else {
      const axis = d.face.axis as 'x' | 'y' | 'z';
      const key = KEY[axis] as 'w' | 'h' | 'd';
      const s0 = (sh as unknown as Record<string, number>)[key]!;
      let s1 = s0 + dk * (both ? 2 : 1);
      if (ctrl.current) s1 = Math.max(SNAP, Math.round(s1 / SNAP) * SNAP);
      s1 = within(s1, 0.02, 50);
      const shift = both ? 0 : ((s1 - s0) / 2) * d.face.sign;
      const psi = sh.kind === 'box' ? (sh.yaw * Math.PI) / 180 : 0;
      const moved = { ...sh, [key]: round3(s1) } as ColliderShape;
      if (axis === 'y') moved.y = round3(within(sh.y + shift, -50, 50));
      else if (axis === 'x') {
        moved.x = round3(within(sh.x + shift * Math.cos(psi), -50, 50));
        moved.z = round3(within(sh.z - shift * Math.sin(psi), -50, 50));
      } else {
        moved.x = round3(within(sh.x + shift * Math.sin(psi), -50, 50));
        moved.z = round3(within(sh.z + shift * Math.cos(psi), -50, 50));
      }
      next = moved;
    }
    return d.target.shapes.map((s, i) => (i === d.index ? next : s));
  };

  const show = (d: Drag, at: { x: number; y: number }) => {
    d.shapes = follow(d, at);
    d.draft = d.target.withShapes(d.shapes);
    d.moved = true;
    game.previewObjects([d.draft]);
    const sh = d.shapes[d.index]!;
    const value = d.face.axis === 'r' ? (sh as { r: number }).r : (sh as unknown as Record<string, number>)[KEY[d.face.axis as 'x' | 'y' | 'z']]!;
    if (readout.current) readout.current.firstChild!.textContent = `${t(label[d.face.axis])}: ${value.toFixed(2)}`;
  };

  const end = (d: Drag, keep: boolean) => {
    transformBusy.set(false);
    game.setMarkersHidden(false);
    dragRef.current = null;
    setDrag(null);
    if (!keep || !d.moved) {
      game.unpreviewObjects([d.target.object.id]);
      return;
    }
    const client = game.session.client;
    const now = client.state.getObject(d.target.object.id);
    const changed = !!now && JSON.stringify(now) !== JSON.stringify(d.draft);
    game.previewObjects([d.draft], changed);
    if (!changed) return;
    client.history.together(() => client.updateObject(d.draft));
    if (answer.current) window.clearTimeout(answer.current.timer);
    const id = d.target.object.id;
    answer.current = { id, timer: window.setTimeout(() => game.unpreviewObjects([id]), ANSWER_MS) };
  };

  const onFaceDown = (face: Face) => (e: React.PointerEvent) => {
    const tg = targetRef.current;
    if (e.button !== 0 || dragRef.current || !picked || !tg) return;
    e.preventDefault();
    e.stopPropagation();
    // A form still holding a typed value sends it now, so it can't land on top of the drag later.
    game.session.client.history.events.emit('flush', undefined);
    const w = shapeWorld(tg.frame, picked);
    const dir = faceDir(face.axis, w.yaw);
    const origin = new THREE.Vector3(w.x, w.y, w.z);
    const t0 = alongAxis(origin, dir, e.clientX, e.clientY) ?? 0;
    alt.current = e.altKey;
    ctrl.current = e.ctrlKey || e.metaKey;
    const d: Drag = { face, index, target: tg, shapes: tg.shapes, draft: tg.object, origin, dir, t0, moved: false };
    transformBusy.set(true);
    game.setMarkersHidden(true);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag(d);
  };

  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    alt.current = e.altKey;
    ctrl.current = e.ctrlKey || e.metaKey;
    show(d, { x: e.clientX, y: e.clientY });
  };

  const onUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (d) end(d, e.type === 'pointerup');
  };

  // Esc calls a drag off; the editor's own Esc keeps out of it.
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (dragRef.current) end(dragRef.current, false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // `end` reads the game and refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag]);

  // Left mid-drag (the mode switched off, the editor closed): the drag is called off.
  useEffect(() => {
    if (on) return;
    const d = dragRef.current;
    if (d) end(d, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
  useEffect(() => () => {
    transformBusy.set(false);
    game.setMarkersHidden(false);
    if (answer.current) window.clearTimeout(answer.current.timer);
  }, [game]);

  if (!on) return null;
  return (
    <>
      <svg ref={svg} className="transform-gizmo collider-gizmo" data-kind={target?.kind} data-shown="false" data-dragging={drag ? 'true' : undefined} aria-hidden onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
        {shapes.map((_, i) => (
          <path key={i} data-hit={i} className="co-hit" onPointerDown={(e) => e.button === 0 && !dragRef.current && (e.stopPropagation(), pickCollider(i))} />
        ))}
        <path data-pick="ink" className="co-pick-ink" />
        <path data-pick="core" className="co-pick-core" />
        {faces.map((f) => (
          <g key={f.id} data-f={f.id} className="gz-handle gz-size gz-knob" data-tone={f.axis === 'r' ? 'x' : f.axis}>
            <path className="gz-head" />
            <path className="gz-hit gz-hit-head" onPointerDown={onFaceDown(f)} />
          </g>
        ))}
      </svg>
      {drag && (
        <div ref={readout} className="hint-pill transform-readout float-in" role="status">
          <span />
        </div>
      )}
    </>
  );
}
