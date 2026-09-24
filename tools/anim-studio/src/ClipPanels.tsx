import { useState } from 'react';
import type { Pose } from '../../../src/game/character/CharacterAnimator';
import { ANCHORS, CURVES, type Anchor, type ClipEvent, type ClipTracks, type Curve, type EmoteClip, type LimbKey, type ScalarKey, type StyleClip } from '../../../src/game/character/keyed/clip';
import type { Rig } from '../../../src/game/character/rig';
import { getTrack, isLimb, keyAt, type Channel, type GaitPartId, type KeyRef } from './clipEdit';
import type { PoseEntry } from './doc';
import { ANCHOR_LABEL, ANGLE_RANGE, CHANNEL_GROUPS, CHANNEL_LABEL, CHANNEL_RANGE, CURVE_LABEL } from './meta';
import { limbValue } from './poseEdit';
import { Check, NumRow, Panel, Seg, SelectRow, TextRow } from './ui';

// ─── Channels at the playhead ────────────────────────────────────────────────────────────────

/**
 * Every channel's value at the playhead as the stage shows it. A diamond marks a key at this
 * moment (click: add or remove); changing a value keys it.
 */
export function ChannelPanel(props: {
  tracks: ClipTracks;
  time: number;
  pose: Pose | null;
  onScalar(ch: Channel, shown: number, next: number): void;
  onLimb(ch: Channel, field: 'angle' | 'bend' | 'scale', next: number): void;
  onToggleKey(ch: Channel): void;
}) {
  const [open, setOpen] = useState<Record<string, boolean>>({ Тело: true, Голова: true, 'Рука Л': true, 'Рука П': true });
  const pose = props.pose;
  if (!pose) return null;
  const diamond = (ch: Channel) => {
    const has = !!keyAt(props.tracks, ch, props.time);
    const track = getTrack(props.tracks, ch);
    return (
      <button
        type="button"
        className={`diamond${has ? ' on' : track ? ' track' : ''}`}
        title={has ? 'Убрать ключ в этот момент' : 'Поставить ключ с текущим значением'}
        onClick={() => props.onToggleKey(ch)}
      />
    );
  };
  return (
    <Panel title="Каналы в этот момент">
      {CHANNEL_GROUPS.map((g) => (
        <div key={g.title} className="ch-group">
          <button type="button" className="ghost twisty" onClick={() => setOpen((o) => ({ ...o, [g.title]: !o[g.title] }))}>
            {open[g.title] ? '▾' : '▸'} {g.title}
          </button>
          {open[g.title] &&
            g.channels.map((ch) => {
              if (isLimb(ch)) {
                const v = limbValue(pose, ch);
                return (
                  <div key={ch} className="ch-row">
                    {diamond(ch)}
                    <div className="ch-fields">
                      <NumRow label={`${CHANNEL_LABEL[ch]}: угол`} value={v.angle} {...ANGLE_RANGE} onChange={(n) => props.onLimb(ch, 'angle', n)} />
                      <NumRow label="изгиб" value={v.bend} min={-3} max={3} step={0.01} onChange={(n) => props.onLimb(ch, 'bend', n)} />
                      <NumRow label="длина" value={v.scale} min={0.4} max={1.2} step={0.01} onChange={(n) => props.onLimb(ch, 'scale', n)} />
                    </div>
                  </div>
                );
              }
              const shown = pose[ch] as number;
              const r = CHANNEL_RANGE[ch] ?? ANGLE_RANGE;
              return (
                <div key={ch} className="ch-row">
                  {diamond(ch)}
                  <div className="ch-fields">
                    <NumRow label={CHANNEL_LABEL[ch]} value={shown} min={r.min} max={r.max} step={r.step} hardMin={-20} hardMax={20} onChange={(n) => props.onScalar(ch, shown, n)} />
                  </div>
                </div>
              );
            })}
        </div>
      ))}
    </Panel>
  );
}

// ─── The selected keys ───────────────────────────────────────────────────────────────────────

