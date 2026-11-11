import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CoordMarker } from '../../game/editor/CoordMarkers';
import type { GameSession } from '../../game/GameSession';
import { useI18n } from '../../i18n';
import { ACTION_SECTION, ACTION_SECTIONS, ACTIONS } from '../../interaction/actions';
import { zoneBase } from '../../interaction/context';
import { SIMPLE_ACTIONS } from '../../interaction/simple';
import { groupsOf } from '../../model/groups';
import { LIMITS } from '../../model/schemas';
import type { ActionType, MatiaTarget, ObjectTarget } from '../../types/interaction';
import type { SubspaceObject } from '../../types/subspace';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { usePresence } from '../../ui/motion/usePresence';
import { Button, NumberField, Select } from '../../ui/primitives/controls';
import { useCoordMarkers } from './useCoordMarkers';

/** True inside the simple editor's rules: the pickers offer only what «Простой» has. */
export const SimpleContext = createContext(false);

/** The room's objects, kept up to date while the form is open. */
export function useRoomObjects(game: GameSession): readonly SubspaceObject[] {
  const state = game.session.client.state;
  const [objects, setObjects] = useState(() => state.subspace.objects);
  useEffect(() => {
    const sync = () => setObjects(state.subspace.objects);
    const a = state.events.on('op', sync);
    const b = state.events.on('reset', sync);
    return () => {
      a();
      b();
    };
  }, [state]);
  return objects;
}

/** Every signal name the room's rules send or listen to, for the suggestions under a signal field. */
export function signalNames(objects: readonly SubspaceObject[]): string[] {
  const names = new Set<string>();
  for (const o of objects) {
    for (const r of o.rules) {
      if (r.trigger.type === 'signal' && r.trigger.name) names.add(r.trigger.name);
      for (const a of [...r.actions, ...(r.else ?? [])]) if (a.type === 'sendSignal' && a.name) names.add(a.name);
    }
  }
  return [...names].sort();
}

/** The room's signal names, handed down to signal fields by the rule builder. */
export const SignalsContext = createContext<readonly string[]>([]);

export function tagNames(objects: readonly SubspaceObject[]): string[] {
  return [...new Set(objects.flatMap((o) => o.tags ?? []))].sort();
}

/** A ring where an object is: on the floor under a standing one, on its surface for a poster. */
export function objectMarker(o: SubspaceObject, label: string, tone: CoordMarker['tone'] = 'object'): CoordMarker {
  if (o.kind === 'wall') return { kind: 'surface', surface: o.wallId, part: o.part ?? 0, x: o.local.x, y: o.local.y, label, tone };
  return o.position.y > 0.05 ? { kind: 'space', x: o.position.x, y: o.position.y, z: o.position.z, label, tone } : { kind: 'floor', x: o.position.x, z: o.position.z, label, tone };
}

/** The zones of an object's zone rules, drawn on the floor around it. */
export function zoneMarkers(o: SubspaceObject, floor: { x: number; z: number }): CoordMarker[] {
  const out: CoordMarker[] = [];
  for (const r of o.rules) {
    if (!r.enabled || r.trigger.type !== 'zone') continue;
    const z = r.trigger;
    const off = z.offset ?? { x: 0, y: 0, z: 0 };
    out.push({ kind: 'zone', x: floor.x + off.x, y: zoneBase(o) + off.y, z: floor.z + off.z, yaw: z.yaw ?? 0, shape: z.shape, radius: z.radius, w: z.w, d: z.d, label: r.name ?? '', tone: 'matia' });
  }
  return out;
}

