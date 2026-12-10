import { createContext, useContext, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { IS_PAGES } from '../../config/target';
import type { GameSession } from '../../game/GameSession';
import { accentVars, editorColors } from '../../game/editor/editorColors';
import { useI18n, type I18n } from '../../i18n';
import { RESERVED_PLAYER_NAMES, VAR_NAME_RE, validVarName } from '../../interaction/substitutions';
import { LIMITS } from '../../model/schemas';
import type { AssetStore } from '../../storage/AssetStore';
import type { MenuButton, VarDef, VarRef, VarScope, VarValue } from '../../types/interaction';
import type { SubspaceData, SubspaceObject } from '../../types/subspace';
import { collectVars, type VarPlace, type VarUse } from '../../model/varUsage';
import { Icon } from '../../ui/icons';
import { useStore } from '../../ui/hooks';
import { Dialog } from '../../ui/primitives/Dialog';
import { Button, Segmented, Select, TextField, Toggle } from '../../ui/primitives/controls';
import { Dropdown } from '../../ui/primitives/Dropdown';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { Store } from '../../utils/emitter';
import { evalNumber } from '../../utils/mathExpr';
import { ImagePickField } from './FieldEditor';
import { SignalsContext, SuggestField } from './LogicPickers';
import { logicLogOpen } from './LogicLogPanel';
import { varsGuideOpen } from './VarsGuide';

/** The game the rule builder edits, for fields that read or change the room (variable names). */
export const EditorGameContext = createContext<GameSession | null>(null);

/** The window with the room's variable list. */
export const varsDialogOpen = new Store(false);

const SCOPES: VarScope[] = ['player', 'subspace', 'local', 'group'];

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

/** The room as it is now, re-read on every change. */
export function useSubspace(game: GameSession): Readonly<SubspaceData> {
  const state = game.session.client.state;
  const [, setTick] = useState(0);
  useEffect(() => {
    const bump = () => setTick((n) => n + 1);
    const a = state.events.on('op', bump);
    const b = state.events.on('reset', bump);
    return () => {
      a();
      b();
    };
  }, [state]);
  return state.subspace;
}

/** Every variable of the room, wherever it is used (src/model/varUsage.ts), live. */
export function useRoomVars(game: GameSession): Map<string, VarUse> {
  const s = useSubspace(game);
  const objects = s.objects;
  const defs = s.varDefs;
  const values = s.variables;
  const achievements = s.achievements;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => collectVars(s), [objects, defs, values, achievements]);
}

/** Why a name can't be given to a new variable of the scope, or null when it can. */
export function varNameProblem(scope: VarScope, name: string, t: I18n['t']): string | null {
  if (!name) return null;
  if (scope === 'player' && RESERVED_PLAYER_NAMES.includes(name)) return t('varNameReserved');
  return validVarName(scope, name) ? null : t('varNameLatin');
}

/**
 * A variable's name in a rule step: typed, with the room's variables of the step's scope offered
 * under it. A new name is a new variable: the list picks it up by itself. New names are Latin; an
 * older name already in the rules stays as it is.
 */