export function KeyPanel(props: {
  tracks: ClipTracks;
  sel: readonly KeyRef[];
  rig: Rig | null;
  onCurve(c: Curve): void;
  onScalarValue(ref: KeyRef, v: number): void;
  onLimbKey(ref: KeyRef, patch: Partial<LimbKey>): void;
  /** Aims the key at an anchor (keeping where the hand is), or back to plain angles. */
  onAnchor(ref: KeyRef, anchor: Anchor | null): void;
  onDelete(): void;
}) {
  if (!props.sel.length) return null;
  const keys = props.sel.map((r) => ({ ref: r, key: keyAt(props.tracks, r.ch, r.t) })).filter((x) => x.key);
  if (!keys.length) return null;
  const curves = new Set(keys.map((k) => k.key!.c ?? 'smooth'));
  const one = keys.length === 1 ? keys[0]! : null;
  const times = new Set(keys.map((k) => k.ref.t.toFixed(3)));
  return (
    <Panel
      title={one ? `Ключ: ${CHANNEL_LABEL[one.ref.ch]} · ${one.ref.t.toFixed(2)}` : `Ключей: ${keys.length}${times.size === 1 ? ` · ${keys[0]!.ref.t.toFixed(2)}` : ''}`}
      right={
        <button type="button" className="ghost" onClick={props.onDelete} title="Удалить (Delete)">
          удалить
        </button>
      }
    >
      <SelectRow
        label="Переход к следующему"
        value={curves.size === 1 ? ([...curves][0] as Curve) : ('' as Curve)}
        options={[...(curves.size > 1 ? [{ value: '' as Curve, label: 'разные' }] : []), ...CURVES.map((c) => ({ value: c, label: CURVE_LABEL[c] }))]}
        onChange={(c) => c && props.onCurve(c)}
      />
      {one && !isLimb(one.ref.ch) && (
        <NumRow label="Значение (в ключе)" value={(one.key as ScalarKey).v} min={-4} max={4} step={0.005} hardMin={-50} hardMax={50} onChange={(v) => props.onScalarValue(one.ref, v)} />
      )}
      {one && isLimb(one.ref.ch) && <LimbKeyFields entry={one as { ref: KeyRef; key: LimbKey }} add={getTrack(props.tracks, one.ref.ch)?.mode === 'add'} {...props} />}
    </Panel>
  );
}

function LimbKeyFields(props: {
  entry: { ref: KeyRef; key: LimbKey };
  add: boolean;
  onLimbKey(ref: KeyRef, patch: Partial<LimbKey>): void;
  onAnchor(ref: KeyRef, anchor: Anchor | null): void;
}) {
  const { ref, key } = props.entry;
  const target = key.target;
  return (
    <>
      {!props.add && (
        <SelectRow
          label="Привязка"
          value={(target?.anchor ?? '') as Anchor}
          options={[{ value: '' as Anchor, label: 'нет (угол)' }, ...ANCHORS.map((a) => ({ value: a, label: ANCHOR_LABEL[a] }))]}
          onChange={(a) => props.onAnchor(ref, a || null)}
        />
      )}
      {target ? (
        <>
          <NumRow label="Смещение вперёд" hint="от якоря, в размерах головы / тела" value={target.dx} min={-1.5} max={1.5} step={0.005} hardMin={-5} hardMax={5} onChange={(dx) => props.onLimbKey(ref, { target: { ...target, dx } })} />
          <NumRow label="Смещение вверх" value={target.dy} min={-1.5} max={1.5} step={0.005} hardMin={-5} hardMax={5} onChange={(dy) => props.onLimbKey(ref, { target: { ...target, dy } })} />
          <Check label="изгиб в другую сторону" checked={!!target.flip} onChange={(flip) => props.onLimbKey(ref, { target: { ...target, flip: flip || undefined } })} />
        </>
      ) : (
        <>
          <NumRow label={props.add ? 'Добавка к углу' : 'Угол'} value={key.angle} {...ANGLE_RANGE} onChange={(angle) => props.onLimbKey(ref, { angle })} />
          <NumRow label={props.add ? 'Добавка к изгибу' : 'Изгиб'} value={key.bend} min={-3} max={3} step={0.01} onChange={(bend) => props.onLimbKey(ref, { bend })} />
          {!props.add && <NumRow label="Длина" value={key.scale ?? 1} min={0.4} max={1.2} step={0.01} onChange={(scale) => props.onLimbKey(ref, { scale: scale === 1 ? undefined : scale })} />}
        </>
      )}
    </>
  );
}

