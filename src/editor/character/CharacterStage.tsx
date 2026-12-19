import { isExtraKey, type PartKey } from './extraParts';
import { useEffect, useRef } from 'react';
import { MOVEMENT } from '../../config/player';
import { SpriteCharacterRenderer } from '../../game/character/SpriteCharacterRenderer';
import { Engine } from '../../game/Engine';
import { TextureCache } from '../../game/rendering/TextureCache';
import { resolveProfile } from '../../model/profiles';
import type { AssetStore } from '../../storage/AssetStore';
import * as THREE from 'three';
import type { BusyKind, CharacterData, EmoteId } from '../../types/character';
import type { MotionState } from '../../types/player';
import { Spring } from '../../ui/motion/spring';
import { cameraSpring } from '../../ui/motion/tokens';
import { ScaleMarks } from './scaleMarks';

export type StageDemo = 'idle' | 'walk' | 'run' | 'jump';

/** The demo jump: on the floor this long, then in the air (s), this high at the top (m). */
const JUMP_REST = 0.7;
const JUMP_AIR = 0.75;
const JUMP_HEIGHT = 0.55;

/** Seconds between turns while demonstrating a walk, so the paper-flip turn is visible too. */
const TURN_EVERY = 3.2;

/** How far the editor's stage zooms in on the Матия (1: the whole room, as ever). */
const ZOOM_MIN = 1;
const ZOOM_MAX = 6;
/** The zoom has reached the Матия's middle by this much; below it the view slides there. */
const ZOOM_TO_CENTER = 2.5;
const clampZoom = (z: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z));
/** The editor's +/- step. */
export const ZOOM_STEP = 1.5;
export { ZOOM_MIN, ZOOM_MAX };

/**
 * A small live 3D preview: the same SpriteCharacterRenderer as in the game, on the page
 * background, walking in place when asked. Updates in real time as the character changes.
 */
