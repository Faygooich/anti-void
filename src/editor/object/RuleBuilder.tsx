import { phoneLand } from '../../game/input/touch';
import { collectHuds } from '../../model/varUsage';
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { ACTION_ADDRESSING, ACTIONS } from '../../interaction/actions';
import { CONDITION_TYPES, CONDITIONS } from '../../interaction/conditions';
import type { FieldSpec } from '../../interaction/fields';
import { actionPhrase, conditionPhrase, ruleSentence, type SentenceWords } from '../../interaction/sentence';
import { TRIGGER_TYPES, TRIGGERS } from '../../interaction/triggers';
import { isSimpleRule, SIMPLE_CONDITIONS, SIMPLE_TRIGGERS } from '../../interaction/simple';
import { LIMITS } from '../../model/schemas';
import { createRule } from '../../model/subspace';
import type { AssetStore } from '../../storage/AssetStore';
import type { ActionType, ConditionType, InteractionAction, InteractionCondition, InteractionRule, InteractionTrigger, TriggerType } from '../../types/interaction';
import { Button, NumberField, Segmented, Select, Toggle } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { kindHelp, type HelpId } from '../../i18n/help';
import type { GameSession } from '../../game/GameSession';
import type { Achievement, SubspaceObject } from '../../types/subspace';
import { useAchievements } from './AchievementsUI';
import { useStore } from '../../ui/hooks';
import { useDragSort } from '../../ui/useDragSort';
import { Store } from '../../utils/emitter';
import { newId } from '../../utils/random';
import { ActionPoint, isPointAction } from './ActionPoint';
import { FieldEditor } from './FieldEditor';
import { EditorGameContext } from './VarsUI';
import { ActionPicker, signalNames, SignalsContext, SimpleContext, TargetField, useRoomObjects, WhoField } from './LogicPickers';
import { Icon } from '../../ui/icons';
import { ZoneExtras } from './ZoneExtras';

// Registry entries are keyed by type; these helpers re-join what TypeScript splits per type.
function fieldsOf<T extends object>(list: unknown): FieldSpec<T>[] {
  return list as FieldSpec<T>[];
}

/** Whether a field is shown for the step's current values (`when` switches, `whenValue` choices). */
function shown<T extends object>(spec: FieldSpec<T>, value: T): boolean {
  const v = value as Record<string, unknown>;
  if (spec.when && !v[spec.when]) return false;
  if (spec.visible && !spec.visible(value)) return false;
  return Object.entries(spec.whenValue ?? {}).every(([k, want]) => v[k] === want);
}

/** Fields that need the whole width of a step; the rest sit two to a row. */
function wide<T extends object>(spec: FieldSpec<T>): boolean {
  return (spec.kind === 'text' && !!spec.multiline) || ['menuButtons', 'route', 'varValue', 'asset', 'varRef', 'objectRef', 'color', 'camera'].includes(spec.kind);
}


function Fields<T extends object>(props: { specs: FieldSpec<T>[]; value: T; onChange(v: T): void; assets: AssetStore; expr?: boolean }) {
  const specs = props.specs.filter((spec) => shown(spec, props.value));
  if (!specs.length) return null;
  return (
    <div className="rule-fields">
      {specs.map((spec) => (
        <div key={`${spec.key}:${spec.label}`} className="rule-field" data-wide={wide(spec) || undefined}>
          <FieldEditor spec={spec} value={props.value} onChange={props.onChange} assets={props.assets} expr={props.expr} />
        </div>
      ))}
    </div>
  );
}

