import { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import type { GameSession } from '../../game/GameSession';
import { LIMITS } from '../../model/schemas';
import type { VarValue } from '../../types/interaction';
import type { SubspaceObject } from '../../types/subspace';
import { Button, Section } from '../../ui/primitives/controls';
import { VarValueField } from './FieldEditor';
import { Icon } from '../../ui/icons';

/** The room's shared variables, live: every op that changes them re-renders. */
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

function AddVar(props: { taken: Record<string, VarValue>; other: Record<string, VarValue>; full: boolean; onAdd(name: string): void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const clean = name.trim();
  const clash = Object.hasOwn(props.other, clean);
  const ok = clean.length > 0 && !(clean in props.taken) && !clash && !props.full;
  const add = () => {
    if (!ok) return;
    props.onAdd(clean);
    setName('');
  };
  return (
    <div className="row">
      <input
        className="input grow"
        aria-label={t('varNewName')}
        placeholder={t('varNewName')}
        maxLength={LIMITS.maxVarName}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && add()}
      />
      <Button size="sm" disabled={!ok} onClick={add}>
        + {t('varAdd')}
      </Button>
      {clash && <span className="tiny muted">{t('varNameTaken')}</span>}
    </div>
  );
}

/**
 * What the world remembers right now: this object's own variables and the subspace's shared ones,
 * updated live as rules change them, and editable by hand (to test a rule or undo a stuck state).
 */
export function VariablesSection(props: { obj: SubspaceObject; set(o: SubspaceObject): void; game: GameSession }) {
  const { t } = useI18n();
  const { obj, set, game } = props;
  const client = game.session.client;
  const shared = useSubspaceVars(game);
  const local = obj.localVars;
  const localNames = Object.keys(local).sort();
  const sharedNames = Object.keys(shared).sort();
  const setLocal = (name: string, value: VarValue) => set({ ...obj, localVars: { ...obj.localVars, [name]: value } });
  const removeLocal = (name: string) => {
    const next = { ...obj.localVars };
    delete next[name];
    set({ ...obj, localVars: next });
  };
  return (
    <Section title={t('section_variables')} right={<span className="tiny muted">{localNames.length + sharedNames.length || ''}</span>}>
      <strong className="small">{t('varsObject')}</strong>
      {localNames.length === 0 && <span className="tiny muted">{t('varNone')}</span>}
      {localNames.map((name) => (
        <div className="row" key={name} style={{ alignItems: 'flex-end' }}>
          <div className="grow">
            <VarValueField label={name} value={local[name]!} onChange={(v) => setLocal(name, v)} />
          </div>
          <Button size="sm" variant="ghost" aria-label={t('varRemove')} title={t('varRemove')} onClick={() => removeLocal(name)}>
            <Icon name="close" />
          </Button>
        </div>
      ))}
      <AddVar taken={local} other={shared} full={localNames.length >= LIMITS.maxVars} onAdd={(name) => setLocal(name, 0)} />
      <hr className="divider" />
      <strong className="small">{t('varsSubspace')}</strong>
      {sharedNames.length === 0 && <span className="tiny muted">{t('varNone')}</span>}
      {sharedNames.map((name) => (
        <VarValueField key={name} label={name} value={shared[name]!} onChange={(v) => client.setVariable(name, v)} />
      ))}
      <AddVar taken={shared} other={local} full={sharedNames.length >= LIMITS.maxVars} onAdd={(name) => client.setVariable(name, 0)} />
      <span className="tiny muted">{t('varLiveHint')}</span>
    </Section>
  );
}
