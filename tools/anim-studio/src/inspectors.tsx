import type { EmoteTuning } from '../../../src/game/character/emoteTable';
import type { EmoteClip } from '../../../src/game/character/keyed/clip';
import type { AnimationProfile, CodeEmoteId, EmoteId, MotionStyleId } from '../../../src/types/character';
import { codeEmote, emoteName, PROFILE_FIELDS, TUNING_FIELDS } from './meta';
import { NumRow, Panel, SelectRow, TextRow } from './ui';

export function ProfileInspector(props: {
  profile: AnimationProfile;
  saved: AnimationProfile;
  emoteOptions: readonly { value: string; label: string }[];
  styleOptions: readonly { value: string; label: string }[];
  clips: readonly EmoteClip[];
  /** Not saved yet: its id can still change (players' Матии refer to saved ids). */
  isNew: boolean;
  /** Place in the list (the game shows temperaments in this order). */
  index: number;
  count: number;
  warnings: readonly string[];
  onEdit(id: string, key: string, fn: (p: AnimationProfile) => AnimationProfile): void;
  onPlay(id: EmoteId): void;
  onRename(id: string): void;
  onDuplicate(): void;
  onMove(delta: -1 | 1): void;
  onDelete(): void;
}) {
  const p = props.profile;
  const edit = (key: string, fn: (q: AnimationProfile) => AnimationProfile) => props.onEdit(p.id, key, fn);
  const gags = p.idleGags ?? [];
  return (
    <>
      <Panel
        title={p.name.ru}
        right={
          <span className="btn-row">
            <button type="button" className="ghost" disabled={props.index === 0} onClick={() => props.onMove(-1)} title="Выше в списке">
              ↑
            </button>
            <button type="button" className="ghost" disabled={props.index === props.count - 1} onClick={() => props.onMove(1)} title="Ниже в списке">
              ↓
            </button>
            <button type="button" className="ghost" onClick={props.onDuplicate} title="Новый темперамент — копия этого">
              копия
            </button>
            <button type="button" className="ghost" onClick={props.onDelete} disabled={props.count <= 1}>
              удалить
            </button>
          </span>
        }
      >
        {props.isNew ? (
          <TextRow label="id" value={p.id} mono onCommit={props.onRename} title="Латиница и цифры; после сохранения id не меняется — на него ссылаются Матии игроков" />
        ) : (
          <p className="desc">
            id <code>{p.id}</code> — на него ссылаются Матии игроков, поэтому он не меняется.
          </p>
        )}
        {props.warnings.map((w) => (
          <p key={w} className="warn">
            {w}
          </p>
        ))}
        <TextRow label="Название" value={p.name.ru} onCommit={(ru) => ru && edit('name', (q) => ({ ...q, name: { ...q.name, ru } }))} />
        <TextRow label="Name (en)" value={p.name.en} onCommit={(en) => en && edit('name-en', (q) => ({ ...q, name: { ...q.name, en } }))} />
        <TextRow label="Описание" value={p.description.ru} onCommit={(ru) => edit('desc', (q) => ({ ...q, description: { ...q.description, ru } }))} />
        <TextRow label="Description (en)" value={p.description.en} onCommit={(en) => edit('desc-en', (q) => ({ ...q, description: { ...q.description, en } }))} />
        <SelectRow
          label="Стиль движения"
          value={p.style ?? ''}
          options={[{ value: '', label: 'нет — только числа' }, ...props.styleOptions]}
          onChange={(style) => edit('style', (q) => ({ ...q, style: (style || undefined) as MotionStyleId | undefined }))}
        />
      </Panel>
      <Panel title="Числа темперамента">
        {PROFILE_FIELDS.map((f) => (
          <NumRow
            key={f.key}
            label={f.label}
            hint={f.hint}
            value={p[f.key]}
            saved={props.saved[f.key]}
            min={f.min}
            max={f.max}
            hardMin={f.hardMin}
            hardMax={f.hardMax}
            step={f.step}
            onChange={(v) => edit(f.key, (q) => ({ ...q, [f.key]: v }))}
          />
        ))}
      </Panel>
      <Panel title="Эмоуты на клавишах 1–4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="slot-row">
            <kbd>{i + 1}</kbd>
            <select
              value={p.emotes[i] ?? ''}
              onChange={(e) =>
                edit(`slot${i}`, (q) => {
                  const list = [...q.emotes];
                  if (e.target.value) list[i] = e.target.value as EmoteId;
                  else list.splice(i, 1);
                  return { ...q, emotes: list.filter(Boolean) };
                })
              }
            >
              <option value="">—</option>
              {props.emoteOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {p.emotes[i] && (
              <button type="button" className="ghost" onClick={() => props.onPlay(p.emotes[i]!)} title="Проиграть">
                ▶
              </button>
            )}
          </div>
        ))}
      </Panel>
      <Panel title="Жесты в покое (idle-гэги)">
        {gags.map((id) => (
          <div key={id} className="slot-row">
            <span className="grow">{emoteName(id, props.clips)}</span>
            <button type="button" className="ghost" onClick={() => props.onPlay(id)}>
              ▶
            </button>
            <button type="button" className="ghost" onClick={() => edit('gags', (q) => ({ ...q, idleGags: (q.idleGags ?? []).filter((g) => g !== id) }))}>
              ×
            </button>
          </div>
        ))}
        <select
          value=""
          onChange={(e) => e.target.value && edit('gags', (q) => ({ ...q, idleGags: [...(q.idleGags ?? []), e.target.value as EmoteId] }))}
        >
          <option value="">+ добавить жест…</option>
          {props.emoteOptions
            .filter((o) => !gags.includes(o.value as EmoteId))
            .map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
        </select>
        <p className="desc">Без списка случайные жесты берутся из эмоутов на клавишах.</p>
      </Panel>
    </>
  );
}