/** Short explanations of the steps that aren't obvious from their name (shown in their «i» cards). */
const HINTS: Partial<Record<ActionType | ConditionType | TriggerType, MessageKey>> = {
  variable: 'hint_variable',
  setVar: 'hint_setVar',
  showMenu: 'hint_showMenu',
  askPlayer: 'hint_askPlayer',
  chat: 'hint_chat',
  roomStart: 'hint_roomStart',
  arrived: 'hint_arrived',
  walkRoute: 'hint_walkRoute',
  sitOn: 'hint_sitOn',
  matiaEmote: 'hint_matiaEmote',
  freezePlayer: 'hint_freezePlayer',
  useItem: 'hint_useItem',
  itemDropped: 'hint_itemDropped',
  giveItem: 'hint_giveItem',
  takeItem: 'hint_takeItem',
  spawnCopy: 'hint_spawnCopy',
  deleteCopy: 'hint_deleteCopy',
  every: 'hint_every',
  clock: 'hint_clock',
  varChanged: 'hint_varChanged',
  repeat: 'hint_repeat',
  oneOf: 'hint_oneOf',
  cancelWaits: 'hint_cancelWaits',
  showHud: 'hint_showHud',
  hideHud: 'hint_hideHud',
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
  sendSignal: 'hint_sendSignal',
  giveAchievement: 'hint_giveAchievement',
  signal: 'hint_signalTrigger',
  zone: 'hint_zone',
};

/** The badge «i» of a kind of trigger, condition or action, beside its picker. */
function KindTip(props: { prefix: 't' | 'c' | 'a'; type: ActionType | ConditionType | TriggerType; label: string }) {
  const { t } = useI18n();
  const id = kindHelp(props.prefix, props.type);
  // The kind's own hint (it used to stand under the step) goes into the card after the help.
  const hint = HINTS[props.type];
  return id ? <InfoTip id={id} title={props.label} more={hint ? [t(hint)] : undefined} /> : null;
}

/** Ctrl+C on a rule (or its "Копировать"): a rule to paste into any object, while the tab is open. */
const copiedRule = new Store<InteractionRule | null>(null);

/** A pasted rule is a new rule: its own id, and not mixed up with the one it came from. */
function pasteOf(rule: InteractionRule): InteractionRule {
  return { ...structuredClone(rule), id: newId('r_') };
}

/** The rules whose cards are open in the logic window (the others show their sentence only). */
export const openRules = new Store<ReadonlySet<string>>(new Set());

function setRuleOpen(id: string, open: boolean): void {
  const next = new Set(openRules.get());
  if (open) next.add(id);
  else next.delete(id);
  openRules.set(next);
}

/** The words a sentence is made of, with the room's object names. */
export function useSentenceWords(objects: readonly SubspaceObject[], achievements: readonly Achievement[] = []): SentenceWords {
  const { t, lang } = useI18n();
  return useMemo(() => {
    const names = new Map(objects.map((o) => [o.id, o.name]));
    const trophies = new Map(achievements.map((a) => [a.id, a.name]));
    const talks = new Map(objects.flatMap((o) => (o.kind === 'npc' ? o.npc.brain.dialogues.map((d) => [d.id, d.name] as const) : [])));
    const huds = new Map(collectHuds(objects).map((h) => [h.key, h.caption]));
    const states = new Map(objects.flatMap((o) => (o.kind === 'npc' ? o.npc.brain.states.map((s) => [s.id, s.name] as const) : [])));
    return { t, lang, objectName: (id: string) => names.get(id), achievementName: (id: string) => trophies.get(id), dialogueName: (id: string) => talks.get(id), npcStateName: (id: string) => states.get(id), hudName: (key: string) => huds.get(key) };
  }, [objects, achievements, t, lang]);
}

const WordsContext = createContext<SentenceWords | null>(null);

/**
 * Stable keys for the rows of a list that has no ids of its own (a rule's steps), so a dragged
 * step keeps its open state and its fields' drafts.
 */
function useRowKeys(count: number) {
  const keys = useRef<string[]>([]);
  while (keys.current.length < count) keys.current.push(newId('k'));
  if (keys.current.length > count) keys.current.length = count;
  return {
    keys: keys.current,
    move(from: number, to: number) {
      const [k] = keys.current.splice(from, 1);
      keys.current.splice(to, 0, k!);
    },
    remove(i: number) {
      keys.current.splice(i, 1);
    },
  };
}

function toggled(set: ReadonlySet<string>, key: string, on: boolean): ReadonlySet<string> {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
}

