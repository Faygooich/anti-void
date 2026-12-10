import { useEffect, useRef, useState, type CSSProperties } from 'react';
import type { GameSession } from '../../game/GameSession';
import { accentVars, editorColors } from '../../game/editor/editorColors';
import { useI18n } from '../../i18n';
import type { AssetStore } from '../../storage/AssetStore';
import type { InteractionRule } from '../../types/interaction';
import type { SubspaceObject } from '../../types/subspace';
import { useStore } from '../../ui/hooks';
import { Icon } from '../../ui/icons';
import { Button, Segmented } from '../../ui/primitives/controls';
import { InfoTip } from '../../ui/primitives/InfoTip';
import { Store } from '../../utils/emitter';
import { openRules, RuleBuilder, RuleTools, type RecordBranch } from './RuleBuilder';
import { signalMapOn } from './SignalMap';
import { linkedWith } from '../../model/linked';
import { phoneLand } from '../../game/input/touch';
import { LogicLogPanel } from './LogicLogPanel';
import { useRoomObjects } from './LogicPickers';

/** The logic window is open (for whichever object the editor has picked). */
export const logicWindowOpen = new Store(false);
/** The rule the window should bring into view when it opens. */
const focusRule = new Store<string | null>(null);

/** Opens the logic window, at one rule (opened) or at the top. */
export function openLogic(ruleId: string | null): void {
  if (ruleId) {
    const next = new Set(openRules.get());
    next.add(ruleId);
    openRules.set(next);
  }
  focusRule.set(ruleId);
  logicWindowOpen.set(true);
}

/**
 * The big window for an object's rules, on the left side of the screen: the room stays in view on
 * the right, so the pipette and points on the floor still work while it is open.
 */
export function LogicWindow(props: {
  obj: SubspaceObject;
  game: GameSession;
  assets: AssetStore;
  onRules(rules: InteractionRule[]): void;
  onRecord(ruleId: string, branch: RecordBranch): void;
}) {
  const { t } = useI18n();
  const accent = useStore(editorColors).accent;
  const mapOn = useStore(signalMapOn);
  const focus = useStore(focusRule);
  const body = useRef<HTMLDivElement>(null);
  const { obj } = props;
  // On a phone on its side the log is a tab of this window.
  const phone = useStore(phoneLand);
  const [shown, setShown] = useState<'rules' | 'log'>('rules');
  const objects = useRoomObjects(props.game);
  const copies = linkedWith(objects, obj).filter((o) => !o.temp).length;

  // Bring the rule asked for into view (the log, or a sentence in the narrow panel, opened it).
  useEffect(() => {
    if (!focus) return;
    setShown('rules');
    const el = body.current?.querySelector(`[data-rule-id="${CSS.escape(focus)}"]`);
    el?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    focusRule.set(null);
  }, [focus, obj.id]);

  return (
    <section className="logic-window card float-in" style={accentVars(accent) as CSSProperties} aria-label={t('logicWindow')}>
      <div className="logic-window-head">
        <div className="grow logic-window-title">
          <h2 className="h2">
            {obj.name || t('newObject')}
            {phone && ` · ${t('logicWindow')}`}
          </h2>
          <span className="small muted field-label">
            {t('logicWindow')}
            <InfoTip id="logicWindow" />
          </span>
        </div>
        <Button variant={mapOn ? 'accent' : 'ghost'} className="btn-icon" aria-pressed={mapOn} title={t('signalMap')} aria-label={t('signalMap')} onClick={() => signalMapOn.set(!mapOn)}>
          <Icon name="signals" />
        </Button>
        <InfoTip id="signalMap" />
        <Button variant="ghost" className="btn-icon" title={t('close')} aria-label={t('close')} onClick={() => logicWindowOpen.set(false)}>
          <Icon name="close" />
        </Button>
      </div>
      {copies > 0 && <p className="tiny muted logic-linked">{t('logicLinked', { n: copies + 1 })}</p>}
      <RuleTools
        rules={obj.rules}
        onChange={props.onRules}
        right={
          phone && (
            <Segmented<'rules' | 'log'>
              className="logic-tabs"
              value={shown}
              onChange={setShown}
              options={[
                { value: 'rules', label: t('logicTabRules') },
                { value: 'log', label: t('logicTabLog') },
              ]}
            />
          )
        }
      />
      {phone && shown === 'log' && <LogicLogPanel game={props.game} embedded />}
      <div className="logic-window-body" ref={body} hidden={phone && shown === 'log'}>
        <RuleBuilder key={obj.id} rules={obj.rules} onChange={props.onRules} assets={props.assets} game={props.game} obj={obj} onRecord={props.onRecord} />
      </div>
    </section>
  );
}