export function CharacterStage(props: {
  character: CharacterData;
  assets: AssetStore;
  demo: StageDemo;
  emote: { id: EmoteId; nonce: number } | null;
  /** Changes to play «Перерисовка» of the Матия into herself (0: never yet). */
  redraw?: number;
  className?: string;
  /** Show an arrow for the direction the Матия is walking (the editor's facing check). */
  showDirection?: boolean;
  /** Stand it in a diorama of an ordinary room, so its size reads (the editor). */
  scaleMarks?: boolean;
  /** Mark where this part turns (the editor's selected part). */
  pivotOf?: PartKey;
  /** The wheel and a two-finger pinch bring the camera closer to the Матия (the editor). */
  zoomable?: boolean;
  /** Set the zoom from outside (the editor's + and -): a new `n` applies `z`. */
  zoomTo?: { z: number; n: number };
  /** The zoom the stage is heading to, when it changes (wheel, pinch, buttons). */
  onZoom?(z: number): void;
  /** Close up, the camera looks at this part instead of the Матия's middle. */
  focusOf?: PartKey;
  /** Play one of «Занятия» (a busy loop, or holding a plain thing) to try it; null = nothing. */
  busy?: BusyKind | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const arrowRef = useRef<HTMLDivElement>(null);
  const dotRef = useRef<HTMLDivElement>(null);
  const pivotRef = useRef(props.pivotOf);
  pivotRef.current = props.pivotOf;
  const rendererRef = useRef<SpriteCharacterRenderer | null>(null);
  const demoRef = useRef(props.demo);
  demoRef.current = props.demo;
  const initial = useRef(props.character);
  const marksOn = !!props.scaleMarks;
  const zoomRef = useRef(1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const zoomable = !!props.zoomable;
  const focusRef = useRef(props.focusOf);
  focusRef.current = props.focusOf;
  const onZoomRef = useRef(props.onZoom);
  onZoomRef.current = props.onZoom;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new Engine(canvas);
    const textures = new TextureCache(props.assets, engine.maxAnisotropy);
    const renderer = new SpriteCharacterRenderer(textures, initial.current);
    rendererRef.current = renderer;
    engine.scene.add(renderer.root);
    const marks = marksOn ? new ScaleMarks() : null;
    if (marks) engine.scene.add(marks.root);
    const focus = new Spring(1, cameraSpring);
    const zoom = new Spring(zoomRef.current, cameraSpring);
    const base = new THREE.Vector3();
    const baseLook = new THREE.Vector3();
    const look = new THREE.Vector3();
    const at = new THREE.Vector3();
    let facing: 1 | -1 = 1;
    let turnClock = 0;
    let jumpClock = 0;
    let told = zoomRef.current;
    const partAt = new THREE.Vector3();
    const lookAt = new THREE.Vector3();
    const glide = new Spring(0, cameraSpring);
    const glideY = new Spring(0, cameraSpring);
    engine.add((dt) => {
      const demo = demoRef.current;
      const profile = resolveProfile(renderer.data);
      const walk = MOVEMENT.walkSpeed * profile.walkSpeed;
      const speed = demo === 'walk' ? walk : demo === 'run' ? walk * MOVEMENT.runMultiplier : 0;
      turnClock += dt;
      if ((demo === 'walk' || demo === 'run') && turnClock > TURN_EVERY) {
        turnClock = 0;
        facing = facing === 1 ? -1 : 1;
      }
      // The jump: a rest on the floor, then a hop up and down along an arc, again and again.
      jumpClock = demo === 'jump' ? (jumpClock + dt) % (JUMP_REST + JUMP_AIR) : 0;
      const air = demo === 'jump' && jumpClock > JUMP_REST ? (jumpClock - JUMP_REST) / JUMP_AIR : -1;
      const lift = air >= 0 ? 4 * JUMP_HEIGHT * air * (1 - air) : 0;
      const motion: MotionState = demo === 'jump' ? (air >= 0 ? 'jump' : 'idle') : demo;
      renderer.update(dt, { speed, walkSpeed: walk, motion, grounded: air < 0, facing, cameraYaw: 0, lift });
      if (Math.abs(zoomRef.current - told) > 0.001) {
        told = zoomRef.current;
        onZoomRef.current?.(told);
      }
      const arrow = arrowRef.current;
      if (arrow) {
        arrow.dataset.dir = facing === 1 ? 'right' : 'left';
        arrow.style.opacity = demo === 'idle' ? '0' : '1';
      }
      const dot = dotRef.current;
      if (dot && pivotRef.current) {
        const key = pivotRef.current;
        (isExtraKey(key) ? (renderer.extraWorld(key, 'pivot', at) ?? at) : renderer.pivotWorld(key, at)).project(engine.camera);
        dot.style.left = `${((at.x + 1) / 2) * 100}%`;
        dot.style.top = `${((1 - at.y) / 2) * 100}%`;
      }
      // Frame the whole Матия whatever its height; glide when proportions change. With the size
      // marks the whole room is framed: a small Матия then looks small in it.
      focus.target = Math.max(0.6, renderer.height);
      const h = focus.update(dt);
      if (marks) {
        const f = ScaleMarks.frame(h);
        base.set(0, f.y, f.back);
        baseLook.set(0, f.lookY, 0);
      } else {
        base.set(0, h * 0.62, h * 2.9 + 1.2);
        baseLook.set(0, h * 0.5, 0);
      }
      // Zooming in slides the view onto the Матия's middle and brings the camera closer along
      // the same line of sight.
      zoom.target = zoomRef.current;
      const z = zoom.update(dt);
      const slide = Math.min(1, Math.max(0, (z - 1) / (ZOOM_TO_CENTER - 1)));
      // Close up on the chosen part: the view slides from her middle to it (it moves with her motion,
      // so it is followed softly, not to the frame).
      const part = focusRef.current;
      if (part && isExtraKey(part)) {
        if (!renderer.extraWorld(part, 'middle', partAt)) partAt.set(0, h * 0.5, 0);
      } else if (part) renderer.partCenterWorld(part, partAt);
      else partAt.set(0, h * 0.5, 0);
      glide.target = part ? partAt.x : 0;
      glideY.target = partAt.y;
      lookAt.set(glide.update(dt), glideY.update(dt), 0);
      look.set(lookAt.x * slide, baseLook.y + (lookAt.y - baseLook.y) * slide, 0);
      engine.camera.position.copy(look).addScaledVector(base.sub(baseLook), 1 / z);
      engine.camera.lookAt(look);
    });
    engine.start();
    return () => {
      renderer.dispose();
      marks?.dispose();
      textures.dispose();
      engine.dispose();
      rendererRef.current = null;
    };
  }, [props.assets, marksOn]);

  // The wheel and a pinch zoom; the zoom is kept while parts and steps change.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !zoomable) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      zoomRef.current = clampZoom(zoomRef.current * Math.exp((-e.deltaY * unit) / 400));
    };
    const fingers = new Map<number, { x: number; y: number }>();
    let from: { dist: number; zoom: number } | null = null;
    const span = () => {
      const [a, b] = [...fingers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 1;
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (fingers.size === 2) from = { dist: Math.max(1, span()), zoom: zoomRef.current };
    };
    const onMove = (e: PointerEvent) => {
      const f = fingers.get(e.pointerId);
      if (!f) return;
      f.x = e.clientX;
      f.y = e.clientY;
      if (fingers.size === 2 && from) zoomRef.current = clampZoom(from.zoom * (span() / from.dist));
    };
    const onUp = (e: PointerEvent) => {
      fingers.delete(e.pointerId);
      from = null;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
    };
  }, [zoomable]);

  useEffect(() => {
    if (props.zoomTo) zoomRef.current = clampZoom(props.zoomTo.z);
  }, [props.zoomTo]);

  useEffect(() => {
    rendererRef.current?.setCharacter(props.character);
  }, [props.character]);

  useEffect(() => {
    if (props.emote) rendererRef.current?.playEmote(props.emote.id);
  }, [props.emote]);

  useEffect(() => {
    const r = rendererRef.current;
    if (!r) return;
    const kind = props.busy ?? null;
    r.setActivity(kind && kind !== 'carry' ? kind : null);
    r.setHeldItem(kind === 'carry' ? { name: '', image: null, droppable: false } : undefined);
  }, [props.busy]);

  useEffect(() => {
    if (props.redraw && rendererRef.current) rendererRef.current.redrawInto(rendererRef.current.data);
  }, [props.redraw]);

  return (
    <div ref={wrapRef} className={props.className} style={{ position: 'relative', touchAction: zoomable ? 'none' : undefined }}>
      <canvas ref={canvasRef} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block' }} />
      {props.pivotOf && <div ref={dotRef} className="part-pivot-ring" aria-hidden />}
      {props.showDirection && (
        <div ref={arrowRef} className="walk-arrow" aria-hidden>
          <span />
        </div>
      )}
    </div>
  );
}