// ─── Events ──────────────────────────────────────────────────────────────────────────────────

export function EventPanel(props: { event: ClipEvent; onChange(ev: ClipEvent): void; onDelete(): void }) {
  const ev = props.event;
  return (
    <Panel
      title={`Событие · ${ev.t.toFixed(2)} с`}
      right={
        <button type="button" className="ghost" onClick={props.onDelete}>
          удалить
        </button>
      }
    >
      <Seg
        value={ev.fx.kind}
        options={[
          { value: 'glyph', label: 'Символ' },
          { value: 'ring', label: 'Круги' },
        ]}
        onChange={(kind) => props.onChange({ ...ev, fx: kind === 'ring' ? { kind } : { kind, text: ev.fx.kind === 'glyph' ? ev.fx.text : '1' } })}
      />
      {ev.fx.kind === 'glyph' && <TextRow label="Текст (до 8 знаков)" value={ev.fx.text} onCommit={(text) => text && props.onChange({ ...ev, fx: { kind: 'glyph', text: text.slice(0, 8) } })} />}
    </Panel>
  );
}

// ─── Pose tools ──────────────────────────────────────────────────────────────────────────────

export function PoseTools(props: {
  poses: readonly PoseEntry[];
  canPaste: boolean;
  onCopy(): void;
  onPaste(): void;
  onMirror(): void;
  onKeyAll(): void;
  onSave(name: string): void;
  onApply(i: number): void;
  onRemove(i: number): void;
}) {
  const [name, setName] = useState('');
  return (
    <Panel title="Поза">
      <div className="btn-row">
        <button type="button" onClick={props.onKeyAll} title="Ключ во всех дорожках в этот момент (K)">
          ◆ ключ позы
        </button>
        <button type="button" onClick={props.onCopy} title="Ctrl+C">
          копировать
        </button>
        <button type="button" onClick={props.onPaste} disabled={!props.canPaste} title="Ctrl+V">
          вставить
        </button>
        <button type="button" onClick={props.onMirror} title="Сделать то же другой рукой и ногой (M)">
          зеркало Л↔П
        </button>
      </div>
      <div className="pose-lib">
        <div className="btn-row">
          <input className="search" placeholder="Название позы" value={name} onChange={(e) => setName(e.target.value)} />
          <button
            type="button"
            disabled={!name.trim()}
            onClick={() => {
              props.onSave(name.trim());
              setName('');
            }}
          >
            в библиотеку
          </button>
        </div>
        {props.poses.map((p, i) => (
          <div key={`${p.name}-${i}`} className="pose-item">
            <button type="button" className="ghost" onClick={() => props.onApply(i)} title="Вставить в этот момент">
              {p.name}
            </button>
            <button type="button" className="ghost" onClick={() => props.onRemove(i)} title="Удалить из библиотеки">
              ×
            </button>
          </div>
        ))}
      </div>
    </Panel>
  );
}

// ─── Clip properties ─────────────────────────────────────────────────────────────────────────

