import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { TAU } from '../../../src/game/character/animMath';
import type { AnimPin, Pose } from '../../../src/game/character/CharacterAnimator';
import type { EmoteTuning, TuningTable } from '../../../src/game/character/emoteTable';
import { emoteClipSchema, styleClipSchema, type Anchor, type ClipEvent, type EmoteClip, type LimbKey, type ScalarChannel, type StyleClip } from '../../../src/game/character/keyed/clip';
import { gaitPhase, limbHint, solveLimbKey, targetFor } from '../../../src/game/character/keyed/evaluate';
import { MOTION_STYLES } from '../../../src/game/character/motionStyles';
import { solve } from '../../../src/game/character/poseKit';
import { readSubspace } from '../../../src/fileformat/readSubspace';
import { createDefaultCharacter } from '../../../src/model/character';
import { makeAnimationProfileSchema } from '../../../src/model/schemas';
import type { AssetStore } from '../../../src/storage/AssetStore';
import { CODE_EMOTE_IDS, CODE_MOTION_STYLE_IDS, type AnimationProfile, type CharacterData, type CodeMotionStyleId, type EmoteId } from '../../../src/types/character';
import { readContent, readDir, removeContent, saveContent } from './api';
import { bakeEmote } from './bake';
import {
  capturePose,
  channelsWithTracks,
  clipDuration,
  clipPeriod,
  findEmote,
  findStyle,
  freeId,
  getTrack,
  isLimb,
  keyAt,
  keyTimes,
  mirrorPose,
  moveKeys,
  newEmote,
  newStyle,
  pastePose,
  refsAt,
  removeKeys,
  removeTrack,
  sameRef,
  sampleStored,
  setCurve,
  setMode,
  snapStep,
  snapTime,
  targetTracks,
  updateTracks,
  upsertLimb,
  upsertScalar,
  type Channel,
  type EditTarget,
  type GaitPartId,
  type KeyRef,
  type StoredLimb,
  type StoredPose,
} from './clipEdit';
import { ChannelPanel, EmoteClipProps, EventPanel, KeyPanel, PoseTools, StyleClipProps } from './ClipPanels';
import { cleanTuning, historyReducer, initHistory, same, type Doc, type PoseEntry } from './doc';
import { Handles, type HandleActions } from './Handles';
import { CodeEmoteInspector, CodeStyleInspector, ProfileInspector } from './inspectors';
import { codeEmote, codeStyleName, CODE_STYLES, emoteGroups, emoteName, emoteOwners, isCodeEmote } from './meta';
import { keyLimb, keyScalar, limbTip, limbValue } from './poseEdit';
import { StudioStage, type StageSettings } from './stage';
import { Timeline } from './Timeline';
import { Check, Seg } from './ui';

const DRAFT_KEY = 'anim-studio.draft.v2';
const CHARACTERS_KEY = 'anim-studio.characters';
const SETTINGS_KEY = 'anim-studio.settings';
const WHITE_ID = 'studio-white';
const ID_RE = /^[a-zA-Z][a-zA-Z0-9]{0,39}$/;

type Selection = { kind: 'profile'; id: string } | { kind: 'emote'; id: string } | { kind: 'style'; id: string };

function load<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

function store(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A full or blocked storage only loses the draft; the studio keeps working.
  }
}

const white = (): CharacterData => ({ ...createDefaultCharacter('Белая'), id: WHITE_ID });
const byId = <T extends { id: string }>(list: readonly T[]) => [...list].sort((a, b) => a.id.localeCompare(b.id));