export function CodeEmoteInspector(props: {
  id: CodeEmoteId;
  tuning: EmoteTuning;
  saved: EmoteTuning;
  owners: AnimationProfile[];
  wearing: AnimationProfile;
  onEdit(id: EmoteId, key: string, fn: (t: EmoteTuning) => EmoteTuning): void;
  onBake(): void;
}) {
  const def = codeEmote(props.id);
  const t = props.tuning;
  const speed = t.speed ?? 1;
  const baseEase = def.ease ?? 0.3;
  return (
    <>
      <Panel title={emoteName(props.id)} right={<code>{props.id}</code>}>
        <p className="desc">
          {def.loop ? 'Цикл: играет, пока Матия не двинется.' : `Длится ${def.seconds.toFixed(2)} с`}
          {!def.loop && speed !== 1 && ` → ${(def.seconds / speed).toFixed(2)} с`}
          {def.still && !def.loop && ' · прерывается движением'}
        </p>
        <p className="desc">
          У темпераментов: {props.owners.map((o) => o.name.ru).join(', ') || '—'}
          {!props.owners.some((o) => o.id === props.wearing.id) && ` · показан на «${props.wearing.name.ru}»`}
        </p>
      </Panel>
      <Panel title="Ключевые кадры">
        <p className="desc">Движение задано кодом (emotes.ts). «Запечь» превратит его в ключи: дальше правится целиком, а в игре его место займёт ключевая версия.</p>
        <button type="button" className="primary" onClick={props.onBake}>
          Запечь в ключи
        </button>
      </Panel>
      <Panel
        title="Тайминг и сила"
        right={
          <button type="button" className="ghost" disabled={!Object.keys(t).length} onClick={() => props.onEdit(props.id, 'reset', () => ({}))}>
            сбросить
          </button>
        }
      >
        {TUNING_FIELDS.map((f) => (
          <NumRow
            key={f.key}
            label={f.label}
            hint={f.hint}
            value={t[f.key] ?? f.def}
            saved={props.saved[f.key] ?? f.def}
            min={f.min}
            max={f.max}
            hardMin={0.05}
            hardMax={f.key === 'speed' ? 5 : 3}
            step={f.step}
            onChange={(v) => props.onEdit(props.id, f.key, (q) => ({ ...q, [f.key]: v }))}
          />
        ))}
        {def.sine ? (
          <p className="desc">Вход и выход — классическая синусоида на всю длину, отдельно не настраиваются.</p>
        ) : (
          <NumRow
            label="Вход / выход"
            hint="секунды плавного входа и выхода"
            value={t.ease ?? baseEase / speed}
            saved={props.saved.ease ?? baseEase / (props.saved.speed ?? 1)}
            min={0.05}
            max={2}
            hardMin={0.01}
            hardMax={5}
            step={0.01}
            onChange={(v) => props.onEdit(props.id, 'ease', (q) => ({ ...q, ease: v }))}
          />
        )}
      </Panel>
    </>
  );
}

export function CodeStyleInspector(props: { id: string; name: string; owners: AnimationProfile[]; onLayer(): void; onDerive(): void }) {
  return (
    <Panel title={`Стиль «${props.name}»`} right={<code>{props.id}</code>}>
      <p className="desc">Задан кодом (motionStyles.ts). У темпераментов: {props.owners.map((o) => o.name.ru).join(', ') || '—'}.</p>
      <p className="desc">Ключи ложатся поверх кода: можно поправить позу стоя, ходьбу и бег отдельно, заменить любой канал («=») или добавить к нему («+»).</p>
      <div className="btn-row">
        <button type="button" className="primary" onClick={props.onLayer} title="Изменения получит этот же стиль у всех его темпераментов">
          Править ключами
        </button>
        <button type="button" onClick={props.onDerive} title="Новый стиль с этим в основе; исходный не меняется">
          Новый стиль на его основе
        </button>
      </div>
    </Panel>
  );
}