export function EmoteClipProps(props: {
  clip: EmoteClip;
  isBaked: boolean;
  onRename(id: string): void;
  onChange(patch: Partial<EmoteClip>): void;
  onDelete(): void;
}) {
  const c = props.clip;
  return (
    <Panel
      title={c.name.ru}
      right={
        <button type="button" className="ghost" onClick={props.onDelete} title={props.isBaked ? 'Вернуть кодовую версию' : 'Удалить эмоут'}>
          {props.isBaked ? 'вернуть код' : 'удалить'}
        </button>
      }
    >
      <TextRow label="id (имя файла)" value={c.id} mono onCommit={props.onRename} title={props.isBaked ? 'Замена кодового эмоута: id менять нельзя' : undefined} />
      <TextRow label="Название" value={c.name.ru} onCommit={(ru) => ru && props.onChange({ name: { ...c.name, ru } })} />
      <TextRow label="Name (en)" value={c.name.en} onCommit={(en) => en && props.onChange({ name: { ...c.name, en } })} />
      <NumRow label="Длина, с" value={c.seconds} min={0.2} max={10} step={0.05} hardMin={0.1} hardMax={60} onChange={(seconds) => props.onChange({ seconds })} />
      <div className="btn-row">
        <Check label="цикл" title="Играет, пока Матия не двинется" checked={!!c.loop} onChange={(loop) => props.onChange({ loop: loop || undefined })} />
        <Check label="прерывается ходьбой" checked={!!c.still} onChange={(still) => props.onChange({ still: still || undefined })} />
        <Check label="синус-огибающая" title="Классический вход и выход на всю длину" checked={!!c.sine} onChange={(sine) => props.onChange({ sine: sine || undefined })} />
      </div>
      {!c.sine && <NumRow label="Вход / выход, с" value={c.ease ?? 0.3} min={0.02} max={2} step={0.01} hardMin={0.01} hardMax={10} onChange={(ease) => props.onChange({ ease })} />}
    </Panel>
  );
}

export function StyleClipProps(props: {
  clip: StyleClip;
  part: GaitPartId;
  codeStyles: readonly { id: string; name: string }[];
  isOverride: boolean;
  /** Step rates of the base style (what the clip plays until it sets its own). */
  baseSteps: { walk: number; run: number };
  onPart(p: GaitPartId): void;
  onRename(id: string): void;
  onChange(patch: Partial<StyleClip>): void;
  onDelete(): void;
}) {
  const c = props.clip;
  return (
    <Panel
      title={c.name.ru}
      right={
        <button type="button" className="ghost" onClick={props.onDelete}>
          {props.isOverride ? 'убрать ключи' : 'удалить'}
        </button>
      }
    >
      <TextRow label="id (имя файла)" value={c.id} mono onCommit={props.onRename} />
      <TextRow label="Название" value={c.name.ru} onCommit={(ru) => ru && props.onChange({ name: { ...c.name, ru } })} />
      <TextRow label="Name (en)" value={c.name.en} onCommit={(en) => en && props.onChange({ name: { ...c.name, en } })} />
      <SelectRow
        label="Основа (кодовый стиль)"
        value={c.base ?? ''}
        options={[{ value: '', label: 'нет — только числа темперамента' }, ...props.codeStyles.map((s) => ({ value: s.id, label: `${s.name} (${s.id})` }))]}
        onChange={(base) => props.onChange({ base: base || null })}
      />
      <NumRow label="Частота шага: ходьба" value={c.walkStep ?? props.baseSteps.walk} min={0.3} max={2} step={0.01} hardMin={0.1} hardMax={5} onChange={(walkStep) => props.onChange({ walkStep })} />
      <NumRow label="Частота шага: бег" value={c.runStep ?? props.baseSteps.run} min={0.3} max={2} step={0.01} hardMin={0.1} hardMax={5} onChange={(runStep) => props.onChange({ runStep })} />
      <div className="part-tabs">
        <Seg
          value={props.part}
          options={[
            { value: 'idle', label: 'Стоит' },
            { value: 'walk', label: 'Ходьба' },
            { value: 'run', label: 'Бег' },
          ]}
          onChange={props.onPart}
        />
      </div>
      {props.part === 'idle' && (
        <NumRow label="Длина цикла стоя, с" value={c.idle.seconds} min={0.5} max={12} step={0.05} hardMin={0.1} hardMax={60} onChange={(seconds) => props.onChange({ idle: { ...c.idle, seconds } })} />
      )}
      <p className="desc">
        Ключи ложатся поверх основы и чисел темперамента. «=» на дорожке ставит значение, «+» добавляет к тому, что уже есть. Ходьба и бег — цикл из двух шагов.
      </p>
    </Panel>
  );
}