function moved<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item!);
  return next;
}

interface StepProps {
  assets: AssetStore;
  game: GameSession;
  obj: SubspaceObject;
}

/**
 * One step of a rule (a condition or an action): a grip to drag it by, a chevron that folds it down
 * to its phrase, its picker and fields, and a cross.
 */
function StepRow(props: {
  sort: ReturnType<typeof useDragSort>;
  index: number;
  canDrag: boolean;
  folded: boolean;
  onFold(folded: boolean): void;
  phrase: string;
  head: ReactNode;
  onRemove(): void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const row = props.sort.rowProps(props.index);
  return (
    <div className="rule-item" ref={row.ref} style={row.style} data-sort-row="" data-sort-dragging={row['data-sort-dragging']} data-sort-settling={row['data-sort-settling']} data-folded={props.folded || undefined}>
      <div className="rule-item-head">
        {props.canDrag && (
          <span className="rule-grip" title={t('stepDragHint')} {...props.sort.handleProps(props.index)}>
            <Icon name="grip" />
          </span>
        )}
        <button type="button" className="rule-fold" aria-expanded={!props.folded} aria-label={props.folded ? t('stepUnfold') : t('stepFold')} title={props.folded ? t('stepUnfold') : t('stepFold')} onClick={() => props.onFold(!props.folded)}>
          <Icon name="chevron" />
        </button>
        {props.folded ? (
          <button type="button" className="rule-item-phrase grow" onClick={() => props.onFold(false)}>
            {props.phrase}
          </button>
        ) : (
          <div className="grow rule-item-pick">{props.head}</div>
        )}
        <Button size="sm" variant="ghost" className="btn-icon" aria-label={t('remove')} title={t('remove')} onClick={props.onRemove}>
          <Icon name="close" />
        </Button>
      </div>
      {!props.folded && props.children}
    </div>
  );
}

/** The actions of a rule ("То", or "Иначе"): each with whom it works on, its fields and its point in the room. */
function ActionList(props: StepProps & { actions: InteractionAction[]; onChange(list: InteractionAction[]): void; onRecord?(): void }) {
  const { t } = useI18n();
  const words = useContext(WordsContext)!;
  const { actions, onChange } = props;
  const rows = useRowKeys(actions.length);
  // A phone on its side has room for the phrases: a step opens by a tap, a new one comes open.
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set(phoneLand.get() ? rows.keys : []));
  const sort = useDragSort(actions.length, (from, to) => {
    rows.move(from, to);
    onChange(moved(actions, from, to));
  });
  const setAction = (i: number, a: InteractionAction) => onChange(actions.map((x, j) => (j === i ? a : x)));
  const fold = (key: string, on: boolean) => setFolded((old) => toggled(old, key, on));
  return (
    <div className="rule-list">
      {actions.map((a, i) => {
        const addressing = ACTION_ADDRESSING[a.type];
        const key = rows.keys[i]!;
        return (
          <StepRow
            key={key}
            sort={sort}
            index={i}
            canDrag={actions.length > 1}
            folded={folded.has(key)}
            onFold={(on) => fold(key, on)}
            phrase={actionPhrase(a, words)}
            onRemove={() => {
              rows.remove(i);
              onChange(actions.filter((_, j) => j !== i));
            }}
            head={
              <div className="row kind-pick">
                <div className="grow">
                  <ActionPicker
                    value={a.type}
                    onChange={(type) => {
                      // A new kind of step keeps whom the old one was for, when it is for the same kind of thing.
                      const next = ACTIONS[type].create() as InteractionAction;
                      const keep = ACTION_ADDRESSING[type] === addressing ? { ...(a.target ? { target: a.target } : {}), ...(a.who ? { who: a.who } : {}) } : {};
                      setAction(i, { ...next, ...keep } as InteractionAction);
                    }}
                  />
                </div>
                <KindTip prefix="a" type={a.type} label={t(ACTIONS[a.type].label)} />
              </div>
            }
          >
            {addressing === 'object' && (
              <TargetField
                value={a.target}
                fallback={a.type === 'sendSignal' ? { kind: 'all' } : { kind: 'self' }}
                allowAll={a.type === 'sendSignal'}
                onChange={(target) => setAction(i, { ...a, target })}
                game={props.game}
                obj={props.obj}
              />
            )}
            {addressing === 'matia' && <WhoField value={a.who} onChange={(who) => setAction(i, { ...a, who })} />}
            <Fields specs={fieldsOf<InteractionAction>(ACTIONS[a.type].fields)} value={a} onChange={(v) => setAction(i, v)} assets={props.assets} expr />
            {isPointAction(a) && <ActionPoint action={a} onChange={(v) => setAction(i, v)} game={props.game} obj={props.obj} />}
          </StepRow>
        );
      })}
      <div className="row-wrap">
        {actions.length < LIMITS.maxActions && (
          <Button size="sm" variant="ghost" onClick={() => onChange([...actions, { ...ACTIONS.showText.create(), text: t('defaultText') }])}>
            + {t('addAction')}
          </Button>
        )}
        {props.onRecord && actions.length < LIMITS.maxActions && (
          <Button size="sm" variant="ghost" title={t('recordHint')} onClick={props.onRecord}>
            <span className="rec-dot" aria-hidden /> {t('recordStart')}
          </Button>
        )}
        {props.onRecord && actions.length < LIMITS.maxActions && (
          <InfoTip id="record" title={t('recordStart')} />
        )}
      </div>
    </div>
  );
}

