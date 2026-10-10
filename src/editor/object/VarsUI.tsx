import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { IS_PAGES } from '../../config/target';
import type { GameSession } from '../../game/GameSession';
import { accentVars, editorColors } from '../../game/editor/editorColors';
import { useI18n } from '../../i18n';
import { LIMITS } from '../../model/schemas';
import type { AssetStore } from '../../storage/AssetStore';
import type { MenuButton, VarDef, VarRef, VarScope, VarValue } from '../../types/interaction';
import type { SubspaceObject } from '../../types/subspace';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { Dialog } from '../../ui/primitives/Dialog';
import { Button, Segmented, Select, TextField, Toggle } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { Store } from '../../utils/emitter';
import { ImagePickField } from './FieldEditor';
import { SignalsContext, SuggestField, useRoomObjects } from './LogicPickers';
import { logicLogOpen } from './LogicLogPanel';

/** The game the rule builder edits, for fields that read or change the room (variable names). */
export const EditorGameContext = createContext<GameSession | null>(null);

/** The window with the room's variable list. */
export const varsDialogOpen = new Store(false);

const SCOPES: VarScope[] = ['player', 'subspace', 'local'];

/** The room's variable list, live. */
export function useVarDefs(game: GameSession): readonly VarDef[] {
  const state = game.session.client.state;
  const [defs, setDefs] = useState(() => state.subspace.varDefs ?? []);
  useEffect(() => {
    const sync = () => setDefs(state.subspace.varDefs ?? []);
    const a = state.events.on('op', sync);
    const b = state.events.on('reset', sync);
    return () => {
      a();
      b();
    };
  }, [state]);
  return defs;
}

/** The room's subspace variables, live. */
function useSubspaceVars(game: GameSession): Record<string, VarValue> {
  const state = game.session.client.state;
  const [vars, setVars] = useState(() => state.subspace.variables);
  useEffect(() => {
    const sync = () => setVars(state.subspace.variables);
    const a = state.events.on('op', sync);
    const b = state.events.on('reset', sync);
    return () => {
      a();
      b();
    };
  }, [state]);
  return vars;
}

function addDef(game: GameSession, def: VarDef): void {
  const defs = game.session.client.state.subspace.varDefs ?? [];
  if (defs.some((d) => d.scope === def.scope && d.name === def.name) || defs.length >= LIMITS.maxVars) return;
  game.session.client.setVarDefs([...defs, def]);
}

/** Names the rules and the world use that the list does not have yet (rooms from before the list). */
function foundNames(objects: readonly SubspaceObject[], vars: Record<string, VarValue>, defs: readonly VarDef[]): VarRef[] {
  const seen = new Map<string, VarRef>();
  const add = (scope: VarScope, name: string) => {
    if (name && !defs.some((d) => d.scope === scope && d.name === name)) seen.set(`${scope}:${name}`, { scope, name });
  };
  for (const name of Object.keys(vars)) add('subspace', name);
  for (const o of objects) {
    for (const name of Object.keys(o.localVars)) add('local', name);
    for (const r of o.rules) {
      for (const c of r.conditions) if (c.type === 'variable') add(c.scope, c.name);
      for (const a of [...r.actions, ...(r.else ?? [])]) {
        if (a.type === 'setVar' || a.type === 'askPlayer') add(a.scope, a.name);
      }
    }
  }
  return [...seen.values()];
}

/**
 * A variable's name in a rule step: picked from the room's list for the step's scope. A name
 * that is not in the list (an older rule) stays, marked, with a button to add it.
 */
