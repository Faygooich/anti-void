import * as THREE from 'three';
import { Engine } from '../../../src/game/Engine';
import * as compose from './compose';
import { build, type Film, type Timing, type TrackInfo } from './film';
import { plan as makePlan, type Plan } from './plan';
import { RoomScene } from './scene';
import { shotOf, type Shot } from './scenes3d';

/**
 * The promo renderer page (vite.config.ts): loads a film from films/<name>.ts with its track's
 * analysis, renders its 3D scenes frame by frame on the virtual clock (index.html) and composes the
 * finished frames. Driven by promo.mjs through window.promo.
 */

declare global {
  interface Window {
    __clock: { advance(ms: number): number; now(): number };
    promo: typeof api;
  }
}

const W = 1080;
const H = 1920;
const FPS = 30;

const canvas = document.getElementById('c') as HTMLCanvasElement;
const engine = new Engine(canvas);

function log(...a: unknown[]): void {
  void fetch('/log', { method: 'POST', body: a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') });
}

async function postFrame(dir: string, n: number, frame: HTMLCanvasElement): Promise<void> {
  const blob = await new Promise<Blob>((res, rej) => frame.toBlob((b) => (b ? res(b) : rej(new Error('toBlob'))), 'image/png'));
  await fetch(`/frame?dir=${encodeURIComponent(dir)}&n=${n}`, { method: 'POST', body: blob });
}

async function loadFilm(name: string): Promise<{ film: Film; plan: Plan }> {
  const mod = (await import(/* @vite-ignore */ `/films/${name}.ts?t=${Date.now()}`)) as { default: (t: Timing) => Film };
  const res = await fetch(`/local/films/${name}/track.json`);
  if (!res.ok) throw new Error(`no track analysis for ${name}: run promo.mjs analyze ${name}`);
  const info = (await res.json()) as TrackInfo;
  const film = build(mod.default, info, FPS);
  return { film, plan: makePlan(film) };
}

let current: RoomScene | null = null;

async function loadRoom(film: Film, key: string): Promise<RoomScene> {
  if (current) engine.scene.remove(current.group);
  if (key === 'stage') current = RoomScene.stage(engine);
  else {
    const room = film.rooms[key];
    if (!room) throw new Error(`no room «${key}» in the film`);
    current = room.file ? await RoomScene.load(engine, `/local/rooms/${key}.subspace`) : await RoomScene.loadJson(engine, `/local/rooms/${key}.json`);
  }
  return current;
}

function aim(pos: THREE.Vector3, target: THREE.Vector3, fov: number): void {
  const cam = engine.camera;
  cam.fov = fov;
  cam.aspect = W / H;
  cam.position.copy(pos);
  cam.lookAt(target);
  cam.updateProjectionMatrix();
}

function tick(scene: RoomScene, dt = 1 / FPS): void {
  window.__clock.advance(dt * 1000);
  scene.step(dt);
}

const right = new THREE.Vector3();

/** Renders one shot frame by frame at `scale` × 1080×1920 into .local/<dir>. */
async function renderShot(film: Film, shot: Shot, dir: string, scale: number, frames: number): Promise<void> {
  const scene = await loadRoom(film, shot.room);
  await shot.setup(scene);
  const start = shot.cam.at(0);
  aim(start.pos, start.look, start.fov);
  scene.focus = [start.look.clone()];
  await scene.settle(20);
  for (let i = 0; i < Math.round(shot.warmup * FPS); i++) {
    // A hair before the first frame: cues timed on the first frame (a lightning on the cut) wait for it.
    shot.update(scene, -1e-3);
    tick(scene);
  }
  const fired = new Set<number>();
  const prev = scene.actors.map((a) => ({ x: a.x, z: a.z }));
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const c = shot.cam.at(t / shot.duration);
    aim(c.pos, c.look, c.fov);
    scene.focus = [c.look];
    shot.update(scene, t);
    // Facing on screen follows the step's direction against the camera's right.
    right.setFromMatrixColumn(engine.camera.matrixWorld, 0);
    scene.actors.forEach((a, i) => {
      const side = (a.x - prev[i]!.x) * right.x + (a.z - prev[i]!.z) * right.z;
      if (Math.abs(side) > 1e-4) a.facing = side > 0 ? 1 : -1;
      prev[i] = { x: a.x, z: a.z };
    });
    shot.emotes.forEach(([at, who, id], k) => {
      if (t >= at && !fired.has(k)) {
        fired.add(k);
        const a = scene.actors[who];
        if (a) scene.emote(a, id);
      }
    });
    tick(scene);
    await postFrame(dir, f, engine.capture(Math.round(W * scale), Math.round(H * scale)));
  }
}

const api = {
  async plan(name: string): Promise<Plan> {
    return (await loadFilm(name)).plan;
  },

  /** Renders the film's 3D scenes (all, or the ids in `only`). */
  async renderScenes(name: string, scale = 1, only: string[] | null = null): Promise<string> {
    const { film, plan } = await loadFilm(name);
    for (const p of plan.scenes) {
      if (p.render !== '3d' || (only && !only.includes(p.id))) continue;
      const shot = shotOf(film.scenes[p.index]!)!;
      await renderShot(film, shot, `films/${name}/frames/${p.id}`, scale, p.f1 - p.f0);
      log(`${name} ${p.id}: ${p.f1 - p.f0} frames`);
    }
    return 'done';
  },

  /** Composes the finished frames [from, to) into .local/films/<name>/frames/film. */
  async renderFilm(name: string, scale = 1, from = 0, to = Infinity): Promise<string> {
    const { film, plan } = await loadFilm(name);
    const out = document.createElement('canvas');
    out.width = Math.round(W * scale);
    out.height = Math.round(H * scale);
    const c = out.getContext('2d')!;
    for (let f = from; f < Math.min(to, plan.frames); f++) {
      c.setTransform(scale, 0, 0, scale, 0, 0);
      await compose.frame(c, f, film, plan);
      await postFrame(`films/${name}/frames/film`, f, out);
    }
    log(`${name}: film ${from}..${Math.min(to, plan.frames)} composed`);
    return 'done';
  },

  /** Four views of a room around its middle, to see what is in it before planning shots. */
  async contact(name: string, key: string): Promise<string> {
    const { film } = await loadFilm(name);
    const scene = await loadRoom(film, key);
    const { width, depth, height } = scene.room;
    const target = new THREE.Vector3(0, Math.min(1.2, height * 0.3), 0);
    scene.focus = [target];
    await scene.settle(40);
    const r = Math.max(width, depth) * 1.25 + 4;
    for (let i = 0; i < 4; i++) {
      const yaw = Math.PI / 4 + (i * Math.PI) / 2;
      aim(new THREE.Vector3(Math.sin(yaw) * r, r * 0.75, Math.cos(yaw) * r), target, 40);
      for (let k = 0; k < 45; k++) tick(scene);
      await postFrame(`films/${name}/contact/${key}`, i, engine.capture(540, 960));
    }
    const objects = scene.state.subspace.objects.map((o) => ({ id: o.id, kind: o.kind, name: o.name, ...(o.kind === 'wall' ? { wall: o.wallId, local: o.local } : { position: (o as { position?: unknown }).position }) }));
    return JSON.stringify({ room: scene.room, objects });
  },
};

window.promo = api;
log('promo ready');