function ConditionList(props: StepProps & { rule: InteractionRule; onChange(r: InteractionRule): void; allOnly?: boolean }) {
  const { t } = useI18n();
  const words = useContext(WordsContext)!;
  const { rule, onChange, assets } = props;
  const simple = useContext(SimpleContext);
  const rows = useRowKeys(rule.conditions.length);
  const [folded, setFolded] = useState<ReadonlySet<string>>(new Set());
  const set = (conditions: InteractionCondition[]) => onChange({ ...rule, conditions });
  const sort = useDragSort(rule.conditions.length, (from, to) => {
    rows.move(from, to);
    set(moved(rule.conditions, from, to));
  });
  const setCondition = (i: number, c: InteractionCondition) => set(rule.conditions.map((x, j) => (j === i ? c : x)));
  return (
    <div className="rule-list">
      {rule.conditions.length > 1 && !props.allOnly && (
        <Segmented<'all' | 'any'>
          value={rule.match ?? 'all'}
          onChange={(match) => {
            const next: InteractionRule = { ...rule, match };
            if (match === 'all') delete next.match;
            onChange(next);
          }}
          options={[
            { value: 'all', label: t('matchAll') },
            { value: 'any', label: t('matchAny') },
          ]}
        />
      )}
      {rule.conditions.map((c, i) => {
        const key = rows.keys[i]!;
        return (
          <StepRow
            key={key}
            sort={sort}
            index={i}
            canDrag={rule.conditions.length > 1}
            folded={folded.has(key)}
            onFold={(on) => setFolded((old) => toggled(old, key, on))}
            phrase={conditionPhrase(c, words)}
            onRemove={() => {
              rows.remove(i);
              set(rule.conditions.filter((_, j) => j !== i));
            }}
            head={
              <div className="row">
                <Button
                  size="sm"
                  variant={c.not ? 'accent' : 'ghost'}
                  aria-pressed={!!c.not}
                  title={t('condNot')}
                  onClick={() => {
                    const next: InteractionCondition = { ...c, not: !c.not };
                    if (!next.not) delete next.not;
                    setCondition(i, next);
                  }}
                >
                  {t('condNot')}
                </Button>
                <div className="grow">
                  <Select<ConditionType>
                    label=""
                    value={c.type}
                    options={(simple ? SIMPLE_CONDITIONS : CONDITION_TYPES).map((type) => ({ value: type, label: t(CONDITIONS[type].label) }))}
                    onChange={(type) => setCondition(i, { ...CONDITIONS[type].create(), ...(c.not ? { not: true } : {}) })}
                  />
                </div>
                <KindTip prefix="c" type={c.type} label={t(CONDITIONS[c.type].label)} />
              </div>
            }
          >
            <Fields specs={fieldsOf<InteractionCondition>(CONDITIONS[c.type].fields)} value={c} onChange={(v) => setCondition(i, v)} assets={assets} />
          </StepRow>
        );
      })}
      {rule.conditions.length < LIMITS.maxConditions && (
        <div>
          <Button size="sm" variant="ghost" onClick={() => set([...rule.conditions, CONDITIONS.always.create()])}>
            + {t('addCondition')}
          </Button>
        </div>
      )}
    </div>
  );
}

