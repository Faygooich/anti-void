import { PHOTO_H, PHOTO_W, type PhotoState } from '../../model/groupPhoto';
import type { AssetStore } from '../../storage/AssetStore';
import type { CharacterData } from '../../types/character';
import { PhotoStage } from './PhotoStage';
import { photoData } from './photoStore';

/**
 * The photo's stage kept ready: built as soon as the copy of the room is known (when the home screen's
 * circle shows), parked off the page at the frame's own size and drawn only now and then, so the pictures
 * of the room come in before anyone opens the window. Opening it just moves the stage's elements into the
 * window; closing parks them again. Only what the author's camera shows is loaded (see frameCull.ts);
 * the admin, who may choose a new camera, gets the whole room.
 */
export interface WarmStage {
  stage: PhotoStage;
  zoomed: HTMLDivElement;
  canvas: HTMLCanvasElement;
  layer: HTMLDivElement;
  /** Settled when the room is built (rejected when it could not be). */
  opened: Promise<void>;
  /** What it was built from: another key = another scene or camera = built anew. */
  key: string;
  /** Whether the whole room is loaded (a free camera may be chosen) or only the frame. */
  whole: boolean;
  /** The room is built. */
  ready: boolean;
}

let warm: WarmStage | null = null;
let parking: HTMLDivElement | null = null;
let unsub: (() => void) | null = null;
let myName = '';
let building = 0;
const listeners = new Set<() => void>();

// the whole room follows a new camera by itself; a cut one has to be built again for it
const keyOf = (d: PhotoState, whole: boolean) => `${d.scene?.takenMs ?? -1}|${whole ? 'whole' : JSON.stringify(d.scene?.camera ?? null)}`;

function park(): HTMLDivElement {
  if (parking && parking.isConnected) return parking;
  const el = document.createElement('div');
  el.setAttribute('aria-hidden', 'true');
  el.style.cssText = `position:fixed;left:-20000px;top:0;width:${PHOTO_W}px;height:${PHOTO_H}px;overflow:hidden;pointer-events:none;`;
  document.body.appendChild(el);
  parking = el;
  return el;
}

/** The stage built now (or being built), if any. */
export function currentWarm(): WarmStage | null {
  return warm;
}

/** Told when the stage is built anew or dropped (the window opened over it then takes the new one). */
export function onWarmChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function drop(): void {
  const w = warm;
  warm = null;
  if (!w) return;
  w.stage.dispose();
  w.zoomed.remove();
  w.layer.remove();
}

/**
 * Makes sure the stage for this copy of the room exists. `whole`: the admin choosing a camera (all of the
 * room, a free camera). `host` is whose Матия runs the hidden game (any: nobody sees her).
 */
export function warmPhoto(assets: AssetStore, host: CharacterData | null, name: string, whole: boolean): void {
  const d = photoData.get();
  myName = name;
  if (!d?.scene || !host) return;
  const key = keyOf(d, whole);
  if (warm && warm.key === key) return;
  drop();
  const mine = ++building;
  const canvas = document.createElement('canvas');
  canvas.className = 'photo-canvas';
  const zoomed = document.createElement('div');
  zoomed.className = 'photo-zoom';
  zoomed.appendChild(canvas);
  const layer = document.createElement('div');
  layer.className = 'photo-layer';
  const slot = park();
  slot.append(zoomed, layer);
  const stage = new PhotoStage(canvas, layer, zoomed, assets);
  stage.setHidden(true);
  const scene = d.scene;
  const opened = stage.open(scene, host, scene.camera, !whole).then(() => {
    const w = warm;
    if (mine !== building || !w || w.stage !== stage) return;
    w.ready = true;
    stage.setEntries(photoData.get()?.entries ?? d.entries, myName);
    stage.setHidden(!zoomed.dataset.shown);
  });
  // an unhandled rejection of a dropped stage is nobody's business
  opened.catch(() => undefined);
  warm = { stage, zoomed, canvas, layer, opened, key, whole, ready: false };
  if (new URLSearchParams(location.search).has('e2e')) (window as unknown as { __photoStage: PhotoStage }).__photoStage = stage;
  unsub?.();
  // while parked, the others' Матии keep coming in, so their pictures are loaded too
  unsub = photoData.subscribe(() => {
    const w = warm;
    const now = photoData.get();
    if (!w || !now || w.zoomed.dataset.shown) return;
    void w.opened.then(() => {
      if (warm === w && !w.zoomed.dataset.shown) w.stage.setEntries(now.entries, myName);
    }, () => undefined);
  });
  listeners.forEach((fn) => fn());
}

/** Puts the stage into the window's frame and draws it at full rate. */
export function showWarm(w: WarmStage, into: HTMLElement): void {
  w.zoomed.dataset.shown = '1';
  into.append(w.zoomed, w.layer);
  w.stage.setHidden(false);
}

/** Takes the stage out of the window and parks it again (drawn seldom, her draft gone). */
export function hideWarm(w: WarmStage): void {
  delete w.zoomed.dataset.shown;
  w.stage.onEdit = () => undefined;
  w.stage.resetZoom();
  w.layer.className = 'photo-layer';
  if (warm === w) {
    w.stage.setMine(null, photoData.get()?.entries ?? []);
    park().append(w.zoomed, w.layer);
    w.stage.setHidden(true);
  }
}

/** Gone for good (the player logged out): the stage and its parking are removed. */
export function dropWarm(): void {
  building++;
  unsub?.();
  unsub = null;
  drop();
  parking?.remove();
  parking = null;
  listeners.forEach((fn) => fn());
}
