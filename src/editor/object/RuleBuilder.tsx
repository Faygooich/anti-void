import { useI18n, type MessageKey } from '../../i18n';
import { ACTION_TYPES, ACTIONS } from '../../interaction/actions';
import { CONDITION_TYPES, CONDITIONS } from '../../interaction/conditions';
import type { FieldSpec } from '../../interaction/fields';
import { TRIGGER_TYPES, TRIGGERS } from '../../interaction/triggers';
import { createRule } from '../../model/subspace';
import type { AssetStore } from '../../storage/AssetStore';
import type { ActionType, ConditionType, InteractionAction, InteractionCondition, InteractionRule, TriggerType } from '../../types/interaction';
import { Button, NumberField, Select, Toggle } from '../../ui/primitives/controls';
import type { GameSession } from '../../game/GameSession';
import type { SubspaceObject } from '../../types/subspace';
import { ActionPoint, isPointAction } from './ActionPoint';
import { FieldEditor } from './FieldEditor';
import { Icon } from '../../ui/icons';

// Registry entries are keyed by type; these helpers re-join what TypeScript splits per type.
function fieldsOf<T extends object>(list: unknown): FieldSpec<T>[] {
  return list as FieldSpec<T>[];
}

function Fields<T extends object>(props: { specs: FieldSpec<T>[]; value: T; onChange(v: T): void; assets: AssetStore }) {
  if (!props.specs.length) return null;
  return (
    <div className="stack-sm">
      {props.specs.filter((spec) => !spec.when || (props.value as Record<string, unknown>)[spec.when]).map((spec) => (
        <FieldEditor key={spec.key} spec={spec} value={props.value} onChange={props.onChange} assets={props.assets} />
      ))}
    </div>
  );
}

/** Short explanations under the steps that aren't obvious from their name. */
const HINTS: Partial<Record<ActionType | ConditionType, MessageKey>> = {
  variable: 'hint_variable',
  setLocalVar: 'hint_localVar',
  setSubspaceVar: 'hint_subspaceVar',
  playAnimation: 'hint_playAnimation',
  setSprite: 'hint_setSprite',
  playSound: 'hint_playSound',
  wait: 'hint_wait',
  setFog: 'hint_ambience',
  setLight: 'hint_ambience',
  setParticles: 'hint_ambience',
  resetAmbience: 'hint_resetAmbience',
  setGlow: 'hint_setGlow',
  flash: 'hint_screenFx',
  lightning: 'hint_screenFx',
  shake: 'hint_screenFx',
};

function Hint(props: { type: ActionType | ConditionType }) {
  const { t } = useI18n();
  const key = HINTS[props.type];
  return key ? <span className="tiny muted">{t(key)}</span> : null;
}