/** A part of the rule: its word (Когда, Если, То, Иначе) in the margin, its steps beside it. */
function Part(props: { word: string; right?: ReactNode; children: ReactNode; help?: HelpId }) {
  return (
    <div className="rule-part">
      <div className="rule-part-word">
        <span className="field-label">
          {props.word}
          {props.help && <InfoTip id={props.help} title={props.word} />}
        </span>
        {props.right}
      </div>
      <div className="rule-part-body">{props.children}</div>
    </div>
  );
}

export type RecordBranch = 'actions' | 'else';

function RuleCard(
  props: StepProps & {
    rule: InteractionRule;
    index: number;
    sort: ReturnType<typeof useDragSort>;
    canDrag: boolean;
    onChange(r: InteractionRule): void;
    onRemove(): void;
    onHover(on: boolean): void;
    onRecord?(branch: RecordBranch): void;
  },
) {
  const { t } = useI18n();
  const words = useContext(WordsContext)!;
  const { rule, onChange, assets } = props;
  const open = useStore(openRules).has(rule.id);
  const simple = useContext(SimpleContext);
  const set = (patch: Partial<InteractionRule>) => onChange({ ...rule, ...patch });
  const [copied, setCopied] = useState(false);
  const row = props.sort.rowProps(props.index);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1400);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    copiedRule.set(structuredClone(rule));
    setCopied(true);
  };

  return (
    <div
      className="rule-wrap"
      ref={row.ref}
      style={row.style}
      data-sort-row=""
      data-sort-dragging={row['data-sort-dragging']}
      data-sort-settling={row['data-sort-settling']}
      data-rule-id={rule.id}
      data-off={!rule.enabled || undefined}
      onPointerEnter={() => props.onHover(true)}
      onPointerLeave={() => props.onHover(false)}
      onFocus={() => props.onHover(true)}
    >
      <div className="rule" data-open={open || undefined}>
        <div className="rule-head">
          {props.canDrag && (
            <span className="rule-grip" title={t('ruleDragHint')} {...props.sort.handleProps(props.index)}>
              <Icon name="grip" />
            </span>
          )}
          <Toggle label="" checked={rule.enabled} onChange={(v) => set({ enabled: v })} />
          <input
            className="input input-compact grow rule-name"
            value={rule.name ?? ''}
            maxLength={LIMITS.maxRuleName}
            placeholder={t('ruleNumber', { n: props.index + 1 })}
            aria-label={t('ruleName')}
            onChange={(e) => {
              const name = e.target.value;
              const next: InteractionRule = { ...rule, name };
              if (!name) delete next.name;
              onChange(next);
            }}
          />
          <Button size="sm" variant="ghost" className="btn-icon" title={`${copied ? t('ruleCopied') : t('copyRule')} (Ctrl+C)`} aria-label={t('copyRule')} onClick={copy}>
            <Icon name={copied ? 'check' : 'copy'} />
          </Button>
          <Button size="sm" variant="ghost" className="btn-icon btn-quiet-danger" title={t('removeRule')} aria-label={t('removeRule')} onClick={props.onRemove}>
            <Icon name="trash" />
          </Button>
          <Button size="sm" variant="ghost" className="btn-icon rule-chev" aria-expanded={open} title={open ? t('ruleFold') : t('ruleUnfold')} aria-label={open ? t('ruleFold') : t('ruleUnfold')} onClick={() => setRuleOpen(rule.id, !open)}>
            <Icon name="chevronDown" />
          </Button>
        </div>

        {open && (
          <div className="rule-body">
            <Part word={t('ruleWhen')} help="ruleWhen">
              <div className="row kind-pick">
                <div className="grow">
              <Select<TriggerType>
                label=""
                value={rule.trigger.type}
                options={(simple ? SIMPLE_TRIGGERS : TRIGGER_TYPES).filter((type) => type !== 'roomStart' || rule.trigger.type === 'roomStart').map((type) => ({ value: type, label: t(TRIGGERS[type].label) }))}
                onChange={(type) => set({ trigger: TRIGGERS[type].create() })}
              />
                </div>
                <KindTip prefix="t" type={rule.trigger.type} label={t(TRIGGERS[rule.trigger.type].label)} />
              </div>
              <Fields specs={fieldsOf<InteractionTrigger>(TRIGGERS[rule.trigger.type].fields)} value={rule.trigger} onChange={(trigger) => set({ trigger })} assets={assets} />
              {rule.trigger.type === 'zone' && <ZoneExtras trigger={rule.trigger} onChange={(trigger) => set({ trigger })} ruleId={rule.id} game={props.game} full={!simple} />}
            </Part>

            <Part word={t('ruleIf')} help="ruleIf">
              <ConditionList rule={rule} onChange={onChange} assets={assets} game={props.game} obj={props.obj} />
            </Part>

            <Part word={t('ruleThen')} help="ruleThen">
              <ActionList actions={rule.actions} onChange={(actions) => set({ actions })} assets={assets} game={props.game} obj={props.obj} onRecord={props.onRecord && (() => props.onRecord!('actions'))} />
            </Part>

            {rule.else ? (
              <Part
                word={t('ruleElse')}
                help="ruleElse"
                right={
                  <Button
                    size="sm"
                    variant="ghost"
                    className="btn-icon"
                    title={t('removeElse')}
                    aria-label={t('removeElse')}
                    onClick={() => {
                      const next: InteractionRule = { ...rule };
                      delete next.else;
                      onChange(next);
                    }}
                  >
                    <Icon name="close" />
                  </Button>
                }
              >
                <ActionList actions={rule.else} onChange={(list) => set({ else: list })} assets={assets} game={props.game} obj={props.obj} onRecord={props.onRecord && (() => props.onRecord!('else'))} />
              </Part>
            ) : (
              <div className="rule-part-add">
                <Button size="sm" variant="ghost" onClick={() => set({ else: [{ ...ACTIONS.showText.create(), text: t('defaultText') }] })}>
                  + {t('addElse')}
                </Button>
              </div>
            )}

            <div className="rule-foot">
              <NumberField label={t('cooldown')} help="cooldown" value={rule.cooldown} min={0} max={600} step={0.1} onChange={(v) => set({ cooldown: v })} />
              {!simple && (
                <Toggle
                  label={t('sharedCooldown')}
                  help="sharedCooldown"
                  checked={!!rule.sharedCooldown}
                  onChange={(on) => {
                    const next: InteractionRule = { ...rule, sharedCooldown: on };
                    if (!on) delete next.sharedCooldown;
                    onChange(next);
                  }}
                />
              )}
            </div>
          </div>
        )}
      </div>
      <button type="button" className="rule-sentence" onClick={() => setRuleOpen(rule.id, !open)}>
        {ruleSentence(rule, words)}
      </button>
    </div>
  );
}

