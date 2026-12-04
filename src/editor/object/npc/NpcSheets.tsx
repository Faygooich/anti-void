import { useId, useMemo, useRef, useEffect } from 'react';
import type { CoordMarker } from '../../../game/editor/CoordMarkers';
import type { GameSession } from '../../../game/GameSession';
import { useI18n, type MessageKey } from '../../../i18n';
import { EMOTE_NAMES } from '../../../model/emotes';
import { LIMITS } from '../../../model/schemas';
import type { AssetStore } from '../../../storage/AssetStore';
import { EMOTE_IDS } from '../../../types/character';
import type { CompareOp, ExprPoint } from '../../../types/interaction';
import type { NpcActivity, NpcBrain, NpcGait, NpcState, NpcTransition, NpcWhen } from '../../../types/npc';
import type { NpcObject } from '../../../types/subspace';
import { useStore } from '../../../ui/hooks';
import { Button, ExprNumberField, NumberField, Segmented, Select, Slider, TextField, Toggle } from '../../../ui/primitives/controls';
import { VarValueField } from '../FieldEditor';
import { ObjectRefField, signalNames, SuggestField, useRoomObjects } from '../LogicPickers';
import { StepsEditor } from '../RuleBuilder';
import { round } from '../SpawnSection';
import { PickButton, useCoordMarkers } from '../useCoordMarkers';
import { ACTIVITY_KINDS, newActivity, newWhen, WHEN_TYPES } from './npcWords';

const m = (v: number) => `${Math.round(v * 10) / 10} м`;

/** An emote picker with «без эмоции» first. */
export function EmotePick(props: { label: string; value: string | null; onChange(v: string | null): void }) {
  const { t, lang } = useI18n();
  const options = useMemo(
    () => [
      { value: '', label: t('npcNoEmote') },
      ...EMOTE_IDS.map((id) => ({
        value: id as string,
        label: EMOTE_NAMES[id]?.[lang] ?? id,
      })).sort((a, b) => a.label.localeCompare(b.label, lang)),
    ],
    [lang, t],
  );
  return <Select<string> label={props.label} value={props.value ?? ''} options={options} onChange={(v) => props.onChange(v || null)} />;
}

function GaitField(props: { value: NpcGait; onChange(v: NpcGait): void }) {
  const { t } = useI18n();
  return (
    <div className="field">
      <span className="field-label">{t('npcGait')}</span>
      <Segmented<NpcGait>
        value={props.value}
        onChange={props.onChange}
        options={[
          { value: 'walk', label: t('npcGait_walk') },
          { value: 'run', label: t('npcGait_run') },
        ]}
      />
    </div>
  );
}

/** Whether both coordinates of a point are plain numbers (a point with a sum in it has no fixed place to show). */
const fixed = <P extends ExprPoint>(p: P): p is P & { x: number; z: number } => typeof p.x === 'number' && typeof p.z === 'number';

/** The two coordinates of a point: numbers, or sums in braces (`{player.pos.x}`) the NPC works out as it walks. */
function PointFields(props: { point: ExprPoint; onChange(p: ExprPoint): void }) {
  const { t } = useI18n();
  const { point } = props;
  return (
    <div className="grid-2">
      <ExprNumberField label={t('field_x')} value={point.x} min={-LIMITS.worldCoord} max={LIMITS.worldCoord} step={0.1} wide onChange={(x) => props.onChange({ ...point, x })} />
      <ExprNumberField label={t('field_z')} value={point.z} min={-LIMITS.worldCoord} max={LIMITS.worldCoord} step={0.1} wide onChange={(z) => props.onChange({ ...point, z })} />
    </div>
  );
}

/** Two numbers side by side: a random time from … to …, seconds. */
function PauseRange(props: { label: string; min: number; max: number; onChange(min: number, max: number): void }) {
  const { t } = useI18n();
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <div className="grid-2">
        <NumberField label={t('npcFrom')} value={props.min} min={0} max={600} step={0.5} onChange={(v) => props.onChange(v, Math.max(v, props.max))} />
        <NumberField label={t('npcTo')} value={props.max} min={0} max={600} step={0.5} onChange={(v) => props.onChange(Math.min(v, props.min), v)} />
      </div>
    </div>
  );
}