export function VarNameField(props: { label: string; scope: VarScope; value: string; onChange(v: string): void }) {
  const { t } = useI18n();
  const game = useContext(EditorGameContext);
  const vars = useRoomVars(game!);
  const defs = useVarDefs(game!);
  const [draft, setDraft] = useState<string | null>(null);
  const [focus, setFocus] = useState(false);
  const [index, setIndex] = useState(0);
  const text = draft ?? props.value;
  const known = [...vars.values()].filter((u) => u.scope === props.scope).map((u) => u.name);
  const q = text.trim().toLowerCase();
  const offered = known.filter((n) => n.toLowerCase().includes(q) && n !== text.trim()).sort((a, b) => Number(!a.toLowerCase().startsWith(q)) - Number(!b.toLowerCase().startsWith(q)) || a.localeCompare(b));
  const clean = text.trim();
  const problem = known.includes(clean) ? null : varNameProblem(props.scope, clean, t);
  const commit = (name: string) => {
    setDraft(null);
    if (name && name !== props.value && (known.includes(name) || !varNameProblem(props.scope, name, t))) props.onChange(name);
  };
  const open = focus && offered.length > 0;
  return (
    <label className="field var-name-field" data-no-tokens>
      <span>{props.label}</span>
      <div className="var-name-box">
        <input
          className="input"
          value={text}
          maxLength={LIMITS.maxVarName}
          placeholder={t('varNamePlaceholder')}
          onFocus={() => setFocus(true)}
          onBlur={() => {
            setFocus(false);
            commit(clean);
          }}
          onChange={(e) => {
            setDraft(e.target.value);
            setIndex(0);
          }}
          onKeyDown={(e) => {
            if (open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault();
              setIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : offered.length - 1)) % offered.length);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              commit(open && draft !== null ? offered[index]! : clean);
            } else if (e.key === 'Escape') setDraft(null);
          }}
        />
        {open && (
          <div className="var-suggest card" role="listbox" onMouseDown={(e) => e.preventDefault()}>
            <div className="sk-scroll token-hints-body">
              {offered.map((name, i) => {
                const def = defs.find((d) => d.scope === props.scope && d.name === name);
                return (
                  <button key={name} type="button" role="option" aria-selected={i === index} data-active={i === index || undefined} className="token-hint" onMouseEnter={() => setIndex(i)} onClick={() => commit(name)}>
                    <code className="token-hint-name">{name}</code>
                    <span className="tiny muted token-hint-desc">{def?.description ?? ''}</span>
                    <span className="tiny token-hint-value">{def ? String(def.initial) : ''}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {problem ? <small className="tiny field-issue">{problem}</small> : clean && !known.includes(clean) && <small className="tiny muted">{t('varNewOne')}</small>}
    </label>
  );
}

/** Another variable for a step to take its value from: its scope and its name. */
export function VarRefField(props: { label: string; value: VarRef | undefined; onChange(v: VarRef): void }) {
  const { t } = useI18n();
  const game = useContext(EditorGameContext);
  const vars = useRoomVars(game!);
  const first = (scope: VarScope) => [...vars.values()].find((u) => u.scope === scope)?.name ?? '';
  const v = props.value ?? { scope: 'player', name: first('player') };
  return (
    <div className="field">
      <span>{props.label}</span>
      <div className="grid-2">
        <Select<VarScope> label="" value={v.scope} options={SCOPES.map((s) => ({ value: s, label: t(`scope_${s}`) }))} onChange={(scope) => props.onChange({ scope, name: first(scope) || v.name })} />
        <VarNameField label="" scope={v.scope} value={v.name} onChange={(name) => props.onChange({ ...v, name })} />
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
    props.onChange(kind === 'number' ? (evalNumber(draft) ?? 0) : draft);
    setDraft(null);
  };
  return (
    <div className="var-value">
      <Dropdown<ValueKind>
        className="input-compact"
        aria-label={t('varInitial')}
        value={kind}
        options={[
          { value: 'number', label: t('varType_number') },
          { value: 'text', label: t('varType_text') },
          { value: 'bool', label: t('varType_bool') },
        ]}
        onChange={(to) => {
          setDraft(null);
          props.onChange(to === 'bool' ? !!props.value : to === 'number' ? Number(props.value) || 0 : String(props.value));
        }}
      />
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

/** The places a variable is used in, one per rule, text, board: not the list itself or a value it holds. */
function usedPlaces(use: VarUse): VarPlace[] {
  const seen = new Set<string>();
  return use.places.filter((p) => {
    if (p.what === 'list' || p.what === 'value') return false;
    const key = `${p.objectId}:${p.ruleId ?? ''}:${p.what}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** "используется в 3 местах": one place is said a little otherwise. */
function usedInText(t: I18n['t'], n: number): string {
  return n === 0 ? t('varUnused') : n % 10 === 1 && n % 100 !== 11 ? t('varUsedInOne', { n }) : t('varUsedIn', { n });
}

/** Where a place is, in words: the object and the rule, or its text, its leaderboard. */
function placeText(t: I18n['t'], p: VarPlace, objects: readonly SubspaceObject[]): string {
  const o = objects.find((x) => x.id === p.objectId);
  const object = o?.name || t('varPlaceObject');
  if (p.what === 'achievement') return t('varPlaceAchievement');
  if (p.what === 'board') return t('varPlaceBoard', { object });
  if (p.ruleId) {
    const rule = o?.rules.find((r) => r.id === p.ruleId);
    return rule ? t('varPlaceRule', { object, rule: rule.name || t('varPlaceNoName') }) : t('varPlaceText', { object });
  }
  return t('varPlaceText', { object });
}

/** Renames a variable in place: a free Latin name, everywhere in the room at once. */
function RenameRow(props: { scope: VarScope; taken: (name: string) => boolean; remember: boolean; onRename(to: string): void; onCancel(): void }) {
  const { t } = useI18n();
  const [to, setTo] = useState('');
  const clean = to.trim();
  const problem = clean ? (props.taken(clean) ? t('varNameBusy') : varNameProblem(props.scope, clean, t)) : null;
  const ok = !!clean && !problem;
  return (
    <div className="stack-sm" data-no-tokens>
      <div className="row">
        <input
          className="input input-compact grow"
          autoFocus
          aria-label={t('varRenameTo')}
          placeholder={t('varRenameTo')}
          maxLength={LIMITS.maxVarName}
          value={to}
          onChange={(e) => setTo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && ok) props.onRename(clean);
            else if (e.key === 'Escape') props.onCancel();
          }}
        />
        <Button size="sm" disabled={!ok} onClick={() => props.onRename(clean)}>
          {t('varRenameApply')}
        </Button>
        <Button size="sm" variant="ghost" onClick={props.onCancel}>
          {t('cancel')}
        </Button>
      </div>
      {problem && <small className="tiny field-issue">{problem}</small>}
      <span className="tiny muted">{props.remember ? t('varRenameMoves') : t('varRenameEverywhere')}</span>
    </div>
  );
}

/**
 * One variable of the list: name and starting value, description, "remember" for a player's,
 * where it is used (a click on a place picks that object), rename. It goes only when unused.
 */
function VarRow(props: { game: GameSession; use: VarUse; def: VarDef | undefined; live?: VarValue; objects: readonly SubspaceObject[]; taken(name: string): boolean; onDef(d: VarDef): void; onRemove(): void; onReset?(): void }) {
  const { t } = useI18n();
  const { use, game } = props;
  const def: VarDef = props.def ?? { name: use.name, scope: use.scope, initial: 0 };
  const places = usedPlaces(use);
  const [open, setOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [done, setDone] = useState(false);
  const old = !VAR_NAME_RE.test(use.name);
  return (
    <div className="var-def">
      <div className="var-def-head">
        <strong className="var-def-name" title={use.name}>
          {use.name}
        </strong>
        <CompactValue value={def.initial} onChange={(initial) => props.onDef({ ...def, initial })} />
        {places.length === 0 && (
          <button type="button" className="var-def-remove" onClick={props.onRemove} title={t('varDelete')} aria-label={t('varDelete')}>
            <Icon name="close" />
          </button>
        )}
      </div>
      <input
        className="input input-compact var-def-desc"
        data-no-tokens
        placeholder={t('varDescription')}
        aria-label={t('varDescription')}
        maxLength={LIMITS.maxVarDescription}
        value={def.description ?? ''}
        onChange={(e) => props.onDef({ ...def, description: e.target.value || undefined })}
      />
      {use.scope === 'player' && (
        <div className="var-def-foot">
          <Toggle label={<span className="tiny">{t('varRemember')}</span>} checked={!!def.remember} onChange={(remember) => props.onDef({ ...def, remember: remember || undefined })} />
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
      {use.scope === 'player' && <span className="tiny muted">{def.remember ? (IS_PAGES ? t('varRememberPages') : '') : t('varForgetHint')}</span>}
      {use.scope === 'subspace' && props.live !== undefined && (
        <span className="tiny muted">
          {t('varNow')}: {String(props.live)}
        </span>
      )}
      <div className="var-def-foot">
        {places.length ? (
          <button type="button" className="link-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '▾' : '▸'} {usedInText(t, places.length)}
          </button>
        ) : (
          <span className="tiny muted">{usedInText(t, 0)}</span>
        )}
        {!renaming && (
          <button type="button" className="link-btn" onClick={() => setRenaming(true)}>
            {t('varRename')}
          </button>
        )}
      </div>
      {open && (
        <div className="var-places">
          {places.map((p, i) => (
            <button
              key={i}
              type="button"
              className="link-btn var-place"
              disabled={!p.objectId}
              onClick={() => {
                if (!p.objectId) return;
                game.select(p.objectId);
                varsDialogOpen.set(false);
              }}
            >
              {placeText(t, p, props.objects)}
            </button>
          ))}
        </div>
      )}
      {old && !renaming && <span className="tiny field-issue">{t('varOldName')}</span>}
      {renaming && (
        <RenameRow
          scope={use.scope}
          taken={props.taken}
          remember={use.scope === 'player' && !!def.remember}
          onCancel={() => setRenaming(false)}
          onRename={(to) => {
            game.session.client.renameVar(use.scope, use.name, to);
            setRenaming(false);
          }}
        />
      )}
    </div>
  );
}

/**
 * The window with the room's variables: every one the room uses, found by itself (nothing to add
 * by hand), with its starting value, words, where it is used, and a rename.
 */
export function VarDefsDialog(props: { game: GameSession }) {
  const { t } = useI18n();
  const open = useStore(varsDialogOpen);
  const { game } = props;
  const client = game.session.client;
  const s = useSubspace(game);
  const vars = useRoomVars(game);
  const defs = s.varDefs ?? [];
  const [scope, setScope] = useState<VarScope>('player');
  const mine = [...vars.values()].filter((u) => u.scope === scope).sort((a, b) => a.name.localeCompare(b.name));
  // A variable's settings are kept in the list only once something differs from "0, no words".
  const saveDef = (d: VarDef) => {
    const rest = defs.filter((x) => !(x.scope === d.scope && x.name === d.name));
    const plain = d.initial === 0 && !d.description && !d.remember;
    if (!plain && rest.length >= LIMITS.maxVars) return;
    client.setVarDefs(plain ? rest : [...rest, d]);
  };
  const remove = (use: VarUse) => {
    client.setVarDefs(defs.filter((x) => !(x.scope === use.scope && x.name === use.name)));
    if (use.scope === 'subspace' && Object.hasOwn(s.variables, use.name)) client.deleteVariable(use.name);
    if (use.scope === 'local' || use.scope === 'group') {
      for (const o of s.objects) {
        if (use.scope === 'group' && o.kind !== 'group') continue;
        if (!Object.hasOwn(o.localVars, use.name)) continue;
        client.updateObject({ ...o, localVars: Object.fromEntries(Object.entries(o.localVars).filter(([name]) => name !== use.name)) });
      }
    }
  };
  return (
    <Dialog open={open} onClose={() => varsDialogOpen.set(false)} label={t('varsWindow')} width={520} phone="tall">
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
        <span className="small muted">
          <span className="ph-hint">{t('varsWindowHint')} </span>
          <button type="button" className="link-btn" onClick={() => varsGuideOpen.set(true)}>
            {t('varsGuideLink')}
          </button>
        </span>
        <Segmented<VarScope> value={scope} onChange={setScope} options={SCOPES.map((sc) => ({ value: sc, label: t(`scope_${sc}`) }))} />
        <span className="tiny muted">
          {t(`varHead_${scope}`)}
          {scope === 'local' ? `. ${t('varPerObject')}` : scope === 'group' ? `. ${t('varPerGroup')}` : ''}
        </span>
        <div className="stack-sm var-defs scroll">
          {mine.length === 0 && <span className="small muted">{t('varNoneYet')}</span>}
          {mine.map((use) => (
            <VarRow
              key={use.name}
              game={game}
              use={use}
              def={defs.find((d) => d.scope === use.scope && d.name === use.name)}
              live={use.scope === 'subspace' ? s.variables[use.name] : undefined}
              objects={s.objects}
              taken={(name) => vars.has(`${use.scope}:${name}`)}
              onDef={saveDef}
              onRemove={() => remove(use)}
              onReset={use.scope === 'player' ? () => client.resetPlayerVar(use.name) : undefined}
            />
          ))}
        </div>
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
  const room = useRoomVars(game);
  const playerDefs = defs.filter((d) => d.scope === 'player');
  const playerNames = [...room.values()].filter((u) => u.scope === 'player').map((u) => u.name);
  const subspaceNames = [...room.values()].filter((u) => u.scope === 'subspace').map((u) => u.name).sort();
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
            const names = [...new Set([...playerNames, ...Object.keys(own)])].sort();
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