function RuleCard(props: { rule: InteractionRule; onChange(r: InteractionRule): void; onRemove(): void; assets: AssetStore; game: GameSession; obj: SubspaceObject }) {
  const { t } = useI18n();
  const { rule, onChange, assets } = props;
  const set = (patch: Partial<InteractionRule>) => onChange({ ...rule, ...patch });

  const setCondition = (i: number, c: InteractionCondition) => set({ conditions: rule.conditions.map((x, j) => (j === i ? c : x)) });
  const setAction = (i: number, a: InteractionAction) => set({ actions: rule.actions.map((x, j) => (j === i ? a : x)) });

  return (
    <div className="rule float-in">
      <div className="row">
        <div className="grow">
          <Toggle label="" checked={rule.enabled} onChange={(v) => set({ enabled: v })} />
        </div>
        <Button size="sm" variant="ghost" className="btn-quiet-danger" onClick={props.onRemove}>
          {t('remove')}
        </Button>
      </div>

      <div className="rule-step">
        <span className="tag">{t('ruleWhen')}</span>
        <Select<TriggerType>
          label=""
          value={rule.trigger.type}
          options={TRIGGER_TYPES.map((type) => ({ value: type, label: t(TRIGGERS[type].label) }))}
          onChange={(type) => set({ trigger: TRIGGERS[type].create() })}
        />
        <Fields specs={fieldsOf(TRIGGERS[rule.trigger.type].fields)} value={rule.trigger} onChange={(trigger) => set({ trigger })} assets={assets} />
      </div>

      <div className="rule-step">
        <span className="tag">{t('ruleIf')}</span>
        {rule.conditions.map((c, i) => (
          <div key={i} className="rule-item">
            <div className="row">
              <div className="grow">
                <Select<ConditionType>
                  label=""
                  value={c.type}
                  options={CONDITION_TYPES.map((type) => ({ value: type, label: t(CONDITIONS[type].label) }))}
                  onChange={(type) => setCondition(i, CONDITIONS[type].create())}
                />
              </div>
              <Button size="sm" variant="ghost" onClick={() => set({ conditions: rule.conditions.filter((_, j) => j !== i) })}>
                <Icon name="close" />
              </Button>
            </div>
            <Fields specs={fieldsOf(CONDITIONS[c.type].fields)} value={c} onChange={(v) => setCondition(i, v)} assets={assets} />
            <Hint type={c.type} />
          </div>
        ))}
        <div>
          <Button size="sm" variant="ghost" onClick={() => set({ conditions: [...rule.conditions, CONDITIONS.always.create()] })}>
            + {t('addCondition')}
          </Button>
        </div>
      </div>

      <div className="rule-step">
        <span className="tag">{t('ruleThen')}</span>
        {rule.actions.map((a, i) => (
          <div key={i} className="rule-item">
            <div className="row">
              <div className="grow">
                <Select<ActionType>
                  label=""
                  value={a.type}
                  options={ACTION_TYPES.map((type) => ({ value: type, label: t(ACTIONS[type].label) }))}
                  onChange={(type) => setAction(i, ACTIONS[type].create())}
                />
              </div>
              <Button size="sm" variant="ghost" onClick={() => set({ actions: rule.actions.filter((_, j) => j !== i) })}>
                <Icon name="close" />
              </Button>
            </div>
            <Fields specs={fieldsOf(ACTIONS[a.type].fields)} value={a} onChange={(v) => setAction(i, v)} assets={assets} />
            {isPointAction(a) && <ActionPoint action={a} onChange={(v) => setAction(i, v)} game={props.game} obj={props.obj} />}
            <Hint type={a.type} />
          </div>
        ))}
        <div>
          <Button size="sm" variant="ghost" onClick={() => set({ actions: [...rule.actions, { ...ACTIONS.showText.create(), text: t('defaultText') }] })}>
            + {t('addAction')}
          </Button>
        </div>
      </div>

      <NumberField label={t('cooldown')} value={rule.cooldown} min={0} max={600} step={0.1} onChange={(v) => set({ cooldown: v })} />
    </div>
  );
}

/** Visual Trigger → Conditions → Actions builder. Everything it produces is plain JSON. */
export function RuleBuilder(props: { rules: InteractionRule[]; onChange(rules: InteractionRule[]): void; assets: AssetStore; game: GameSession; obj: SubspaceObject }) {
  const { t } = useI18n();
  const { rules, onChange } = props;
  return (
    <div className="stack">
      {rules.length === 0 && <span className="small muted">{t('noRules')}</span>}
      {rules.map((rule, i) => (
        <RuleCard
          key={rule.id}
          rule={rule}
          assets={props.assets}
          game={props.game}
          obj={props.obj}
          onChange={(r) => onChange(rules.map((x, j) => (j === i ? r : x)))}
          onRemove={() => onChange(rules.filter((_, j) => j !== i))}
        />
      ))}
      <div>
        <Button
          size="sm"
          onClick={() => {
            const rule = createRule();
            rule.actions = [{ ...ACTIONS.showText.create(), text: t('defaultText') }];
            onChange([...rules, rule]);
          }}
        >
          + {t('addRule')}
        </Button>
      </div>
    </div>
  );
}