/** A patrol's stops: placed by clicks on the floor in order, each with its own pause and emote. */
function StopsField(props: { a: Extract<NpcActivity, { kind: 'patrol' }>; set(a: NpcActivity): void; game: GameSession }) {
  const { t } = useI18n();
  const { a, game } = props;
  const id = useId();
  const editor = useStore(game.stores.editor);
  const armed = editor.placing && editor.pickId === id;
  const latest = useRef(props);
  latest.current = props;
  useEffect(
    () => () => {
      const e = game.stores.editor.get();
      if (e.placing && e.pickId === id) game.setPlacing(null);
    },
    [game, id],
  );
  const arm = () =>
    game.setPlacing(
      (p) => {
        if (p.kind !== 'floor') return;
        const cur = latest.current.a;
        if (cur.stops.length >= LIMITS.maxNpcStops) return;
        const last = cur.stops[cur.stops.length - 1];
        latest.current.set({
          ...cur,
          stops: [
            ...cur.stops,
            {
              x: round(p.x),
              z: round(p.z),
              pauseMin: last?.pauseMin ?? 2,
              pauseMax: last?.pauseMax ?? 4,
              emote: null,
            },
          ],
        });
      },
      { accept: (p) => p.kind === 'floor', tone: 'matia', id, what: 'floor' },
    );
  const setStop = (i: number, patch: Partial<(typeof a.stops)[number]>) =>
    props.set({
      ...a,
      stops: a.stops.map((s, j) => (j === i ? { ...s, ...patch } : s)),
    });
  return (
    <div className="field">
      <span className="field-label">
        {t('npcStops')}: {a.stops.length}
      </span>
      <div className="row-wrap">
        <Button size="sm" variant={armed ? 'accent' : 'default'} onClick={() => (armed ? game.setPlacing(null) : arm())}>
          {armed ? t('npcStopsDone') : t('npcStopsAdd')}
        </Button>
      </div>
      {armed && <span className="tiny muted">{t('npcStopsHint')}</span>}
      <div className="npc-stops">
        {a.stops.map((s, i) => (
          <div key={i} className="npc-stop">
            <div className="row">
              <span className="field-label grow">{t('npcStop', { n: i + 1 })}</span>
              <Button size="sm" variant="ghost" className="btn-quiet-danger" onClick={() => props.set({ ...a, stops: a.stops.filter((_, j) => j !== i) })}>
                {t('npcDelete')}
              </Button>
            </div>
            <PointFields point={s} onChange={(p) => setStop(i, { x: p.x, z: p.z })} />
            <PauseRange label={t('npcPauseAt')} min={s.pauseMin} max={s.pauseMax} onChange={(pauseMin, pauseMax) => setStop(i, { pauseMin, pauseMax })} />
            <EmotePick label={t('npcLineEmote')} value={s.emote} onChange={(emote) => setStop(i, { emote })} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** The fields of a state's activity, with its points shown on the floor. */
function ActivityFields(props: { a: NpcActivity; set(a: NpcActivity): void; game: GameSession }) {
  const { t } = useI18n();
  const { a, set, game } = props;
  const markers: CoordMarker[] = [];
  if (a.kind === 'wander' && fixed(a.center))
    markers.push({
      kind: 'zone',
      x: a.center.x,
      z: a.center.z,
      shape: 'circle',
      radius: a.radius,
      w: 0,
      d: 0,
      label: t('npcAct_wander'),
      tone: 'matia',
    });
  if (a.kind === 'goTo' && fixed(a.point))
    markers.push({
      kind: 'floor',
      x: a.point.x,
      z: a.point.z,
      label: t('npcPoint'),
      tone: 'matia',
    });
  if (a.kind === 'patrol') {
    const placed = a.stops.filter(fixed);
    if (placed.length > 1 && placed.length === a.stops.length)
      markers.push({
        kind: 'path',
        points: a.mode === 'loop' ? [...placed, placed[0]!] : placed,
        label: '',
        tone: 'matia',
      });
    a.stops.forEach((s, i) =>
      fixed(s) &&
      markers.push({
        kind: 'floor',
        x: s.x,
        z: s.z,
        label: String(i + 1),
        tone: 'matia',
      }),
    );
  }
  useCoordMarkers(game, markers);
  switch (a.kind) {
    case 'stand':
      return null;
    case 'wander':
      return (
        <>
          <div className="field">
            <span className="field-label">{t('npcCenter')}</span>
            <PickButton game={game} what="floor" tone="matia" label={t('npcCenterPick')} onPick={(p) => p.kind === 'floor' && set({ ...a, center: { x: round(p.x), z: round(p.z) } })} />
          </div>
          <PointFields point={a.center} onChange={(center) => set({ ...a, center })} />
          <Slider label={t('npcRadius')} value={a.radius} min={0.5} max={15} step={0.5} format={m} onChange={(radius) => set({ ...a, radius })} />
          <PauseRange label={t('npcPause')} min={a.pauseMin} max={a.pauseMax} onChange={(pauseMin, pauseMax) => set({ ...a, pauseMin, pauseMax })} />
          <GaitField value={a.gait} onChange={(gait) => set({ ...a, gait })} />
        </>
      );
    case 'patrol':
      return (
        <>
          <StopsField a={a} set={set} game={game} />
          <div className="field">
            <span className="field-label">{t('npcPatrolMode')}</span>
            <Segmented<'loop' | 'pingpong'>
              value={a.mode}
              onChange={(mode) => set({ ...a, mode })}
              options={[
                { value: 'loop', label: t('npcPatrol_loop') },
                { value: 'pingpong', label: t('npcPatrol_pingpong') },
              ]}
            />
          </div>
          <GaitField value={a.gait} onChange={(gait) => set({ ...a, gait })} />
        </>
      );
    case 'follow':
      return (
        <>
          <Slider label={t('npcDistance')} value={a.distance} min={0.5} max={5} step={0.1} format={m} onChange={(distance) => set({ ...a, distance })} />
          <Slider label={t('npcNotice')} value={a.notice ?? 60} min={1} max={60} step={1} format={m} onChange={(notice) => set({ ...a, notice })} />
          <GaitField value={a.gait} onChange={(gait) => set({ ...a, gait })} />
        </>
      );
    case 'sit':
      return (
        <>
          <div className="field">
            <span className="field-label">{t('npcPose')}</span>
            <Segmented<'sit' | 'lie'>
              value={a.pose}
              onChange={(pose) => set({ ...a, pose })}
              options={[
                { value: 'sit', label: t('npcPose_sit') },
                { value: 'lie', label: t('npcPose_lie') },
              ]}
            />
          </div>
          <div className="field">
            <span className="field-label">{t('npcWhere')}</span>
            <Segmented<'here' | 'object'>
              value={a.objectId === null ? 'here' : 'object'}
              onChange={(w) => set({ ...a, objectId: w === 'here' ? null : '' })}
              options={[
                { value: 'here', label: t('npcWhere_here') },
                { value: 'object', label: t('npcWhere_object') },
              ]}
            />
          </div>
          {a.objectId !== null && <ObjectRefField label={t('npcSeat')} value={a.objectId} onChange={(objectId) => set({ ...a, objectId })} game={game} />}
          {a.objectId !== null && <GaitField value={a.gait} onChange={(gait) => set({ ...a, gait })} />}
        </>
      );
    case 'goTo':
      return (
        <>
          <div className="field">
            <span className="field-label">{t('npcPoint')}</span>
            <PickButton game={game} what="floor" tone="matia" label={t('npcPointPick')} onPick={(p) => p.kind === 'floor' && set({ ...a, point: { x: round(p.x), z: round(p.z) } })} />
          </div>
          <PointFields point={a.point} onChange={(point) => set({ ...a, point })} />
          <span className="tiny muted">{t('npcPointExpr')}</span>
          <GaitField value={a.gait} onChange={(gait) => set({ ...a, gait })} />
        </>
      );
  }
}

/** A state's settings: its name, whether it starts, its activity, looking at players, its steps on coming in. */
export function StateSheet(props: { obj: NpcObject; state: NpcState; brain: NpcBrain; setBrain(b: NpcBrain): void; game: GameSession; assets: AssetStore }) {
  const { t } = useI18n();
  const { state: s, brain } = props;
  const set = (next: NpcState) =>
    props.setBrain({
      ...brain,
      states: brain.states.map((x) => (x.id === s.id ? next : x)),
    });
  const kinds = ACTIVITY_KINDS.map((k) => ({
    value: k,
    label: t(`npcAct_${k}` as MessageKey),
  }));
  return (
    <div className="stack-sm">
      <TextField label={t('npcStateName')} value={s.name} maxLength={LIMITS.maxNpcStateName} onChange={(name) => set({ ...s, name })} />
      {brain.start === s.id ? <span className="tiny muted">{t('npcIsStart')}</span> : <Toggle label={t('npcMakeStart')} checked={false} onChange={() => props.setBrain({ ...brain, start: s.id })} />}
      <Select<NpcActivity['kind']> label={t('npcActivity')} value={s.activity.kind} options={kinds} onChange={(k) => set({ ...s, activity: newActivity(k, props.obj.position) })} />
      <ActivityFields a={s.activity} set={(activity) => set({ ...s, activity })} game={props.game} />
      <Toggle label={t('npcLook')} checked={s.lookAtPlayer} onChange={(lookAtPlayer) => set({ ...s, lookAtPlayer })} />
      {s.lookAtPlayer && <Slider label={t('npcLookRadius')} value={s.lookRadius} min={0.5} max={15} step={0.5} format={m} onChange={(lookRadius) => set({ ...s, lookRadius })} />}
      <div className="field">
        <span className="field-label">{t('npcOnEnter')}</span>
        <StepsEditor actions={s.onEnter} onChange={(onEnter) => set({ ...s, onEnter })} assets={props.assets} game={props.game} obj={props.obj} />
      </div>
    </div>
  );
}

const OPS: { value: CompareOp; label: string }[] = [
  { value: 'eq', label: '=' },
  { value: 'neq', label: '≠' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '≥' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '≤' },
];

/** An arrow's settings: where from (a state or any), where to, and when. */
export function ArrowSheet(props: { arrow: NpcTransition; brain: NpcBrain; setBrain(b: NpcBrain): void; game: GameSession }) {
  const { t } = useI18n();
  const { arrow: x, brain } = props;
  const objects = useRoomObjects(props.game);
  const signals = useMemo(() => signalNames(objects), [objects]);
  const set = (next: NpcTransition) =>
    props.setBrain({
      ...brain,
      transitions: brain.transitions.map((y) => (y.id === x.id ? next : y)),
    });
  const setWhen = (when: NpcWhen) => set({ ...x, when });
  const states = brain.states.map((s) => ({ value: s.id, label: s.name }));
  const w = x.when;
  return (
    <div className="stack-sm">
      <div className="grid-2">
        <Select<string> label={t('npcArrowFrom')} value={x.from} options={[{ value: 'any', label: t('npcAny') }, ...states]} onChange={(from) => set({ ...x, from })} />
        <Select<string> label={t('npcArrowTo')} value={x.to} options={states} onChange={(to) => set({ ...x, to })} />
      </div>
      <Select<NpcWhen['type']>
        label={t('npcArrowWhen')}
        value={w.type}
        options={WHEN_TYPES.map((k) => ({
          value: k,
          label: t(`npcWhen_${k}` as MessageKey),
        }))}
        onChange={(type) => setWhen(newWhen(type, brain))}
      />
      {(w.type === 'playerNear' || w.type === 'playerLeft') && <Slider label={t('npcRadius')} value={w.radius} min={0.5} max={15} step={0.5} format={m} onChange={(radius) => setWhen({ ...w, radius })} />}
      {w.type === 'after' && <NumberField label={t('npcSeconds')} value={w.seconds} min={0} max={3600} step={0.5} onChange={(seconds) => setWhen({ ...w, seconds })} />}
      {w.type === 'signal' && <SuggestField label={t('npcSignalName')} value={w.name} suggestions={signals} maxLength={LIMITS.maxSignalName} onChange={(name) => setWhen({ ...w, name: name.replace(/\s+/g, '_') })} />}
      {w.type === 'var' && (
        <>
          <div className="field">
            <span className="field-label">{t('npcVarScope')}</span>
            <Segmented<'subspace' | 'local'>
              value={w.scope}
              onChange={(scope) => setWhen({ ...w, scope })}
              options={[
                { value: 'subspace', label: t('npcVarScope_subspace') },
                { value: 'local', label: t('npcVarScope_local') },
              ]}
            />
          </div>
          <div className="grid-2">
            <TextField label={t('npcVarName')} value={w.name} maxLength={LIMITS.maxVarName} onChange={(name) => setWhen({ ...w, name })} />
            <Select<CompareOp> label="" value={w.op} options={OPS} onChange={(op) => setWhen({ ...w, op })} />
          </div>
          <VarValueField label={t('npcVarValue')} value={w.value} onChange={(value) => setWhen({ ...w, value })} />
        </>
      )}
      {w.type === 'clock' && (
        <div className="grid-2">
          <NumberField label={t('npcHours')} value={w.hours} min={0} max={23} step={1} onChange={(hours) => setWhen({ ...w, hours: Math.round(hours) })} />
          <NumberField label={t('npcMinutes')} value={w.minutes} min={0} max={59} step={1} onChange={(minutes) => setWhen({ ...w, minutes: Math.round(minutes) })} />
        </div>
      )}
      {w.type === 'dialogueEnd' &&
        (brain.dialogues.length ? (
          <Select<string>
            label={t('field_dialogue')}
            value={w.dialogue}
            options={brain.dialogues.map((d) => ({
              value: d.id,
              label: d.name,
            }))}
            onChange={(dialogue) => setWhen({ ...w, dialogue })}
          />
        ) : (
          <span className="tiny muted">{t('noDialogues')}</span>
        ))}
    </div>
  );
}

const SIMPLE_KINDS = ['stand', 'wander', 'patrol'] as const;

/** Whether the simple editor can show the NPC: one state, one of the simple activities, no arrows, talks, steps or rules. */
export function npcIsSimple(obj: NpcObject): boolean {
  const { states, transitions, dialogues } = obj.npc.brain;
  const s = states[0];
  return states.length === 1 && !transitions.length && !dialogues.length && !obj.rules.length && !!s && !s.onEnter.length && (SIMPLE_KINDS as readonly string[]).includes(s.activity.kind);
}

/** The simple editor's «Занятие»: what its only state does; an NPC built in the full editor only says so. */
export function NpcSimpleActivity(props: { obj: NpcObject; set(o: NpcObject): void; game: GameSession; openFull(): void }) {
  const { t } = useI18n();
  const { obj } = props;
  if (!npcIsSimple(obj))
    return (
      <div className="stack-sm">
        <span className="tiny muted">{t('npcBuiltFull')}</span>
        <div className="row-wrap">
          <Button size="sm" variant="primary" onClick={props.openFull}>
            {t('npcOpenFull')}
          </Button>
        </div>
      </div>
    );
  const s = obj.npc.brain.states[0]!;
  const set = (next: NpcState) => props.set({ ...obj, npc: { ...obj.npc, brain: { ...obj.npc.brain, states: [next] } } });
  return (
    <div className="stack-sm">
      <Segmented<(typeof SIMPLE_KINDS)[number]>
        value={s.activity.kind as (typeof SIMPLE_KINDS)[number]}
        options={SIMPLE_KINDS.map((k) => ({ value: k, label: t(`npcAct_${k}` as MessageKey) }))}
        onChange={(k) => set({ ...s, activity: newActivity(k, obj.position) })}
      />
      <ActivityFields a={s.activity} set={(activity) => set({ ...s, activity })} game={props.game} />
      <Toggle label={t('npcLook')} checked={s.lookAtPlayer} onChange={(lookAtPlayer) => set({ ...s, lookAtPlayer })} />
    </div>
  );
}
