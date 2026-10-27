import * as THREE from 'three';
import { useEffect, useRef, useState } from 'react';
import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { useStore } from '../../ui/hooks';
import { heightPoints } from './pointHeight';
import { arrowHead, penLine } from './TransformGizmo';
import { transformBusy } from './transformTool';

/** The arrow's length on the screen and the gaps at its ends, px: the transform arrows' own. */
const ARM = 78;
const GAP = 13;
const HEAD = 12;
const MIN_ARM = 16;
/** Heights are kept to 5 cm. */
const STEP = 0.05;
const LIMIT = 50;

const tmpV = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

interface Drag {
  id: string;
  t0: number;
  y0: number;
}

/**
 * An arrow standing on each spot in the air the open rule steps work with (a text's point, where an
 * object goes, a seat), drawn in ink like the transform arrows: pull it up or down and the spot's
 * height follows, in 5 cm steps. The click on the floor or on an object's top sets where; this sets how high.
 */
export function HeightHandle(props: { game: GameSession }) {
  const { game } = props;
  const { t } = useI18n();
  const points = useStore(heightPoints);
  const editor = useStore(game.stores.editor);
  const svg = useRef<SVGSVGElement>(null);
  const readout = useRef<HTMLDivElement>(null);
  const pointsRef = useRef(points);
  pointsRef.current = points;
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  dragRef.current = drag;
  const ids = Object.keys(points);
  const on = editor.active && ids.length > 0;
  const structure = ids.join('|');

  useEffect(() => {
    if (!on) return;
    const camera = game.engine.camera;
    return game.onFrame(() => {
      const el = svg.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const toScreen = (x: number, y: number, z: number) => {
        tmpV.set(x, y, z).project(camera);
        return { x: ((tmpV.x + 1) / 2) * rect.width, y: ((1 - tmpV.y) / 2) * rect.height, behind: tmpV.z > 1 };
      };
      for (const [id, p] of Object.entries(pointsRef.current)) {
        const g = el.querySelector<SVGGElement>(`[data-p="${id}"]`);
        if (!g) continue;
        const parts = g.querySelectorAll<SVGPathElement>('path');
        const set = (dLine: string, dHead = '') => parts.forEach((part) => part.setAttribute('d', part.dataset.part === 'head' ? dHead : dLine));
        const o = toScreen(p.x, p.y, p.z);
        // Metres per pixel at the point: the arrow keeps its length on the screen.
        const side = toScreen(p.x + camera.matrixWorld.elements[0]!, p.y + camera.matrixWorld.elements[1]!, p.z + camera.matrixWorld.elements[2]!);
        const mpp = 1 / Math.max(1e-6, Math.hypot(side.x - o.x, side.y - o.y));
        const e = toScreen(p.x, p.y + ARM * mpp, p.z);
        const len = Math.hypot(e.x - o.x, e.y - o.y);
        if (o.behind || len < MIN_ARM) {
          set('');
          continue;
        }
        const ux = (e.x - o.x) / len;
        const uy = (e.y - o.y) / len;
        set(penLine(o.x + ux * GAP, o.y + uy * GAP, e.x - ux * (HEAD - 2), e.y - uy * (HEAD - 2), -1.1), arrowHead(e.x, e.y, ux, uy));
      }
    });
  }, [game, on, structure]);

  const alongUp = (p: { x: number; y: number; z: number }, cx: number, cy: number): number | null => {
    const r = game.engine.canvas.getBoundingClientRect();
    const rc = new THREE.Raycaster();
    rc.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), game.engine.camera);
    const ray = rc.ray;
    const w0 = tmpV.set(p.x, p.y, p.z).sub(ray.origin);
    const b = UP.dot(ray.direction);
    const denom = 1 - b * b;
    if (denom < 1e-4) return null;
    return (b * ray.direction.dot(w0) - UP.dot(w0)) / denom;
  };

  const end = () => {
    transformBusy.set(false);
    game.setMarkersHidden(false);
    dragRef.current = null;
    setDrag(null);
  };

  const onDown = (id: string) => (e: React.PointerEvent) => {
    const p = pointsRef.current[id];
    if (e.button !== 0 || dragRef.current || !p) return;
    e.preventDefault();
    e.stopPropagation();
    // A form still holding a typed value sends it now, so it can't land on top of the drag later.
    game.session.client.history.events.emit('flush', undefined);
    const t0 = alongUp(p, e.clientX, e.clientY) ?? 0;
    transformBusy.set(true);
    game.setMarkersHidden(true);
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ id, t0, y0: p.y });
  };

  const onMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    const p = d ? pointsRef.current[d.id] : null;
    if (!d || !p) return;
    // The spot is read at the start of the drag: its own height moves as the form takes the new one.
    const t1 = alongUp({ x: p.x, y: d.y0, z: p.z }, e.clientX, e.clientY);
    if (t1 === null) return;
    const y = Math.round(Math.max(-LIMIT, Math.min(LIMIT, d.y0 + t1 - d.t0)) / STEP) * STEP;
    const value = Math.round(y * 100) / 100;
    p.set(value);
    if (readout.current) readout.current.firstChild!.textContent = `${t('pointHeight')}: ${value.toFixed(2)}`;
  };

  // Esc ends the drag where it is (the value is already in the form).
  useEffect(() => {
    if (!drag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      end();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // `end` reads the game and refs only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag]);
  useEffect(() => {
    if (!on && dragRef.current) end();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on]);
  useEffect(() => () => {
    transformBusy.set(false);
    game.setMarkersHidden(false);
  }, [game]);

  if (!on) return null;
  return (
    <>
      <svg ref={svg} className="transform-gizmo point-height" data-dragging={drag ? 'true' : undefined} aria-hidden onPointerMove={onMove} onPointerUp={end} onPointerCancel={end}>
        {ids.map((id) => (
          <g key={id} data-p={id} className="gz-handle gz-axis" data-tone="y">
            <path data-part="ink" className="gz-ink" />
            <path data-part="core" className="gz-core" />
            <path data-part="head" className="gz-head" />
            <path data-part="hit" className="gz-hit" onPointerDown={onDown(id)} />
            <path data-part="head" className="gz-hit gz-hit-head" onPointerDown={onDown(id)} />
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