/**
 * A rule of the full editor seen from the simple one: its sentence, and the way to the full
 * editor where it can be changed. Nothing in it is lost or rewritten.
 */
function LockedRule(props: { rule: InteractionRule; index: number; onOpenFull(): void }) {
  const { t } = useI18n();
  const words = useContext(WordsContext)!;
  const { rule } = props;
  return (
    <div className="rule-wrap rule-locked" data-rule-id={rule.id} data-off={!rule.enabled || undefined}>
      <div className="rule">
        <div className="rule-head">
          <strong className="small grow">{rule.name || t('ruleNumber', { n: props.index + 1 })}</strong>
        </div>
        <div className="rule-body">
          <span className="small">{ruleSentence(rule, words)}</span>
          <span className="tiny muted">{t('ruleFromFull')}</span>
          <div>
            <Button size="sm" onClick={props.onOpenFull}>
              {t('openInFull')}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Keys that go to a field being typed into, not to the rules. */
function typingIn(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT') return true;
  return target instanceof HTMLInputElement && !['range', 'checkbox', 'radio', 'button', 'color', 'file'].includes(target.type);
}

/** A new rule, open, saying something (so it does something the moment it is made). */
export function newRule(text: string): InteractionRule {
  const rule = createRule();
  rule.actions = [{ ...ACTIONS.showText.create(), text }];
  setRuleOpen(rule.id, true);
  return rule;
}

/** Ctrl+C over a rule copies the rule (not the object); Ctrl+V over the rules pastes one here. */
function useRuleKeys(rules: InteractionRule[], onChange: (rules: InteractionRule[]) => void) {
  const hovered = useRef<{ rule: string | null; inside: boolean }>({ rule: null, inside: false });
  const full = rules.length >= LIMITS.maxRules;
  const latest = useRef({ rules, onChange, full });
  latest.current = { rules, onChange, full };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || typingIn(e.target)) return;
      const { rules, onChange, full } = latest.current;
      if (e.code === 'KeyC' && hovered.current.rule && !window.getSelection()?.toString()) {
        const rule = rules.find((r) => r.id === hovered.current.rule);
        if (!rule) return;
        e.preventDefault();
        copiedRule.set(structuredClone(rule));
      } else if (e.code === 'KeyV' && hovered.current.inside && copiedRule.get() && !full) {
        e.preventDefault();
        if (!e.repeat) onChange([...rules, pasteOf(copiedRule.get()!)]);
      }
    };
    // Before the editor's own Ctrl+C / Ctrl+V for objects, which steps aside once this one took the key.
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  return hovered;
}

