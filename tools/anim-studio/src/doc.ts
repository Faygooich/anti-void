import type { TuningTable } from '../../../src/game/character/emoteTable';
import type { EmoteClip, StyleClip } from '../../../src/game/character/keyed/clip';
import type { AnimationProfile } from '../../../src/types/character';
import type { StoredPose } from './clipEdit';

export interface PoseEntry {
  name: string;
  pose: StoredPose;
}

/**
 * Everything the studio edits, saved into src/content/anim: profiles.json, tuning.json,
 * emotes/<id>.json, styles/<id>.json and poses.json.
 */
export interface Doc {
  profiles: AnimationProfile[];
  tuning: TuningTable;
  emotes: EmoteClip[];
  styles: StyleClip[];
  poses: PoseEntry[];
}

export interface History {
  past: Doc[];
  present: Doc;
  future: Doc[];
  /** Edits with the same key in quick succession (one slider drag) merge into one undo step. */
  lastKey: string | null;
  lastAt: number;
}

const MERGE_MS = 900;
const MAX_UNDO = 200;

export type HistoryAction =
  | { type: 'edit'; key: string; fn: (d: Doc) => Doc }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'reset'; doc: Doc };

export function initHistory(doc: Doc): History {
  return { past: [], present: doc, future: [], lastKey: null, lastAt: 0 };
}

export function historyReducer(h: History, a: HistoryAction): History {
  switch (a.type) {
    case 'edit': {
      const next = a.fn(h.present);
      if (next === h.present) return h;
      const now = performance.now();
      const merge = a.key === h.lastKey && now - h.lastAt < MERGE_MS;
      return {
        past: merge ? h.past : [...h.past, h.present].slice(-MAX_UNDO),
        present: next,
        future: [],
        lastKey: a.key,
        lastAt: now,
      };
    }
    case 'undo': {
      const prev = h.past[h.past.length - 1];
      if (!prev) return h;
      return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future], lastKey: null, lastAt: 0 };
    }
    case 'redo': {
      const [next, ...rest] = h.future;
      if (!next) return h;
      return { past: [...h.past, h.present], present: next, future: rest, lastKey: null, lastAt: 0 };
    }
    case 'reset':
      return initHistory(a.doc);
  }
}

/** Tuning without no-op entries (speed 1, strength 1, no ease), so the file only lists real tweaks. */
export function cleanTuning(t: TuningTable): TuningTable {
  const out: TuningTable = {};
  for (const [id, v] of Object.entries(t) as [keyof TuningTable, NonNullable<TuningTable[keyof TuningTable]>][]) {
    const e = { ...v };
    if (e.speed === 1) delete e.speed;
    if (e.amp === 1) delete e.amp;
    if (e.ease === undefined) delete e.ease;
    if (Object.keys(e).length) out[id] = e;
  }
  return out;
}

export const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
