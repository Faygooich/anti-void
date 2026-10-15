import type { Film, Scene, SoundCue, Transition } from './film';

/**
 * A film compiled to frames: where each scene sits, which scenes are rendered in 3D or played live
 * in the real game, the transitions between them and the sound cues. The page builds it, promo.mjs
 * saves it as .local/films/<name>/plan.json for live.mjs and mix.mjs.
 */

export const FPS = 30;
const fr = (t: number) => Math.round(t * FPS);

export interface PlannedScene {
  id: string;
  index: number;
  kind: Scene['kind'];
  f0: number;
  f1: number;
  in: Transition;
  /** Rendered by the 3D renderer (main.ts), played in the real game (live.mjs), or drawn in 2D only. */
  render: '3d' | 'live' | '2d';
}

export interface Plan {
  name: string;
  fps: number;
  frames: number;
  track: Film['track'];
  scenes: PlannedScene[];
  /** The live scenes with what live.mjs needs. */
  live: { id: string; frames: number; from: number; script: string; room: string; as?: string; params: unknown; roomInfo: Film['rooms'][string] }[];
  cues: SoundCue[];
  rooms: Film['rooms'];
  players: readonly string[];
}

export const INK_COVER = 6;
export const INK_REVEAL = 7;
export const PIXEL_COVER = 7;
export const PIXEL_REVEAL = 9;

/** When the stickers of a stickers scene slap on: quicker and quicker towards its end (seconds). */
export function stickerTimes(s: Extract<Scene, { kind: 'stickers' }>): number[] {
  const n = s.stickers.length;
  return s.stickers.map((_, i) => {
    const u = 1 - (1 - (i + 1) / (n + 1)) ** 1.6;
    return s.from + 0.2 + u * (s.to - s.from - 0.35);
  });
}

export function plan(film: Film): Plan {
  const scenes = film.scenes.map((s, index): PlannedScene => {
    const render = s.kind === 'live' ? 'live' : s.kind === 'drawing' || s.kind === 'stickers' ? '2d' : '3d';
    return { id: `${String(index).padStart(2, '0')}-${s.kind}`, index, kind: s.kind, f0: fr(s.from), f1: fr(s.to), in: s.in ?? 'cut', render };
  });
  // Scenes meet frame to frame: a gap or an overlap is a mistake in the film.
  for (let i = 1; i < scenes.length; i++) {
    if (scenes[i]!.f0 !== scenes[i - 1]!.f1) throw new Error(`${scenes[i]!.id} starts at frame ${scenes[i]!.f0}, the scene before ends at ${scenes[i - 1]!.f1}`);
  }
  const frames = fr(film.duration);
  if (scenes.at(-1)!.f1 !== frames) throw new Error(`the last scene ends at frame ${scenes.at(-1)!.f1}, the film at ${frames}`);

  const cues: SoundCue[] = [];
  const at = (t: number, name: string, vol = 1) => {
    // The pen: a film can make it quieter or silent (penSound null).
    if (name === 'scratch') {
      if (film.penSound === null) return;
      if (film.penSound) name = film.penSound;
    }
    cues.push([Math.max(0, t), name, vol]);
  };
  film.scenes.forEach((s, i) => {
    const p = scenes[i]!;
    // Transitions.
    if (i > 0 && p.in === 'ink') at((p.f0 - INK_COVER) / FPS, film.transitionSounds?.ink ?? 'whooshLow', 0.85);
    if (i > 0 && p.in === 'pixel') at((p.f0 - 6) / FPS, film.transitionSounds?.pixel ?? 'glitch', film.transitionSounds?.pixel ? 0.8 : 0.35);
    if (s.tag) at(s.from + 8 / FPS, 'click', 0.5);
    for (const o of s.overlay ?? []) {
      if (o.type === 'write') at(o.at + 0.03, 'scratch', 0.65);
      if (o.type === 'card' && o.at >= s.from) at(o.at, 'scratch', 0.6);
      if (o.type === 'pill') at(o.at, o.ink ? 'confirm' : 'click', o.ink ? 0.7 : 0.5);
    }
    switch (s.kind) {
      case 'assemble':
        s.parts.forEach((t, k) => at(t, `drop${(k % 4) + 1}`, 0.9));
        break;
      case 'temper':
        s.tempers.forEach(([, , t], k) => at(t, `select${(k % 4) + 2}`, 0.8));
        break;
      case 'room':
        (s.build ?? []).forEach(([t], k) => at(t, `impact${k % 5}`, 0.6));
        break;
      case 'drawing':
        for (let r = 0; r < 7; r++) at(s.from + 0.15 + r * ((s.to - s.from - 0.6) / 7), `scratch`, 0.45);
        break;
      case 'stickers':
        stickerTimes(s).forEach((t, k) => at(t, k % 2 ? `bookPlace${(k % 3) + 1}` : `impact${k % 5}`, 0.75));
        break;
      case 'live':
        if (s.script === 'editor') {
          const e = s.params as { open: number; growFrom?: number; growTo?: number; duplicate?: number };
          at(e.open, 'open', 0.7);
          at(e.open + 0.05, 'select1', 0.5);
          if (e.growFrom !== undefined && e.growTo !== undefined) for (let k = 0; k < 6; k++) at(e.growFrom + 0.1 + k * ((e.growTo - e.growFrom) / 6), 'tick', 0.35);
          if (e.duplicate !== undefined) at(e.duplicate, 'maximize', 0.7);
        }
        if (s.script === 'guestbook' && 'show' in s.params) s.params.show.forEach((t, k) => at(t + 0.07, k < 3 ? `bookFlip${k + 1}` : 'bookPlace1', 0.85));
        break;
    }
    for (const c of s.sfx ?? []) cues.push(c);
  });

  const live = film.scenes.flatMap((s, i) =>
    s.kind === 'live' ? [{ id: scenes[i]!.id, frames: scenes[i]!.f1 - scenes[i]!.f0, from: s.from, script: s.script, room: s.room, as: s.as, params: s.params, roomInfo: film.rooms[s.room]! }] : [],
  );
  return { name: film.name, fps: FPS, frames, track: film.track, scenes, live, cues: cues.sort((a, b) => a[0] - b[0]), rooms: film.rooms, players: film.players };
}
