import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import type * as THREE from 'three';
import { ANCHORS, type Anchor, type LimbChannel } from '../../../src/game/character/keyed/clip';
import { anchorPoint } from '../../../src/game/character/keyed/evaluate';
import type { Pt } from '../../../src/game/character/poseKit';
import { ANCHOR_LABEL } from './meta';
import type { StudioStage } from './stage';

/** Things the handles do; the app turns them into keys at the playhead. */
export interface HandleActions {
  /** A hand or foot dragged to `point` (torso space); `anchor` when it snapped onto one. */
  limb(limb: LimbChannel, point: Pt, anchor: Anchor | null, drag: number): void;
  /** Head or torso turned by `delta` radians (as drawn). */
  rotate(ch: 'headRot' | 'bodyRot', delta: number, drag: number): void;
  /** The body lifted by `delta` metres. */
  lift(delta: number, drag: number): void;
}

type HandleId = 'handL' | 'handR' | 'footL' | 'footR' | 'headTop' | 'chestTop' | 'hips';
const LIMB_OF: Partial<Record<HandleId, LimbChannel>> = { handL: 'armL', handR: 'armR', footL: 'legL', footR: 'legR' };
const TITLE: Record<HandleId, string> = {
  handL: 'Кисть Л — тянуть (у якоря примагничивается, Shift — без магнита)',
  handR: 'Кисть П — тянуть (у якоря примагничивается, Shift — без магнита)',
  footL: 'Стопа Л — тянуть',
  footR: 'Стопа П — тянуть',
  headTop: 'Голова — вращать',
  chestTop: 'Тело — наклонять',
  hips: 'Тело — поднять / опустить',
};
const IDS = Object.keys(TITLE) as HandleId[];

/** How close to an anchor a dragged hand snaps onto it, in head heights. */
const SNAP = 0.22;

let dragSerial = 0;

/**
 * Drag handles over the preview for the first Матия: hands and feet move by arc IK, the head and
 * torso turn, the hips lift. Anchors show up while a hand or foot is dragged.
 */
export function Handles(props: { stage: StudioStage | null; actions: HandleActions }) {
  const dots = useRef<Partial<Record<HandleId, HTMLDivElement | null>>>({});
  const [anchors, setAnchors] = useState<{ id: Anchor; x: number; y: number; hot: boolean }[]>([]);

  // Follow the Матия every frame, straight on the DOM.
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const main = props.stage?.main;
      if (!main || !props.stage) return;
      const h = main.handles();
      for (const id of IDS) {
        const el = dots.current[id];
        if (!el) continue;
        const p = props.stage.project(h[id]);
        el.style.transform = `translate(${p.x}px, ${p.y}px)`;
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [props.stage]);

  const down = (id: HandleId, e: RPointerEvent<HTMLDivElement>) => {
    const stage = props.stage;
    const main = stage?.main;
    if (!stage || !main) return;
    e.preventDefault();
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const drag = ++dragSerial;
    const overlay = (e.target as HTMLElement).parentElement!;
    const rect = () => overlay.getBoundingClientRect();
    const z = main.handles().hips.z;
    const world = (ev: { clientX: number; clientY: number }) => stage.unproject(ev.clientX - rect().left, ev.clientY - rect().top, z);
    const limb = LIMB_OF[id];
    let last = world(e);
    const pivotOf = () => (id === 'headTop' ? main.handles().neck : main.handles().hips);
    const angleTo = (w: THREE.Vector3) => {
      const p = pivotOf();
      return Math.atan2(w.y - p.y, w.x - p.x);
    };
    let lastAngle = last ? angleTo(last) : 0;

    const move = (ev: PointerEvent) => {
      const w = world(ev);
      if (!w) return;
      if (limb) {
        const point = main.toTorso(w);
        const rig = main.rig;
        const F = main.artForward;
        let snapped: Anchor | null = null;
        let best = SNAP * rig.head.h;
        const shown = [];
        for (const a of ANCHORS) {
          const { p } = anchorPoint(rig, a, F);
          const d = Math.hypot(p.x - point.x, p.y - point.y);
          if (!ev.shiftKey && d < best) {
            best = d;
            snapped = a;
          }
          const s = stage.project(main.fromTorso(p.x, p.y));
          shown.push({ id: a, x: s.x, y: s.y, hot: false });
        }
        setAnchors(shown.map((s) => ({ ...s, hot: s.id === snapped })));
        const at = snapped ? anchorPoint(rig, snapped, F).p : point;
        props.actions.limb(limb, at, snapped, drag);
      } else if (id === 'hips') {
        if (last) props.actions.lift(w.y - last.y, drag);
      } else {
        const a = angleTo(w);
        let d = a - lastAngle;
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        props.actions.rotate(id === 'headTop' ? 'headRot' : 'bodyRot', d, drag);
        lastAngle = a;
      }
      last = w;
    };
    const up = () => {
      setAnchors([]);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <>
      {anchors.map((a) => (
        <div key={a.id} className={`anchor${a.hot ? ' hot' : ''}`} style={{ transform: `translate(${a.x}px, ${a.y}px)` }}>
          {a.hot && <span>{ANCHOR_LABEL[a.id]}</span>}
        </div>
      ))}
      {IDS.map((id) => (
        <div
          key={id}
          ref={(el) => {
            dots.current[id] = el;
          }}
          className={`handle h-${id}`}
          title={TITLE[id]}
          onPointerDown={(e) => down(id, e)}
        />
      ))}
    </>
  );
}