export function VarNameField(props: { label: string; scope: VarScope; value: string; onChange(v: string): void }) {
  const { t } = useI18n();
  const game = useContext(EditorGameContext);
  const defs = useVarDefs(game!);
  const names = defs.filter((d) => d.scope === props.scope).map((d) => d.name);
  const listed = names.includes(props.value);
  return (
    <div className="stack-sm">
      <Select<string>
        label={props.label}
        value={props.value}
        options={[...(listed ? [] : [{ value: props.value, label: `${props.value} (?)` }]), ...names.map((n) => ({ value: n, label: n }))]}
        onChange={props.onChange}
      />
      {!listed && (
        <div className="row-wrap">
          <span className="tiny muted grow">{names.length ? t('varNotInList', { name: props.value }) : t('varNoneOfScope')}</span>
          <Button size="sm" variant="ghost" onClick={() => game && addDef(game, { name: props.value, scope: props.scope, initial: 0 })}>
            {t('varAddToList')}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => varsDialogOpen.set(true)}>
            {t('openVarList')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Another variable for a step to take its value from: its scope and its name. */
export function VarRefField(props: { label: string; value: VarRef | undefined; onChange(v: VarRef): void }) {
  const { t } = useI18n();
  const game = useContext(EditorGameContext);
  const defs = useVarDefs(game!);
  const v = props.value ?? { scope: 'player', name: defs.find((d) => d.scope === 'player')?.name ?? '' };
  return (
    <div className="field">
      <span>{props.label}</span>
      <div className="grid-2">
        <Select<VarScope>
          label=""
          value={v.scope}
          options={SCOPES.map((s) => ({ value: s, label: t(`scope_${s}`) }))}
          onChange={(scope) => props.onChange({ scope, name: defs.find((d) => d.scope === scope)?.name ?? v.name })}
        />
        {v.name ? (
          <VarNameField label="" scope={v.scope} value={v.name} onChange={(name) => props.onChange({ ...v, name })} />
        ) : (
          <span className="tiny muted">{t('varNoneOfScope')}</span>
        )}
      </div>
    </div>
  );
}

/** A menu's buttons: label, price, picture and the signal each one sends (up to six). */
export function MenuButtonsField(props: { label: string; value: MenuButton[]; onChange(v: MenuButton[]): void; assets: AssetStore }) {
  const { t } = useI18n();
  const signals = useContext(SignalsContext);
  const list = props.value;
  const set = (i: number, patch: Partial<MenuButton>) => props.onChange(list.map((b, j) => (j === i ? { ...b, ...patch } : b)));
  return (
    <div className="field">
      <span>{props.label}</span>
      <div className="stack-sm">
        {list.map((b, i) => (
          <div key={i} className="menu-button-edit">
            <div className="row">
              <strong className="tiny grow">#{i + 1}</strong>
              {list.length > 1 && (
                <Button size="sm" variant="ghost" onClick={() => props.onChange(list.filter((_, j) => j !== i))}>
                  <Icon name="close" />
                </Button>
              )}
            </div>
            <div className="grid-2">
              <TextField label={t('menuButtonLabel')} value={b.label} maxLength={LIMITS.maxMenuLabel} onChange={(label) => set(i, { label })} />
              <TextField label={t('menuButtonPrice')} value={b.price} maxLength={LIMITS.maxMenuPrice} onChange={(price) => set(i, { price })} />
            </div>
            <SuggestField label={t('field_signal')} value={b.signal} suggestions={signals} maxLength={LIMITS.maxSignalName} placeholder={t('signalPlaceholder')} onChange={(signal) => set(i, { signal: signal.replace(/\s+/g, '_') })} />
            <ImagePickField label={t('menuButtonImage')} value={b.image} assets={props.assets} onChange={(image) => set(i, { image })} />
          </div>
        ))}
        {list.length < LIMITS.maxMenuButtons && (
          <div>
            <Button size="sm" variant="ghost" onClick={() => props.onChange([...list, { label: '', price: '', image: null, signal: '' }])}>
              + {t('menuAddButton')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

/** One line of the list: name, starting value, description, and "remember" for a player's. */
type ValueKind = 'number' | 'text' | 'bool';
const kindOf = (v: VarValue): ValueKind => (typeof v === 'boolean' ? 'bool' : typeof v === 'number' ? 'number' : 'text');

/** A starting value in one line: its type, then the value (a switch for yes/no). */
function CompactValue(props: { value: VarValue; onChange(v: VarValue): void }) {
  const { t } = useI18n();
  const kind = kindOf(props.value);
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.replace(',', '.'));
    props.onChange(kind === 'number' ? (Number.isFinite(n) ? n : 0) : draft);
    setDraft(null);
  };
  return (
    <div className="var-value">
      <select
        className="input input-compact"
        aria-label={t('varInitial')}
        value={kind}
        onChange={(e) => {
          const to = e.target.value as ValueKind;
          setDraft(null);
          props.onChange(to === 'bool' ? !!props.value : to === 'number' ? Number(props.value) || 0 : String(props.value));
        }}
      >
        <option value="number">{t('varType_number')}</option>
        <option value="text">{t('varType_text')}</option>
        <option value="bool">{t('varType_bool')}</option>
      </select>
      {kind === 'bool' ? (
        <Toggle label="" checked={props.value === true} onChange={props.onChange} />
      ) : (
        <input
          className="input input-compact grow"
          aria-label={t('varInitial')}
          inputMode={kind === 'number' ? 'decimal' : undefined}
          value={draft ?? String(props.value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
      )}
    </div>
  );
}

/** One line of the list: name and starting value, description under it, "remember" for a player's. */
function DefRow(props: { def: VarDef; onChange(d: VarDef): void; onRemove(): void; live?: VarValue; onReset?(): void }) {
  const { t } = useI18n();
  const { def } = props;
  const [done, setDone] = useState(false);
  return (
    <div className="var-def">
      <div className="var-def-head">
        <strong className="var-def-name">{def.name}</strong>
        <CompactValue value={def.initial} onChange={(initial) => props.onChange({ ...def, initial })} />
        <button type="button" className="var-def-remove" onClick={props.onRemove} title={t('varDelete')} aria-label={t('varDelete')}>
          <Icon name="close" />
        </button>
      </div>
      <input
        className="input input-compact var-def-desc"
        placeholder={t('varDescription')}
        aria-label={t('varDescription')}
        maxLength={LIMITS.maxVarDescription}
        value={def.description ?? ''}
        onChange={(e) => props.onChange({ ...def, description: e.target.value || undefined })}
      />
      {def.scope === 'player' && (
        <div className="var-def-foot">
          <Toggle label={<span className="tiny">{t('varRemember')}</span>} checked={!!def.remember} onChange={(remember) => props.onChange({ ...def, remember: remember || undefined })} />
          {props.onReset && (
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                props.onReset?.();
                setDone(true);
              }}
            >
              {done ? t('varResetDone') : t('varResetAll')}
            </button>
          )}
        </div>
      )}
      {def.scope === 'player' && <span className="tiny muted">{def.remember ? (IS_PAGES ? t('varRememberPages') : '') : t('varForgetHint')}</span>}
      {def.scope === 'subspace' && props.live !== undefined && (
        <span className="tiny muted">
          {t('varNow')}: {String(props.live)}
        </span>
      )}
    </div>
  );
}

function AddDef(props: { scope: VarScope; taken: string[]; onAdd(name: string): void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const clean = name.trim();
  const ok = clean.length > 0 && !props.taken.includes(clean);
  const add = () => {
    if (!ok) return;
    props.onAdd(clean);
    setName('');
  };
  return (
    <div className="row">
      <input className="input input-compact grow" placeholder={t('varNewName')} aria-label={t('varNewName')} maxLength={LIMITS.maxVarName} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
      <Button size="sm" disabled={!ok} onClick={add}>
        + {t('varAddNew')}
      </Button>
    </div>
  );
}

/** The window with the room's variable list: what each one is, where it lives, what it starts at. */
export function VarDefsDialog(props: { game: GameSession }) {
  const { t } = useI18n();
  const open = useStore(varsDialogOpen);
  const { game } = props;
  const client = game.session.client;
  const defs = useVarDefs(game);
  const vars = useSubspaceVars(game);
  const objects = useRoomObjects(game);
  const [scope, setScope] = useState<VarScope>('player');
  const found = useMemo(() => foundNames(objects, vars, defs), [objects, vars, defs]);
  const save = (next: VarDef[]) => client.setVarDefs(next);
  const mine = defs.filter((d) => d.scope === scope);
  return (
    <Dialog open={open} onClose={() => varsDialogOpen.set(false)} label={t('varsWindow')} width={520}>
      <div className="stack">
        <div className="row">
          <h2 className="h2 grow field-label">
            {t('varsWindow')}
            <InfoTip id="varsWindow" />
          </h2>
          <Button variant="ghost" className="btn-icon" aria-label={t('close')} onClick={() => varsDialogOpen.set(false)}>
            <Icon name="close" />
          </Button>
        </div>
        <span className="small muted">{t('varsWindowHint')}</span>
        <Segmented<VarScope> value={scope} onChange={setScope} options={SCOPES.map((s) => ({ value: s, label: t(`scope_${s}`) }))} />
        <span className="tiny muted">
          {t(`varHead_${scope}`)}
          {scope === 'local' ? `. ${t('varPerObject')}` : ''}
        </span>
        <div className="stack-sm var-defs scroll">
          {mine.length === 0 && <span className="small muted">{t('varNone')}</span>}
          {mine.map((d) => (
            <DefRow
              key={d.name}
              def={d}
              live={vars[d.name]}
              onChange={(next) => save(defs.map((x) => (x === d ? next : x)))}
              onRemove={() => {
                save(defs.filter((x) => x !== d));
                if (d.scope === 'subspace' && d.name in vars) client.deleteVariable(d.name);
              }}
              onReset={d.scope === 'player' ? () => client.resetPlayerVar(d.name) : undefined}
            />
          ))}
        </div>
        <AddDef scope={scope} taken={mine.map((d) => d.name)} onAdd={(name) => addDef(game, { name, scope, initial: 0 })} />
        {found.length > 0 && (
          <>
            <hr className="divider" />
            <span className="small">{t('varFound')}</span>
            <div className="row-wrap">
              {found.map((f) => (
                <Button key={`${f.scope}:${f.name}`} size="sm" variant="ghost" onClick={() => addDef(game, { ...f, initial: f.scope === 'subspace' ? (vars[f.name] ?? 0) : 0 })}>
                  + {f.name} ({t(`scope_${f.scope}`)})
                </Button>
              ))}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}

/**
 * The live variables, beside the editor (and on screen while playing, with the log): every
 * player's and the subspace's, in tabs, editable by hand to test a rule.
 */
export function LiveVarsPanel(props: { game: GameSession; docked: boolean }) {
  const { t } = useI18n();
  const { game } = props;
  const client = game.session.client;
  const accent = useStore(editorColors).accent;
  const [tab, setTab] = useState<'players' | 'subspace'>('players');
  const players = useStore(client.playerVars);
  const people = useStore(game.stores.players);
  const vars = useSubspaceVars(game);
  const defs = useVarDefs(game);
  const asGuest = useStore(client.asGuest);
  const nameOf = (id: string) => {
    if (id === client.selfId) return `${t('you')}${asGuest ? ` (${t('playAsGuest').toLowerCase()})` : ''}`;
    const p = people.find((x) => x.id === id);
    return p ? (p.username ? `@${p.username}` : p.name) : id.slice(0, 8);
  };
  const playerDefs = defs.filter((d) => d.scope === 'player');
  const subspaceNames = [...new Set([...defs.filter((d) => d.scope === 'subspace').map((d) => d.name), ...Object.keys(vars)])].sort();
  // Yourself first, then the others.
  const ids = Object.keys(players).sort((a, b) => (a === client.selfId ? -1 : b === client.selfId ? 1 : nameOf(a).localeCompare(nameOf(b))));

  return (
    <section className="live-vars card float-in" data-docked={props.docked || undefined} style={accentVars(accent) as CSSProperties} aria-label={t('section_variables')}>
      <div className="row">
        <strong className="small grow">{t('section_variables')}</strong>
        <Button size="sm" variant="ghost" className="btn-icon" title={t('openVarList')} aria-label={t('openVarList')} onClick={() => varsDialogOpen.set(true)}>
          <Icon name="list" />
        </Button>
        <Button size="sm" variant="ghost" className="btn-icon" aria-label={t('close')} title={t('close')} onClick={() => logicLogOpen.set(false)}>
          <Icon name="close" />
        </Button>
      </div>
      <Segmented<'players' | 'subspace'>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'players', label: t('liveVarsPlayers') },
          { value: 'subspace', label: t('liveVarsSubspace') },
        ]}
      />
      <div className="live-vars-list">
        {tab === 'players' &&
          ids.map((id) => {
            const own = players[id] ?? {};
            const names = [...new Set([...playerDefs.map((d) => d.name), ...Object.keys(own)])];
            return (
              <div key={id} className="stack-sm live-vars-player">
                <strong className="tiny">{nameOf(id)}</strong>
                {names.length === 0 && <span className="tiny muted">{t('varNone')}</span>}
                {names.map((name) => (
                  <LiveValue key={name} name={name} value={own[name] ?? playerDefs.find((d) => d.name === name)?.initial ?? 0} unset={!Object.hasOwn(own, name)} onChange={(v) => client.setPlayerVar(id, name, v)} />
                ))}
              </div>
            );
          })}
        {tab === 'subspace' && (
          <div className="stack-sm">
            {subspaceNames.length === 0 && <span className="tiny muted">{t('varNone')}</span>}
            {subspaceNames.map((name) => (
              <LiveValue key={name} name={name} value={vars[name] ?? defs.find((d) => d.scope === 'subspace' && d.name === name)?.initial ?? 0} unset={!Object.hasOwn(vars, name)} onChange={(v) => client.setVariable(name, v)} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** One live value: its name and what it holds now, changeable in place. */
function LiveValue(props: { name: string; value: VarValue; unset: boolean; onChange(v: VarValue): void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Number(draft.replace(',', '.'));
    props.onChange(typeof props.value === 'number' && draft.trim() !== '' && Number.isFinite(n) ? n : draft === 'true' ? true : draft === 'false' ? false : draft);
    setDraft(null);
  };
  if (typeof props.value === 'boolean') return <Toggle label={props.name} checked={props.value} onChange={props.onChange} />;
  return (
    <label className="live-var">
      <span className="tiny grow">{props.name}</span>
      <input
        className="input input-compact live-var-input"
        data-unset={props.unset || undefined}
        value={draft ?? String(props.value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
    </label>
  );
}