export function App(props: { assets: AssetStore }) {
  const [saved, setSaved] = useState<Doc | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      readContent<AnimationProfile[]>('profiles.json'),
      readContent<TuningTable>('tuning.json'),
      readDir<EmoteClip>('emotes'),
      readDir<StyleClip>('styles'),
      readContent<PoseEntry[]>('poses.json'),
    ])
      .then(([profiles, tuning, emotes, styles, poses]) => {
        if (!profiles) throw new Error('src/content/anim/profiles.json не найден');
        setSaved({ profiles, tuning: tuning ?? {}, emotes: byId(Object.values(emotes)), styles: byId(Object.values(styles)), poses: poses ?? [] });
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <div className="boot">Не удалось загрузить данные: {error}</div>;
  if (!saved) return <div className="boot">Загрузка…</div>;
  return <Studio assets={props.assets} initialSaved={saved} />;
}

function Studio(props: { assets: AssetStore; initialSaved: Doc }) {
  const [saved, setSaved] = useState(props.initialSaved);
  const [history, dispatch] = useReducer(historyReducer, props.initialSaved, (disk) => {
    const draft = load<Doc>(DRAFT_KEY);
    return initHistory(draft && !same(draft, disk) ? { ...disk, ...draft } : disk);
  });
  const doc = history.present;
  const docRef = useRef(doc);
  docRef.current = doc;
  const [notice, setNotice] = useState<string | null>(() => {
    const draft = load<Doc>(DRAFT_KEY);
    return draft && !same(draft, props.initialSaved) ? 'Восстановлен несохранённый черновик.' : null;
  });
  const [selection, setSelection] = useState<Selection>({ kind: 'profile', id: props.initialSaved.profiles[0]!.id });
  /** The temperament the preview wears; follows the selection. */
  const [profileId, setProfileId] = useState(props.initialSaved.profiles[0]!.id);
  const [part, setPart] = useState<GaitPartId>('idle');
  const [characters, setCharacters] = useState<CharacterData[]>(() => load<CharacterData[]>(CHARACTERS_KEY) ?? [white()]);
  const [settings, setSettings] = useState<StageSettings>(() => ({
    speed: 1,
    compare: false,
    gameBackground: false,
    repeat: true,
    ...load<Partial<StageSettings>>(SETTINGS_KEY),
    demo: 'idle',
  }));
  const [filter, setFilter] = useState('');
  const [busy, setBusy] = useState(false);

  // Timeline state.
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [sel, setSel] = useState<KeyRef[]>([]);
  const selRef = useRef(sel);
  selRef.current = sel;
  const [selEvent, setSelEvent] = useState<number | null>(null);
  const [onion, setOnion] = useState(true);
  const [envelope, setEnvelope] = useState(false);
  const [clipboard, setClipboard] = useState<StoredPose | null>(null);

  // ─── Preview ────────────────────────────────────────────────────────────────────────────────
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<StudioStage | null>(null);
  const stageRef = useRef<StudioStage | null>(null);
  useEffect(() => {
    const s = new StudioStage(canvasRef.current!, overlayRef.current!, props.assets);
    stageRef.current = s;
    setStage(s);
    return () => {
      s.dispose();
      stageRef.current = null;
    };
  }, [props.assets]);

  // What is being keyframed, if anything.
  const target: EditTarget | null = useMemo(() => {
    if (selection.kind === 'emote' && findEmote(doc, selection.id)) return { kind: 'emote', id: selection.id };
    if (selection.kind === 'style' && findStyle(doc, selection.id)) return { kind: 'style', id: selection.id, part };
    return null;
  }, [selection, doc, part]);
  const targetKey = target ? `${target.kind}:${target.id}:${target.kind === 'style' ? target.part : ''}` : '';
  const tracks = target ? targetTracks(doc, target) : null;
  const duration = target ? clipDuration(doc, target) : 1;
  const period = target ? clipPeriod(doc, target) : null;
  const step = target ? snapStep(target) : 1 / 30;
  const clip = target?.kind === 'emote' ? findEmote(doc, target.id) : undefined;
  const styleClip = target?.kind === 'style' ? findStyle(doc, target.id) : undefined;

  const baseProfile = doc.profiles.find((p) => p.id === profileId) ?? doc.profiles[0]!;
  // Editing a style the worn temperament doesn't have: wear it anyway.
  const wornStyle = selection.kind === 'style' ? selection.id : null;
  const profile = useMemo(
    () => (wornStyle && baseProfile.style !== wornStyle ? ({ ...baseProfile, style: wornStyle } as AnimationProfile) : baseProfile),
    [baseProfile, wornStyle],
  );
  const savedBase = saved.profiles.find((p) => p.id === profile.id) ?? baseProfile;
  const savedProfile = useMemo(() => (wornStyle ? ({ ...savedBase, style: wornStyle } as AnimationProfile) : savedBase), [savedBase, wornStyle]);

  useEffect(() => stage?.setSettings(settings), [stage, settings]);
  useEffect(() => stage?.setCharacters(characters), [stage, characters]);
  useEffect(() => stage?.setProfiles(profile, savedProfile), [stage, profile, savedProfile]);
  useEffect(() => stage?.setTables(doc, saved), [stage, doc.tuning, doc.emotes, doc.styles, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => stage?.setLockFacing(!!target), [stage, target]);

  useEffect(() => store(CHARACTERS_KEY, characters), [characters]);
  useEffect(() => store(SETTINGS_KEY, { ...settings, demo: undefined }), [settings]);
  useEffect(() => {
    const t = setTimeout(() => (same(doc, saved) ? localStorage.removeItem(DRAFT_KEY) : store(DRAFT_KEY, doc)), 400);
    return () => clearTimeout(t);
  }, [doc, saved]);

  // A new clip or part starts paused at 0 with nothing selected; style parts pick their demo.
  useEffect(() => {
    setTime(0);
    setSel([]);
    setSelEvent(null);
    setPlaying(false);
    if (target?.kind === 'style') setSettings((s) => ({ ...s, demo: target.part }));
    else if (target) setSettings((s) => ({ ...s, demo: 'idle' }));
  }, [targetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The clocks for a moment of the edited clip. */
  const pinAt = useCallback(
    (t: number, full: boolean): AnimPin | null => {
      if (!target) return null;
      if (target.kind === 'emote') return { emote: { id: target.id as EmoteId, t, full } };
      if (target.part === 'idle') return { idleT: t };
      return { phase: t * TAU, idleT: 0 };
    },
    [target],
  );

  // Paused on a clip: hold the clocks at the playhead; onion skins at the neighbouring keys.
  useEffect(() => {
    if (!stage) return;
    const pin = target && !playing ? pinAt(time, !envelope) : null;
    stage.setPin(pin);
    if (target && tracks && !playing && onion) {
      const times = keyTimes(tracks);
      const prev = [...times].reverse().find((t) => t < time - 1e-3);
      const next = times.find((t) => t > time + 1e-3);
      stage.setOnion([prev, next].filter((t): t is number => t !== undefined).map((t) => pinAt(t, !envelope)!));
    } else stage.setOnion([]);
  }, [stage, target, playing, time, envelope, onion, tracks, pinAt]);

  // Playing a clip: emotes start over; gaits just run.
  useEffect(() => {
    if (playing && target?.kind === 'emote') stage?.playEmote(target.id as EmoteId);
    if (!playing && target?.kind === 'emote') stage?.stopEmote();
  }, [playing, targetKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const readPlayTime = useCallback((): number | null => {
    const main = stageRef.current?.main;
    if (!main || !target) return null;
    const c = main.clock;
    if (target.kind === 'emote') return c.emote === target.id ? (period ? c.emoteT % period : Math.min(c.emoteT, duration)) : null;
    if (target.part === 'idle') return c.idleT % duration;
    return gaitPhase(c.phase);
  }, [target, period, duration]);

  const pause = useCallback(() => {
    if (!playing) return;
    const t = readPlayTime();
    setPlaying(false);
    if (t !== null) setTime(snapTime(t, step));
  }, [playing, readPlayTime, step]);

  const play = useCallback((id: EmoteId) => stageRef.current?.playEmote(id), []);

  const select = (s: Selection) => {
    setSelection(s);
    if (s.kind === 'profile') setProfileId(s.id);
    else if (s.kind === 'emote') {
      // Show an emote on its own temperament (its gait and stance), unless the current one has it.
      const owners = emoteOwners(doc.profiles, s.id as EmoteId);
      if (owners.length && !owners.some((p) => p.id === profileId)) setProfileId(owners[0]!.id);
      if (!findEmote(doc, s.id)) play(s.id as EmoteId);
    } else {
      const owner = doc.profiles.find((p) => p.style === s.id);
      if (owner) setProfileId(owner.id);
    }
  };

  // ─── Editing ────────────────────────────────────────────────────────────────────────────────
  const editDoc = useCallback((key: string, fn: (d: Doc) => Doc) => dispatch({ type: 'edit', key, fn }), []);
  const editProfile = (id: string, key: string, fn: (p: AnimationProfile) => AnimationProfile) =>
    editDoc(`profile:${id}:${key}`, (d) => ({ ...d, profiles: d.profiles.map((p) => (p.id === id ? fn(p) : p)) }));
  const editTuning = (id: EmoteId, key: string, fn: (t: EmoteTuning) => EmoteTuning) =>
    editDoc(`tuning:${id}:${key}`, (d) => ({ ...d, tuning: { ...d.tuning, [id]: fn(d.tuning[id] ?? {}) } }));
  const editTracks = useCallback(
    (key: string, fn: Parameters<typeof updateTracks>[2]) => {
      if (target) editDoc(`tracks:${key}`, (d) => updateTracks(d, target, fn));
    },
    [target, editDoc],
  );
  const editEmote = (patch: Partial<EmoteClip>, key = 'props') =>
    target?.kind === 'emote' && editDoc(`clip:${target.id}:${key}`, (d) => ({ ...d, emotes: d.emotes.map((c) => (c.id === target.id ? { ...c, ...patch } : c)) }));
  const editStyle = (patch: Partial<StyleClip>, key = 'props') =>
    target?.kind === 'style' && editDoc(`style:${target.id}:${key}`, (d) => ({ ...d, styles: d.styles.map((c) => (c.id === target.id ? { ...c, ...patch } : c)) }));
  const editEvents = (fn: (evs: ClipEvent[]) => ClipEvent[], key: string) => clip && editEmote({ events: fn(clip.events).sort((a, b) => a.t - b.t) }, key);

  /** The live pose, rig and facing of the first Матия (for keying what you see). */
  const live = () => {
    const main = stageRef.current?.main;
    const pose = main?.pose;
    return main && pose ? { main, pose, rig: main.rig, F: main.artForward } : null;
  };

  const keyScalarShown = (ch: ScalarChannel, shown: number, next: number, key: string) => {
    const l = live();
    if (!l) return;
    pause();
    editTracks(key, (tr) => keyScalar(tr, ch, time, period, shown, next, l.F));
  };

  const handleActions: HandleActions = {
    limb(limb, point, anchor, drag) {
      const l = live();
      if (!l || !tracks) return;
      pause();
      const old = keyAt(tracks, limb, time) as LimbKey | undefined;
      const flip = !!old?.target?.flip;
      const s = solve(l.rig[limb], point, limbHint(limb, l.F, flip), l.F);
      const lean = limb.startsWith('leg') ? l.pose.bodyRot * l.pose.plantLegs : 0;
      const next = { angle: s.angle + lean, bend: s.bend, scale: s.scale };
      // Snapped onto an anchor: aim there; dragged on from an aimed key: stay on its anchor.
      const keep = anchor ?? old?.target?.anchor ?? null;
      const target = keep ? { anchor: keep, ...targetFor(l.rig, keep, point, l.F), ...(flip ? { flip } : {}) } : null;
      editTracks(`drag${drag}`, (tr) => keyLimb(tr, limb, time, period, limbValue(l.pose, limb), next, l.F, target));
    },
    rotate(ch, delta, drag) {
      const l = live();
      if (!l) return;
      const shown = l.pose[ch];
      keyScalarShown(ch, shown, shown + delta * l.F, `drag${drag}`);
    },
    lift(delta, drag) {
      const l = live();
      if (!l) return;
      keyScalarShown('bodyY', l.pose.bodyY, l.pose.bodyY + delta, `drag${drag}`);
    },
  };

  const onChannelScalar = (ch: Channel, shown: number, next: number) => !isLimb(ch) && keyScalarShown(ch, shown, next, `ch:${ch}`);
  const onChannelLimb = (ch: Channel, field: 'angle' | 'bend' | 'scale', value: number) => {
    const l = live();
    if (!l || !isLimb(ch)) return;
    pause();
    const shown = limbValue(l.pose, ch);
    editTracks(`ch:${ch}:${field}`, (tr) => keyLimb(tr, ch, time, period, shown, { ...shown, [field]: value }, l.F, null));
  };

  /** Keys every tracked channel at the playhead with what it shows there (holds the pose). */
  const keyAll = () => {
    const l = live();
    if (!l || !tracks) return;
    editTracks('keyall', (tr) => {
      let out = tr;
      for (const ch of channelsWithTracks(tr)) {
        const v = sampleStored(tr, ch, time, period, l.rig, l.F);
        if (v === null) continue;
        out = isLimb(ch) ? upsertLimb(out, ch, { t: time, ...(v as StoredLimb) }) : upsertScalar(out, ch as ScalarChannel, time, v as number);
      }
      return out;
    });
  };

  const toggleKey = (ch: Channel) => {
    const l = live();
    if (!l || !tracks) return;
    pause();
    if (keyAt(tracks, ch, time)) return editTracks('toggle', (tr) => removeKeys(tr, [{ ch, t: time }]));
    editTracks('toggle', (tr) => {
      const v = sampleStored(tr, ch, time, period, l.rig, l.F);
      if (isLimb(ch)) {
        if (v !== null) return upsertLimb(tr, ch, { t: time, ...(v as StoredLimb) });
        const shown = limbValue(l.pose, ch);
        return keyLimb(tr, ch, time, period, shown, shown, l.F, null);
      }
      if (v !== null) return upsertScalar(tr, ch, time, v as number);
      const shown = l.pose[ch] as number;
      return keyScalar(tr, ch, time, period, shown, shown, l.F);
    });
  };

  const copyPose = () => {
    const l = live();
    if (!l || !tracks) return;
    setClipboard(capturePose(tracks, time, period, l.rig, l.F));
    setNotice('Поза скопирована.');
  };
  const pastePoseHere = (pose: StoredPose | null = clipboard) => pose && editTracks('paste', (tr) => pastePose(tr, pose, time));
  const mirrorHere = () => {
    const l = live();
    if (!l || !tracks) return;
    editTracks('mirror', (tr) => pastePose(tr, mirrorPose(capturePose(tr, time, period, l.rig, l.F)), time));
  };
  const deleteSelected = () => {
    if (selEvent !== null && clip) {
      editEvents((evs) => evs.filter((_, i) => i !== selEvent), 'event-del');
      setSelEvent(null);
      return;
    }
    if (!sel.length) return;
    editTracks('delete', (tr) => removeKeys(tr, sel));
    setSel([]);
  };
  const moveSelection = (dt: number, drag: number) => {
    if (selEvent !== null && clip) {
      editEvents((evs) => evs.map((ev, i) => (i === selEvent ? { ...ev, t: Math.max(0, Math.min(duration, Number((ev.t + dt).toFixed(4)))) } : ev)), `move${drag}`);
      return;
    }
    const refs = selRef.current;
    if (!refs.length || !target) return;
    // The new selection comes from the same computation the edit makes.
    const cur = targetTracks(docRef.current, target);
    if (!cur) return;
    const moved = moveKeys(cur, refs, dt, duration);
    editDoc(`tracks:move${drag}`, (d) => updateTracks(d, target, (tr) => moveKeys(tr, refs, dt, duration).tracks));
    selRef.current = moved.refs;
    setSel(moved.refs);
  };

  const setAnchor = (ref: KeyRef, anchor: Anchor | null) => {
    const l = live();
    if (!l || !tracks || !isLimb(ref.ch)) return;
    const key = keyAt(tracks, ref.ch, ref.t) as LimbKey | undefined;
    if (!key) return;
    const lean = ref.ch.startsWith('leg') ? l.pose.bodyRot * l.pose.plantLegs : 0;
    const solved = solveLimbKey(key, ref.ch, l.rig, l.F, lean);
    // Where the hand is drawn (legs are straightened against the torso's tilt).
    const tip = limbTip(l.rig, ref.ch, { ...solved, angle: solved.angle - lean });
    const limb = ref.ch;
    editTracks('anchor', (tr) =>
      upsertLimb(tr, limb, {
        ...key,
        angle: Number((solved.angle * l.F).toFixed(4)),
        bend: Number((solved.bend * l.F).toFixed(4)),
        target: anchor ? { anchor, ...roundPt(targetFor(l.rig, anchor, tip, l.F)) } : undefined,
      }),
    );
  };

  // ─── Temperaments: create, copy, order, rename, delete ──────────────────────────────────────
  const addProfile = (from: AnimationProfile | null) => {
    const id = freeId(from ? `${from.id}Copy` : 'newTemper', doc.profiles.map((p) => p.id));
    const base = from ?? doc.profiles[0]!;
    const fresh: AnimationProfile = from
      ? { ...from, id, name: { ru: `${from.name.ru} (копия)`, en: `${from.name.en} (copy)` } }
      : {
          ...base,
          id,
          name: { ru: 'Новый темперамент', en: 'New temperament' },
          description: { ru: 'Опиши характер одной фразой.', en: 'Describe the temperament in one line.' },
          emotes: [],
          idleGags: undefined,
          style: undefined,
        };
    const at = from ? doc.profiles.indexOf(from) + 1 : doc.profiles.length;
    editDoc('add-profile', (d) => ({ ...d, profiles: [...d.profiles.slice(0, at), fresh, ...d.profiles.slice(at)] }));
    setSelection({ kind: 'profile', id });
    setProfileId(id);
  };
  const moveProfile = (id: string, delta: -1 | 1) =>
    editDoc(`order:${id}`, (d) => {
      const i = d.profiles.findIndex((p) => p.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= d.profiles.length) return d;
      const list = [...d.profiles];
      [list[i], list[j]] = [list[j]!, list[i]!];
      return { ...d, profiles: list };
    });
  const renameProfile = (from: string, to: string) => {
    if (from === to) return;
    if (!ID_RE.test(to) || doc.profiles.some((p) => p.id === to)) {
      setNotice(`id «${to}» не подходит: латиница и цифры, с буквы, и не занят.`);
      return;
    }
    editDoc('rename-profile', (d) => ({ ...d, profiles: d.profiles.map((p) => (p.id === from ? { ...p, id: to } : p)) }));
    setSelection({ kind: 'profile', id: to });
    setProfileId(to);
  };
  const deleteProfile = (p: AnimationProfile) => {
    const wasSaved = saved.profiles.some((q) => q.id === p.id);
    const fallback = doc.profiles.find((q) => q.id !== p.id)!;
    if (wasSaved && !window.confirm(`Удалить «${p.name.ru}»? У Матий игроков с этим темпераментом он сменится на «${doc.profiles[0]!.id === p.id ? fallback.name.ru : doc.profiles[0]!.name.ru}».`)) return;
    editDoc('delete-profile', (d) => ({ ...d, profiles: d.profiles.filter((q) => q.id !== p.id) }));
    setSelection({ kind: 'profile', id: fallback.id });
    setProfileId(fallback.id);
  };
  /** The project's rules for temperaments that the tests check, shown before they fail. */
  const profileWarnings = (p: AnimationProfile): string[] => {
    const out: string[] = [];
    if (p.style && p.emotes.length !== 4) out.push(`У темпераментов со стилем по 4 эмоута на клавишах — сейчас ${p.emotes.length}.`);
    if (p.style) {
      for (const e of [...p.emotes, ...(p.idleGags ?? [])]) {
        const other = doc.profiles.find((q) => q.id !== p.id && q.style && [...q.emotes, ...(q.idleGags ?? [])].includes(e));
        if (other) out.push(`«${emoteName(e, doc.emotes)}» уже у «${other.name.ru}» — у темпераментов со стилем эмоуты свои.`);
      }
    }
    if (!p.emotes.length) out.push('Нет эмоутов на клавишах 1–4.');
    return out;
  };

  // ─── Clips: create, bake, rename, delete ────────────────────────────────────────────────────
  const allEmoteIds = () => [...CODE_EMOTE_IDS, ...doc.emotes.map((c) => c.id)];
  const allStyleIds = () => [...CODE_MOTION_STYLE_IDS, ...doc.styles.map((c) => c.id)];

  const addEmote = () => {
    const id = freeId('newEmote', allEmoteIds());
    editDoc('add-emote', (d) => ({ ...d, emotes: byId([...d.emotes, newEmote(id, 'Новый эмоут')]) }));
    setSelection({ kind: 'emote', id });
  };
  const addStyle = (base: string | null, sameId: boolean) => {
    const id = sameId && base ? base : freeId(base ? `${base}2` : 'newStyle', allStyleIds());
    const name = base ? `${codeStyleName(doc.profiles, base)}${sameId ? '' : ' (новый)'}` : 'Новый стиль';
    editDoc('add-style', (d) => ({ ...d, styles: byId([...d.styles, newStyle(id, name, base)]) }));
    setSelection({ kind: 'style', id });
    setPart('idle');
  };
  const bake = (id: EmoteId) => {
    if (!isCodeEmote(id)) return;
    const clip = bakeEmote(id, { ru: emoteName(id), en: emoteName(id) });
    editDoc('bake', (d) => ({ ...d, emotes: byId([...d.emotes.filter((c) => c.id !== id), clip]) }));
    setNotice(`«${emoteName(id)}» запечён: ${channelsWithTracks(clip.tracks).length} дорожек, ${keyTimes(clip.tracks).length} моментов с ключами.`);
  };
  const renameClip = (kind: 'emote' | 'style', from: string, to: string) => {
    if (from === to) return;
    const taken = kind === 'emote' ? allEmoteIds() : allStyleIds();
    if (!ID_RE.test(to) || taken.includes(to)) {
      setNotice(`id «${to}» не подходит: латиница и цифры, с буквы, и не занят.`);
      return;
    }
    if (kind === 'emote' && isCodeEmote(from)) {
      setNotice('Запечённая замена кодового эмоута живёт под его id.');
      return;
    }
    if (kind === 'style' && (CODE_MOTION_STYLE_IDS as readonly string[]).includes(from)) {
      setNotice('Ключи поверх кодового стиля живут под его id.');
      return;
    }
    editDoc('rename', (d) => {
      const swap = (x: string) => (x === from ? to : x);
      const profiles = d.profiles.map((p) =>
        kind === 'emote'
          ? ({ ...p, emotes: p.emotes.map(swap), ...(p.idleGags ? { idleGags: p.idleGags.map(swap) } : {}) } as AnimationProfile)
          : ({ ...p, ...(p.style ? { style: swap(p.style) } : {}) } as AnimationProfile),
      );
      if (kind === 'emote') {
        const tuning = { ...d.tuning } as Record<string, EmoteTuning>;
        if (tuning[from]) {
          tuning[to] = tuning[from]!;
          delete tuning[from];
        }
        return { ...d, profiles, tuning: tuning as TuningTable, emotes: byId(d.emotes.map((c) => (c.id === from ? { ...c, id: to } : c))) };
      }
      return { ...d, profiles, styles: byId(d.styles.map((c) => (c.id === from ? { ...c, id: to } : c))) };
    });
    setSelection({ kind, id: to });
  };
  const deleteClip = (kind: 'emote' | 'style', id: string) => {
    const keepsId = kind === 'emote' ? isCodeEmote(id) : (CODE_MOTION_STYLE_IDS as readonly string[]).includes(id);
    editDoc('delete-clip', (d) => {
      const profiles = keepsId
        ? d.profiles
        : d.profiles.map((p) =>
            kind === 'emote'
              ? ({ ...p, emotes: p.emotes.filter((x) => x !== id), ...(p.idleGags ? { idleGags: p.idleGags.filter((x) => x !== id) } : {}) } as AnimationProfile)
              : p.style === id
                ? ({ ...p, style: undefined } as AnimationProfile)
                : p,
          );
      return kind === 'emote' ? { ...d, profiles, emotes: d.emotes.filter((c) => c.id !== id) } : { ...d, profiles, styles: d.styles.filter((c) => c.id !== id) };
    });
    if (!keepsId) setSelection({ kind: 'profile', id: profileId });
  };

  // ─── Saving ─────────────────────────────────────────────────────────────────────────────────
  const cleanDoc = useMemo(() => cleanTuning(doc.tuning), [doc.tuning]);
  const cleanSaved = useMemo(() => cleanTuning(saved.tuning), [saved.tuning]);
  const dirtyProfiles = useMemo(() => new Set(doc.profiles.filter((p) => !same(p, saved.profiles.find((q) => q.id === p.id))).map((p) => p.id)), [doc.profiles, saved.profiles]);
  const dirtyEmotes = useMemo(() => {
    const ids = new Set([...Object.keys(cleanDoc), ...Object.keys(cleanSaved), ...doc.emotes.map((c) => c.id), ...saved.emotes.map((c) => c.id)]);
    return new Set(
      [...ids].filter((id) => !same(cleanDoc[id as EmoteId], cleanSaved[id as EmoteId]) || !same(findEmote(doc, id), saved.emotes.find((c) => c.id === id))),
    );
  }, [cleanDoc, cleanSaved, doc, saved.emotes]);
  const dirtyStyles = useMemo(() => {
    const ids = new Set([...doc.styles.map((c) => c.id), ...saved.styles.map((c) => c.id)]);
    return new Set([...ids].filter((id) => !same(findStyle(doc, id), saved.styles.find((c) => c.id === id))));
  }, [doc, saved.styles]);
  const posesDirty = !same(doc.poses, saved.poses);
  const profilesDirty = !same(doc.profiles, saved.profiles);
  const dirtyCount = dirtyProfiles.size + dirtyEmotes.size + dirtyStyles.size + (posesDirty ? 1 : 0);
  const dirty = dirtyCount > 0 || profilesDirty;

  const save = useCallback(async () => {
    if (busy) return;
    const d = docRef.current;
    const emoteIds = [...new Set([...CODE_EMOTE_IDS, ...d.emotes.map((c) => c.id)])] as [string, ...string[]];
    const styleIds = [...new Set([...CODE_MOTION_STYLE_IDS, ...d.styles.map((c) => c.id)])] as [string, ...string[]];
    const profileSchema = makeAnimationProfileSchema(emoteIds, styleIds);
    const problems = [
      ...d.profiles.filter((p) => !profileSchema.safeParse(p).success).map((p) => `темперамент «${p.name.ru}»`),
      ...d.emotes.filter((c) => !emoteClipSchema.safeParse(c).success).map((c) => `эмоут «${c.name.ru}»`),
      ...d.styles.filter((c) => !styleClipSchema.safeParse(c).success).map((c) => `стиль «${c.name.ru}»`),
    ];
    if (problems.length) {
      setNotice(`Не проходит проверку: ${problems.join(', ')} — ничего не сохранено.`);
      return;
    }
    setBusy(true);
    const written: string[] = [];
    try {
      const tuning = cleanTuning(d.tuning);
      if (!same(d.profiles, saved.profiles)) await saveContent('profiles.json', d.profiles).then(() => written.push('profiles.json'));
      if (!same(tuning, cleanTuning(saved.tuning))) await saveContent('tuning.json', tuning).then(() => written.push('tuning.json'));
      if (!same(d.poses, saved.poses)) await saveContent('poses.json', d.poses).then(() => written.push('poses.json'));
      for (const [dir, list, old] of [
        ['emotes', d.emotes, saved.emotes],
        ['styles', d.styles, saved.styles],
      ] as const) {
        for (const c of list) if (!same(c, old.find((o) => o.id === c.id))) await saveContent(`${dir}/${c.id}.json`, c).then(() => written.push(`${dir}/${c.id}.json`));
        for (const o of old) if (!list.some((c) => c.id === o.id)) await removeContent(`${dir}/${o.id}.json`).then(() => written.push(`−${dir}/${o.id}.json`));
      }
      setSaved({ ...d, tuning });
      setNotice(`Сохранено: ${written.join(', ')}. Игра на npm run dev подхватит сразу.`);
    } catch (e) {
      setNotice(`Ошибка сохранения (записано: ${written.join(', ') || 'ничего'}): ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  }, [busy, saved]);

  // ─── Shortcuts ──────────────────────────────────────────────────────────────────────────────
  const keys = useRef({ save, profile, selection, settings, play, target, playing, time, step, duration, tracks });
  keys.current = { save, profile, selection, settings, play, target, playing, time, step, duration, tracks };
  const actions = useRef({ keyAll, copyPose, pastePoseHere, mirrorHere, deleteSelected, pause });
  actions.current = { keyAll, copyPose, pastePoseHere, mirrorHere, deleteSelected, pause };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      const typing = (el instanceof HTMLInputElement && el.type !== 'range' && el.type !== 'checkbox') || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement;
      const k = keys.current;
      const a = actions.current;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.code === 'KeyS') {
        e.preventDefault();
        void k.save();
        return;
      }
      if (typing) return;
      if (mod && e.code === 'KeyZ') {
        e.preventDefault();
        dispatch({ type: e.shiftKey ? 'redo' : 'undo' });
        return;
      }
      if (mod && e.code === 'KeyY') {
        e.preventDefault();
        dispatch({ type: 'redo' });
        return;
      }
      if (k.target && k.settings.demo !== 'drive') {
        const go = (t: number) => {
          a.pause();
          setTime(Math.max(0, Math.min(k.duration, snapTime(t, k.step))));
        };
        const times = k.tracks ? keyTimes(k.tracks) : [];
        if (e.code === 'Space') {
          e.preventDefault();
          if (k.playing) a.pause();
          else setPlaying(true);
        } else if (e.code === 'KeyK' && !mod) a.keyAll();
        else if (e.code === 'KeyM' && !mod) a.mirrorHere();
        else if (mod && e.code === 'KeyC') a.copyPose();
        else if (mod && e.code === 'KeyV') a.pastePoseHere();
        else if (e.code === 'Delete' || e.code === 'Backspace') a.deleteSelected();
        else if (e.code === 'ArrowLeft' && e.shiftKey) go([...times].reverse().find((t) => t < k.time - 1e-3) ?? 0);
        else if (e.code === 'ArrowRight' && e.shiftKey) go(times.find((t) => t > k.time + 1e-3) ?? k.duration);
        else if (e.code === 'ArrowLeft') go(k.time - k.step);
        else if (e.code === 'ArrowRight') go(k.time + k.step);
        else if (e.code === 'Escape') setSel([]);
        else return;
        e.preventDefault();
        return;
      }
      if (!mod && /^Digit[1-4]$/.test(e.code)) {
        const id = k.profile.emotes[Number(e.code.slice(5)) - 1];
        if (id) k.play(id);
      } else if (!mod && e.code === 'Space' && k.settings.demo !== 'drive' && k.selection.kind === 'emote') {
        e.preventDefault();
        k.play(k.selection.id as EmoteId);
      } else if (!mod && e.code === 'Escape') stageRef.current?.stopEmote();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  // Live pose for the channel panel, a few times a second.
  const [livePose, setLivePose] = useState<Pose | null>(null);
  useEffect(() => {
    if (!target) return;
    const id = setInterval(() => {
      const p = stageRef.current?.main?.pose;
      if (p) setLivePose({ ...p });
    }, 120);
    return () => clearInterval(id);
  }, [target]);

  // ─── Characters ─────────────────────────────────────────────────────────────────────────────
  const fileRef = useRef<HTMLInputElement>(null);
  const importFiles = async (files: FileList | null) => {
    if (!files) return;
    for (const file of Array.from(files)) {
      try {
        const res = await readSubspace(file, props.assets);
        if (!res.character) throw new Error('в файле нет Матии');
        const c = res.character;
        setCharacters((list) => [...list.filter((x) => x.id !== c.id), c]);
      } catch (e) {
        setNotice(`${file.name}: ${(e as Error).message}`);
      }
    }
  };

  // ─── Render ─────────────────────────────────────────────────────────────────────────────────
  const q = filter.trim().toLowerCase();
  const match = (...s: string[]) => !q || s.some((x) => x.toLowerCase().includes(q));
  const groups = emoteGroups(doc.profiles, doc.emotes);
  const emoteOptions = groups.flatMap((g) => g.ids.map((id) => ({ value: id as string, label: `${emoteName(id, doc.emotes)} · ${g.title}` })));
  const codeStyles = CODE_STYLES.map((id) => ({ id, name: codeStyleName(doc.profiles, id) }));
  const styleOptions = [
    ...codeStyles.map((s) => ({ value: s.id, label: `${s.name}${findStyle(doc, s.id) ? ' + ключи' : ''} (${s.id})` })),
    ...doc.styles.filter((c) => !CODE_STYLES.includes(c.id)).map((c) => ({ value: c.id, label: `${c.name.ru} (${c.id})` })),
  ];
  const selectedEmoteId = selection.kind === 'emote' ? selection.id : null;

  return (
    <div className={`studio${target ? ' editing' : ''}`}>
      <header className="topbar">
        <strong>Студия анимаций</strong>
        <span className="sep" />
        <button type="button" onClick={() => dispatch({ type: 'undo' })} disabled={!history.past.length} title="Отменить (Ctrl+Z)">
          ↶
        </button>
        <button type="button" onClick={() => dispatch({ type: 'redo' })} disabled={!history.future.length} title="Повторить (Ctrl+Y)">
          ↷
        </button>
        <button type="button" className={dirty ? 'primary' : ''} onClick={() => void save()} disabled={!dirty || busy} title="Записать в src/content/anim (Ctrl+S)">
          {busy ? 'Сохраняю…' : dirty ? `Сохранить (${Math.max(1, dirtyCount)})` : 'Сохранено'}
        </button>
        {dirty && (
          <button type="button" className="ghost" onClick={() => editDoc('revert-all', () => saved)} title="Вернуть всё к сохранённому (можно отменить)">
            Отменить все правки
          </button>
        )}
        {notice && (
          <span className="notice" title={notice}>
            {notice}
            <button type="button" className="ghost" onClick={() => setNotice(null)}>
              ×
            </button>
          </span>
        )}
      </header>

      <aside className="sidebar">
        <input className="search" placeholder="Поиск…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        <div className="list">
          <h4 className="with-add">
            Темпераменты
            <button type="button" className="ghost" onClick={() => addProfile(null)} title="Новый темперамент">
              +
            </button>
          </h4>
          {doc.profiles
            .filter((p) => match(p.name.ru, p.id))
            .map((p) => (
              <button
                key={p.id}
                type="button"
                className={`item${selection.kind === 'profile' && selection.id === p.id ? ' sel' : ''}${profileId === p.id ? ' worn' : ''}`}
                onClick={() => select({ kind: 'profile', id: p.id })}
              >
                {p.name.ru}
                {dirtyProfiles.has(p.id) && <i className="dirty" />}
              </button>
            ))}
          <h4 className="with-add">
            Стили движения
            <button type="button" className="ghost" onClick={() => addStyle(null, false)} title="Новый стиль с нуля">
              +
            </button>
          </h4>
          {[...codeStyles.map((s) => ({ id: s.id, name: s.name })), ...doc.styles.filter((c) => !CODE_STYLES.includes(c.id)).map((c) => ({ id: c.id, name: c.name.ru }))]
            .filter((s) => match(s.name, s.id))
            .map((s) => (
              <button key={s.id} type="button" className={`item${selection.kind === 'style' && selection.id === s.id ? ' sel' : ''}`} onClick={() => select({ kind: 'style', id: s.id })}>
                {s.name}
                {findStyle(doc, s.id) && <small>ключи</small>}
                {dirtyStyles.has(s.id) && <i className="dirty" />}
              </button>
            ))}
          <h4 className="with-add">
            Эмоуты
            <button type="button" className="ghost" onClick={addEmote} title="Новый эмоут на ключевых кадрах">
              +
            </button>
          </h4>
          {groups.map((g) => {
            const ids = g.ids.filter((id) => match(emoteName(id, doc.emotes), id));
            if (!ids.length) return null;
            return (
              <div key={g.title}>
                <h5>{g.title}</h5>
                {ids.map((id) => (
                  <button key={id} type="button" className={`item${selectedEmoteId === id ? ' sel' : ''}`} onClick={() => select({ kind: 'emote', id })}>
                    {emoteName(id, doc.emotes)}
                    {findEmote(doc, id) ? <small>ключи</small> : isCodeEmote(id) && codeEmote(id).loop && <small>цикл</small>}
                    {dirtyEmotes.has(id) && <i className="dirty" />}
                  </button>
                ))}
              </div>
            );
          })}
        </div>
      </aside>

      <main className="viewport">
        <canvas ref={canvasRef} />
        <div ref={overlayRef} className="overlay" />
        {target && !playing && settings.demo !== 'drive' && (
          <div className="handles">
            <Handles stage={stage} actions={handleActions} />
          </div>
        )}
        {settings.demo === 'drive' && <div className="drive-help">WASD / стрелки — идти · Shift — бег · Пробел — прыжок · 1–4 — эмоуты</div>}
        {target && !playing && <div className="edit-help">Тяни точки: кисти и стопы · голова и грудь — вращать · таз — вверх/вниз. K — ключ позы, M — зеркало, ←/→ — кадр, Shift+←/→ — к ключу.</div>}
      </main>

      <aside className="inspector">
        {selection.kind === 'profile' && (
          <ProfileInspector
            profile={baseProfile}
            saved={savedBase}
            emoteOptions={emoteOptions}
            styleOptions={styleOptions}
            clips={doc.emotes}
            isNew={!saved.profiles.some((p) => p.id === baseProfile.id)}
            index={doc.profiles.indexOf(baseProfile)}
            count={doc.profiles.length}
            warnings={profileWarnings(baseProfile)}
            onEdit={editProfile}
            onPlay={play}
            onRename={(id) => renameProfile(baseProfile.id, id)}
            onDuplicate={() => addProfile(baseProfile)}
            onMove={(delta) => moveProfile(baseProfile.id, delta)}
            onDelete={() => deleteProfile(baseProfile)}
          />
        )}
        {selection.kind === 'emote' && !clip && isCodeEmote(selection.id) && (
          <CodeEmoteInspector
            id={selection.id}
            tuning={doc.tuning[selection.id] ?? {}}
            saved={saved.tuning[selection.id] ?? {}}
            owners={emoteOwners(doc.profiles, selection.id)}
            wearing={profile}
            onEdit={editTuning}
            onBake={() => bake(selection.id as EmoteId)}
          />
        )}
        {selection.kind === 'style' && !styleClip && (
          <CodeStyleInspector
            id={selection.id}
            name={codeStyleName(doc.profiles, selection.id)}
            owners={doc.profiles.filter((p) => p.style === selection.id)}
            onLayer={() => addStyle(selection.id, true)}
            onDerive={() => addStyle(selection.id, false)}
          />
        )}
        {clip && (
          <EmoteClipProps
            clip={clip}
            isBaked={isCodeEmote(clip.id)}
            onRename={(id) => renameClip('emote', clip.id, id)}
            onChange={(patch) => editEmote(patch)}
            onDelete={() => deleteClip('emote', clip.id)}
          />
        )}
        {styleClip && target?.kind === 'style' && (
          <StyleClipProps
            clip={styleClip}
            part={target.part}
            codeStyles={codeStyles}
            isOverride={CODE_STYLES.includes(styleClip.id)}
            baseSteps={{
              walk: (styleClip.base && MOTION_STYLES[styleClip.base as CodeMotionStyleId]?.walkStep) || 1,
              run: (styleClip.base && MOTION_STYLES[styleClip.base as CodeMotionStyleId]?.runStep) || 1,
            }}
            onPart={setPart}
            onRename={(id) => renameClip('style', styleClip.id, id)}
            onChange={(patch) => editStyle(patch)}
            onDelete={() => deleteClip('style', styleClip.id)}
          />
        )}
        {target && tracks && (
          <>
            {selEvent !== null && clip?.events[selEvent] ? (
              <EventPanel
                event={clip.events[selEvent]!}
                onChange={(ev) => editEvents((evs) => evs.map((x, i) => (i === selEvent ? ev : x)), 'event')}
                onDelete={deleteSelected}
              />
            ) : (
              <KeyPanel
                tracks={tracks}
                sel={sel}
                rig={stage?.main?.rig ?? null}
                onCurve={(c) => editTracks('curve', (tr) => setCurve(tr, sel, c))}
                onScalarValue={(ref, v) => !isLimb(ref.ch) && editTracks(`kv:${ref.ch}`, (tr) => upsertScalar(tr, ref.ch as ScalarChannel, ref.t, v))}
                onLimbKey={(ref, patch) => {
                  const key = keyAt(tracks, ref.ch, ref.t) as LimbKey | undefined;
                  if (key && isLimb(ref.ch)) editTracks(`kv:${ref.ch}`, (tr) => upsertLimb(tr, ref.ch as never, { ...key, ...patch }));
                }}
                onAnchor={setAnchor}
                onDelete={deleteSelected}
              />
            )}
            <PoseTools
              poses={doc.poses}
              canPaste={!!clipboard}
              onCopy={copyPose}
              onPaste={() => pastePoseHere()}
              onMirror={mirrorHere}
              onKeyAll={keyAll}
              onSave={(name) => {
                const l = live();
                if (l && tracks) editDoc('pose-lib', (d) => ({ ...d, poses: [...d.poses, { name, pose: capturePose(tracks, time, period, l.rig, l.F) }] }));
              }}
              onApply={(i) => pastePoseHere(doc.poses[i]?.pose ?? null)}
              onRemove={(i) => editDoc('pose-lib', (d) => ({ ...d, poses: d.poses.filter((_, j) => j !== i) }))}
            />
            <ChannelPanel tracks={tracks} time={time} pose={livePose} onScalar={onChannelScalar} onLimb={onChannelLimb} onToggleKey={toggleKey} />
          </>
        )}
      </aside>

      {target && tracks && (
        <section className="tl-area">
          <Timeline
            duration={duration}
            cycle={target.kind === 'style' && target.part !== 'idle'}
            step={step}
            tracks={tracks}
            events={clip ? clip.events : null}
            time={time}
            playing={playing}
            sel={sel}
            selEvent={selEvent}
            readPlayTime={readPlayTime}
            onScrub={(t) => {
              pause();
              setTime(t);
            }}
            onSelect={(refs, additive) => {
              setSelEvent(null);
              setSel((cur) => (additive ? [...cur.filter((r) => !refs.some((x) => sameRef(x, r))), ...refs.filter((r) => !cur.some((x) => sameRef(x, r)))] : refs));
            }}
            onMove={moveSelection}
            onSelectEvent={(i) => {
              setSel([]);
              setSelEvent(i);
            }}
            onMode={(ch) => editTracks('mode', (tr) => setMode(tr, ch, getTrack(tr, ch)?.mode === 'add' ? 'set' : 'add'))}
            onRemoveTrack={(ch) => editTracks('rm-track', (tr) => removeTrack(tr, ch))}
            toolbar={
              <>
                <button type="button" className={playing ? 'primary' : ''} onClick={() => (playing ? pause() : setPlaying(true))} title="Играть / пауза (Пробел)">
                  {playing ? '❚❚' : '▶'}
                </button>
                <button type="button" onClick={() => refsAt(tracks, time).length && setSel(refsAt(tracks, time))} title="Выделить все ключи в этот момент">
                  выделить момент
                </button>
                <span className="tl-time">{target.kind === 'style' && target.part !== 'idle' ? `${Math.round(time * 100)}% цикла` : `${time.toFixed(2)} с`}</span>
                <Check label="онион-скин" checked={onion} onChange={setOnion} />
                <Check label="с огибающей" title="Показывать эмоут с плавным входом и выходом (как в игре), а не в полную силу" checked={envelope} onChange={setEnvelope} />
                {clip && (
                  <>
                    <button type="button" onClick={() => editEvents((evs) => [...evs, { t: time, fx: { kind: 'glyph', text: '1' } }], 'event-add')}>
                      + символ
                    </button>
                    <button type="button" onClick={() => editEvents((evs) => [...evs, { t: time, fx: { kind: 'ring' } }], 'event-add')}>
                      + круги
                    </button>
                  </>
                )}
              </>
            }
          />
        </section>
      )}

      <footer className="transport">
        {!target && (
          <>
            <button type="button" disabled={selection.kind !== 'emote'} onClick={() => selection.kind === 'emote' && play(selection.id as EmoteId)} title="Проиграть эмоут (Пробел)">
              ▶ Эмоут
            </button>
            <button type="button" onClick={() => stageRef.current?.stopEmote()} title="Остановить эмоут (Esc)">
              ■
            </button>
            <Check label="повторять" checked={settings.repeat} onChange={(v) => setSettings((s) => ({ ...s, repeat: v }))} />
            <span className="sep" />
          </>
        )}
        <Seg
          value={settings.demo}
          options={[
            { value: 'idle', label: 'Стоит' },
            { value: 'walk', label: 'Идёт' },
            { value: 'run', label: 'Бежит' },
            { value: 'drive', label: 'Тест-драйв', title: 'Управление с клавиатуры' },
          ]}
          onChange={(demo) => setSettings((s) => ({ ...s, demo }))}
        />
        <span className="sep" />
        <Seg
          value={settings.speed}
          options={[
            { value: 0, label: '❚❚', title: 'Пауза' },
            { value: 0.25, label: '¼×' },
            { value: 0.5, label: '½×' },
            { value: 1, label: '1×' },
          ]}
          onChange={(speed) => setSettings((s) => ({ ...s, speed }))}
        />
        <span className="sep" />
        <Check label="до / после" title="Рядом Матия с сохранённой версией" checked={settings.compare} onChange={(v) => setSettings((s) => ({ ...s, compare: v }))} />
        <Check label="фон игры" checked={settings.gameBackground} onChange={(v) => setSettings((s) => ({ ...s, gameBackground: v }))} />
        <span className="sep" />
        <div className="chips">
          {characters.map((c) => (
            <span key={c.id} className="chip">
              {c.name}
              {characters.length > 1 && (
                <button type="button" className="ghost" title="Убрать" onClick={() => setCharacters((l) => l.filter((x) => x.id !== c.id))}>
                  ×
                </button>
              )}
            </span>
          ))}
          {!characters.some((c) => c.id === WHITE_ID) && (
            <button type="button" className="ghost" onClick={() => setCharacters((l) => [white(), ...l])}>
              + белая
            </button>
          )}
          <button type="button" onClick={() => fileRef.current?.click()} title="Добавить Матию из файла .subspace">
            + .subspace
          </button>
          <input
            ref={fileRef}
            type="file"
            accept=".subspace"
            multiple
            hidden
            onChange={(e) => {
              void importFiles(e.target.files);
              e.target.value = '';
            }}
          />
        </div>
      </footer>
    </div>
  );
}

const roundPt = (p: { dx: number; dy: number }) => ({ dx: Number(p.dx.toFixed(4)), dy: Number(p.dy.toFixed(4)) });