/** The buttons above the rules: a new one, and the one copied (Ctrl+V). */
export function RuleTools(props: { rules: InteractionRule[]; onChange(rules: InteractionRule[]): void; right?: ReactNode }) {
  const { t } = useI18n();
  const clip = useStore(copiedRule);
  const full = props.rules.length >= LIMITS.maxRules;
  return (
    <div className="row-wrap logic-tools">
      <Button size="sm" disabled={full} onClick={() => props.onChange([...props.rules, newRule(t('defaultText'))])}>
        + {t('addRule')}
      </Button>
      {clip && (
        <Button size="sm" variant="ghost" disabled={full} title="Ctrl+V" onClick={() => props.onChange([...props.rules, pasteOf(clip)])}>
          {t('pasteRule')}
        </Button>
      )}
      <span className="grow" />
      {props.right}
      <span className="tiny muted logic-count">{t('rulesCount', { n: props.rules.length, max: LIMITS.maxRules })}</span>
    </div>
  );
}

/**
 * The rules of one object as cards Когда → Если → То: drag a card (or a step) by its grip, fold a
 * card down to its sentence. Everything it produces is plain JSON.
 */
export function RuleBuilder(props: {
  rules: InteractionRule[];
  onChange(rules: InteractionRule[]): void;
  assets: AssetStore;
  game: GameSession;
  obj: SubspaceObject;
  onRecord?(ruleId: string, branch: RecordBranch): void;
  /** The simple editor: only its steps are offered; other rules show as sentences. */
  simple?: { onOpenFull(ruleId: string): void };
}) {
  const { t } = useI18n();
  const { rules, onChange } = props;
  const objects = useRoomObjects(props.game);
  const signals = useMemo(() => signalNames(objects), [objects]);
  const words = useSentenceWords(objects, useAchievements(props.game));
  const hovered = useRuleKeys(rules, onChange);
  const sort = useDragSort(rules.length, (from, to) => onChange(moved(rules, from, to)));

  return (
    <EditorGameContext.Provider value={props.game}>
      <SimpleContext.Provider value={!!props.simple}>
      <SignalsContext.Provider value={signals}>
        <WordsContext.Provider value={words}>
          <div
            className="logic-rules"
            onPointerEnter={() => (hovered.current.inside = true)}
            onPointerLeave={() => {
              hovered.current.inside = false;
              hovered.current.rule = null;
            }}
          >
            {rules.length === 0 && <p className="small muted logic-empty">{t('noRulesWide')}</p>}
            {rules.map((rule, i) =>
              props.simple && !isSimpleRule(rule) ? (
                <LockedRule key={rule.id} rule={rule} index={i} onOpenFull={() => props.simple!.onOpenFull(rule.id)} />
              ) : (
              <RuleCard
                key={rule.id}
                rule={rule}
                index={i}
                sort={sort}
                canDrag={rules.length > 1}
                assets={props.assets}
                game={props.game}
                obj={props.obj}
                onHover={(on) => (hovered.current.rule = on ? rule.id : hovered.current.rule === rule.id ? null : hovered.current.rule)}
                onChange={(r) => onChange(rules.map((x, j) => (j === i ? r : x)))}
                onRemove={() => onChange(rules.filter((_, j) => j !== i))}
                onRecord={props.onRecord && ((branch) => props.onRecord!(rule.id, branch))}
              />
              ),
            )}
          </div>
        </WordsContext.Provider>
      </SignalsContext.Provider>
      </SimpleContext.Provider>
    </EditorGameContext.Provider>
  );
}