/** A text field with the room's names to pick from (signals, tags); typing a new one is fine. */
export function SuggestField(props: { label: string; value: string; suggestions: readonly string[]; maxLength: number; placeholder?: string; onChange(v: string): void }) {
  const list = useId();
  return (
    <label className="field">
      <span>{props.label}</span>
      <input className="input" list={list} value={props.value} maxLength={props.maxLength} placeholder={props.placeholder} onChange={(e) => props.onChange(e.target.value)} />
      <datalist id={list}>
        {props.suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </label>
  );
}

/**
 * A pipette: the next click on an object in the room picks it. A second press, Esc, or leaving
 * the form lets go.
 */
export function PickObjectButton(props: { game: GameSession; onPick(id: string): void }) {
  const { t } = useI18n();
  const id = useId();
  const editor = useStore(props.game.stores.editor);
  const armed = editor.objectPickId === id;
  const onPick = useRef(props.onPick);
  onPick.current = props.onPick;
  useEffect(
    () => () => {
      if (props.game.stores.editor.get().objectPickId === id) props.game.setObjectPicking(null);
    },
    [props.game, id],
  );
  return (
    <Button
      size="sm"
      variant={armed ? 'accent' : 'default'}
      className="btn-icon"
      title={armed ? t('pickCancel') : t('pickObject')}
      aria-label={armed ? t('pickCancel') : t('pickObject')}
      aria-pressed={armed}
      onClick={() =>
        armed
          ? props.game.setObjectPicking(null)
          : props.game.setObjectPicking((picked) => {
              onPick.current(picked);
              props.game.setObjectPicking(null);
            }, id)
      }
    >
      <Icon name="pipette" />
    </Button>
  );
}

/** "Кому" of an object action: this object, another (from the list or by a click), a group, a tag, or (signals) all. */
export function TargetField(props: { value: ObjectTarget | undefined; fallback: ObjectTarget; onChange(v: ObjectTarget): void; game: GameSession; obj: SubspaceObject; allowAll?: boolean }) {
  const { t } = useI18n();
  const objects = useRoomObjects(props.game);
  const groups = useMemo(() => [...groupsOf(objects).values()], [objects]);
  const tags = useMemo(() => tagNames(objects), [objects]);
  const v = props.value ?? props.fallback;
  const others = objects.filter((o) => o.id !== props.obj.id);

  const simple = useContext(SimpleContext);
  const kinds: ObjectTarget['kind'][] = simple ? ['self', 'object'] : ['self', 'object', ...(groups.length ? (['group'] as const) : []), 'tag', ...(props.allowAll ? (['all'] as const) : [])];
  const switchTo = (kind: ObjectTarget['kind']) => {
    if (kind === v.kind) return;
    switch (kind) {
      case 'self':
        return props.onChange({ kind: 'self' });
      case 'object':
        return props.onChange({ kind: 'object', id: (others[0] ?? props.obj).id });
      case 'group':
        return groups[0] && props.onChange({ kind: 'group', id: groups[0].id });
      case 'tag':
        return props.onChange({ kind: 'tag', tag: tags[0] ?? '' });
      case 'all':
        return props.onChange({ kind: 'all' });
    }
  };

  // The objects it reaches are ringed in the room while the step is on screen.
  const reached = v.kind === 'object' ? objects.filter((o) => o.id === v.id) : v.kind === 'group' ? objects.filter((o) => o.group?.id === v.id) : v.kind === 'tag' && v.tag ? objects.filter((o) => o.tags?.includes(v.tag)) : [];
  useCoordMarkers(
    props.game,
    reached.filter((o) => o.id !== props.obj.id).map((o) => objectMarker(o, o.name, 'arrival')),
  );

  return (
    <div className="stack-sm">
      <Select<ObjectTarget['kind']> label={t('field_target')} help="target" value={v.kind} options={kinds.map((k) => ({ value: k, label: t(`target_${k}`) }))} onChange={switchTo} />
      {v.kind === 'object' && (
        <div className="row" style={{ alignItems: 'flex-end' }}>
          <div className="grow">
            <Select<string>
              label=""
              value={objects.some((o) => o.id === v.id) ? v.id : ''}
              options={[...(objects.some((o) => o.id === v.id) ? [] : [{ value: '', label: t('noTargetObject') }]), ...objects.map((o) => ({ value: o.id, label: o.id === props.obj.id ? `${o.name} (${t('target_self')})` : o.name }))]}
              onChange={(id) => id && props.onChange({ kind: 'object', id })}
            />
          </div>
          <PickObjectButton game={props.game} onPick={(id) => props.onChange({ kind: 'object', id })} />
        </div>
      )}
      {v.kind === 'group' && (
        <Select<string> label="" value={v.id} options={groups.map((g) => ({ value: g.id, label: g.name }))} onChange={(id) => props.onChange({ kind: 'group', id })} />
      )}
      {v.kind === 'tag' && <SuggestField label={t('field_tag')} value={v.tag} suggestions={tags} maxLength={LIMITS.maxTag} onChange={(tag) => props.onChange({ kind: 'tag', tag: tag.trim() })} />}
    </div>
  );
}

/** One object of the room, from the list or picked in the world with the pipette (a copy's template). */
export function ObjectRefField(props: { label: string; value: string; onChange(id: string): void; game: GameSession }) {
  const { t } = useI18n();
  const objects = useRoomObjects(props.game);
  // A template is a real object: copies are not offered as templates of more copies.
  const list = objects.filter((o) => !o.temp);
  const known = list.some((o) => o.id === props.value);
  const target = list.find((o) => o.id === props.value);
  useCoordMarkers(props.game, target ? [objectMarker(target, target.name, 'arrival')] : null);
  return (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      <div className="grow">
        <Select<string>
          label={props.label}
          value={known ? props.value : ''}
          options={[...(known ? [] : [{ value: '', label: t('noTargetObject') }]), ...list.map((o) => ({ value: o.id, label: o.name }))]}
          onChange={(id) => id && props.onChange(id)}
        />
      </div>
      <PickObjectButton game={props.game} onPick={props.onChange} />
    </div>
  );
}

/** "Кому" of a Матия action: whoever set the rule off, everyone near the object, everyone in the room. */
export function WhoField(props: { value: MatiaTarget | undefined; onChange(v: MatiaTarget): void }) {
  const { t } = useI18n();
  const v = props.value ?? { kind: 'trigger' };
  return (
    <div className="stack-sm">
      <Select<MatiaTarget['kind']>
        label={t('field_target')}
        help="who"
        value={v.kind}
        options={(['trigger', 'near', 'room'] as const).map((k) => ({ value: k, label: t(`who_${k}`) }))}
        onChange={(kind) => props.onChange(kind === 'near' ? { kind, radius: 3 } : { kind })}
      />
      {v.kind === 'near' && <NumberField label={t('field_radius')} value={v.radius} min={0.3} max={50} step={0.1} wide onChange={(radius) => props.onChange({ kind: 'near', radius })} />}
    </div>
  );
}

/** The list of actions in headed sections, with a search box on top. */
export function ActionPicker(props: { value: ActionType; onChange(type: ActionType): void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const presence = usePresence(open);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [open]);

  const q = query.trim().toLowerCase();
  // In the order ACTION_SECTION lists them: the switches of an object first, then what it does.
  const simple = useContext(SimpleContext);
  const found = (Object.keys(ACTION_SECTION) as ActionType[]).filter((type) => (!simple || SIMPLE_ACTIONS.includes(type)) && (!q || t(ACTIONS[type].label).toLowerCase().includes(q)));
  const sections = ACTION_SECTIONS.map((s) => ({ section: s, types: found.filter((type) => ACTION_SECTION[type] === s) })).filter((s) => s.types.length);
  const pick = (type: ActionType) => {
    setOpen(false);
    setQuery('');
    if (type !== props.value) props.onChange(type);
  };

  return (
    <div className="action-picker" ref={box}>
      <button type="button" className="input action-picker-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="grow">{t(ACTIONS[props.value].label)}</span>
        <Icon name="chevron" />
      </button>
      {presence.mounted && (
        <div className={`action-picker-menu card ${presence.className}`}>
          <input
            className="input"
            autoFocus
            value={query}
            placeholder={t('actionSearch')}
            aria-label={t('actionSearch')}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                setOpen(false);
              }
              if (e.key === 'Enter' && sections[0]) pick(sections[0].types[0]!);
            }}
          />
          <div className="action-picker-list">
            {sections.length === 0 && <span className="small muted">{t('actionNothingFound')}</span>}
            {sections.map(({ section, types }) => (
              <div key={section} className="stack-sm">
                <span className="action-picker-head">{t(`actsec_${section}`)}</span>
                {types.map((type) => (
                  <button key={type} type="button" className="object-list-item" aria-pressed={type === props.value} onClick={() => pick(type)}>
                    {t(ACTIONS[type].label)}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