/** What the step editors read (the game, the room's signal names, the words of sentences), for editors outside a rule. */
export function StepsScope(props: { game: GameSession; children: ReactNode }) {
  const objects = useRoomObjects(props.game);
  const signals = useMemo(() => signalNames(objects), [objects]);
  const words = useSentenceWords(objects, useAchievements(props.game));
  return (
    <EditorGameContext.Provider value={props.game}>
      <SimpleContext.Provider value={false}>
        <SignalsContext.Provider value={signals}>
          <WordsContext.Provider value={words}>{props.children}</WordsContext.Provider>
        </SignalsContext.Provider>
      </SimpleContext.Provider>
    </EditorGameContext.Provider>
  );
}

/** A list of steps as a rule's «То» has them (inside StepsScope): an NPC's state coming in, an answer. */
export function StepsEditor(props: StepProps & { actions: InteractionAction[]; onChange(list: InteractionAction[]): void }) {
  return <ActionList {...props} />;
}

/** Conditions that must all pass, as a rule's «Если» has them (inside StepsScope): an answer shown or not. */
export function ConditionsEditor(props: StepProps & { conditions: InteractionCondition[]; onChange(list: InteractionCondition[]): void }) {
  const rule: InteractionRule = { id: 'conditions', enabled: true, trigger: { type: 'click' }, conditions: props.conditions, actions: [], cooldown: 0 };
  return <ConditionList {...props} rule={rule} allOnly onChange={(r) => props.onChange(r.conditions)} />;
}

/**
 * The object's rules in its narrow panel: each as its sentence, opening the logic window at it.
 */
export function RuleSummary(props: { rules: InteractionRule[]; game: GameSession; onOpen(ruleId: string | null): void }) {
  const { t } = useI18n();
  const objects = useRoomObjects(props.game);
  const words = useSentenceWords(objects, useAchievements(props.game));
  return (
    <div className="stack-sm">
      {props.rules.length === 0 && <span className="small muted">{t('noRules')}</span>}
      {props.rules.map((r, i) => (
        <button key={r.id} type="button" className="rule-summary" data-off={!r.enabled || undefined} onClick={() => props.onOpen(r.id)}>
          <strong className="small">{r.name || t('ruleNumber', { n: i + 1 })}</strong>
          <span className="tiny muted">{ruleSentence(r, words)}</span>
        </button>
      ))}
      <div>
        <Button size="sm" onClick={() => props.onOpen(null)}>
          {t('openLogic')}
        </Button>
      </div>
    </div>
  );
}
