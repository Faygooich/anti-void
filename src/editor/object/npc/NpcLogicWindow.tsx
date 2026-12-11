import { useState, type CSSProperties } from 'react';
import type { GameSession } from '../../../game/GameSession';
import { accentVars, editorColors } from '../../../game/editor/editorColors';
import { useI18n } from '../../../i18n';
import { phoneLand } from '../../../game/input/touch';
import { createNpcState } from '../../../model/npc';
import { LIMITS } from '../../../model/schemas';
import type { AssetStore } from '../../../storage/AssetStore';
import type { InteractionRule } from '../../../types/interaction';
import type { NpcBrain } from '../../../types/npc';
import type { NpcObject } from '../../../types/subspace';
import { useStore } from '../../../ui/hooks';
import { Icon } from '../../../ui/icons';
import { Button, Segmented } from '../../../ui/primitives/controls';
import { Store } from '../../../utils/emitter';
import { newId } from '../../../utils/random';
import { logicWindowOpen } from '../LogicWindow';
import { RuleBuilder, RuleTools, StepsScope, type RecordBranch } from '../RuleBuilder';
import { NpcCanvas, type NpcPick } from './NpcCanvas';
import { NpcDialogues } from './NpcDialogues';
import { ArrowSheet, StateSheet } from './NpcSheets';

export type NpcTab = 'states' | 'dialogues' | 'rules';

/** Which part of an NPC's logic window is open (the narrow panel's rule sentences open «Правила»). */
export const npcLogicTab = new Store<NpcTab>('states');

/** Takes the NPC out of a state: its arrows go, answers sending it there send it nowhere, it starts elsewhere. */
function withoutState(brain: NpcBrain, id: string): NpcBrain {
  const states = brain.states.filter((s) => s.id !== id);
  return {
    ...brain,
    states,
    start: brain.start === id ? states[0]!.id : brain.start,
    transitions: brain.transitions.filter((x) => x.from !== id && x.to !== id),
    dialogues: brain.dialogues.map((d) => ({
      ...d,
      lines: d.lines.map((l) => ({
        ...l,
        answers: l.answers.map((a) => (a.toState === id ? { ...a, toState: null } : a)),
      })),
    })),
  };
}

/**
 * An NPC's logic, wide on the left like the rules' window (the room stays in view on the right for
 * points on the floor): its states and arrows on a canvas, its dialogues as scripts, its rules.
 */
export function NpcLogicWindow(props: { obj: NpcObject; game: GameSession; assets: AssetStore; set(o: NpcObject): void; onRules(rules: InteractionRule[]): void; onRecord(ruleId: string, branch: RecordBranch): void }) {
  const { t } = useI18n();
  const accent = useStore(editorColors).accent;
  const tab = useStore(npcLogicTab);
  const phone = useStore(phoneLand);
  const { obj } = props;
  const brain = obj.npc.brain;
  const [pick, setPick] = useState<NpcPick>(null);
  const setBrain = (b: NpcBrain) => props.set({ ...obj, npc: { ...obj.npc, brain: b } });

  const pickedState = pick?.kind === 'state' ? brain.states.find((s) => s.id === pick.id) : undefined;
  const pickedArrow = pick?.kind === 'arrow' ? brain.transitions.find((x) => x.id === pick.id) : undefined;
  const sheetOpen = !!(pickedState || pickedArrow);

  const remove = () => {
    if (pickedState) {
      if (brain.states.length < 2) return;
      setBrain(withoutState(brain, pickedState.id));
    } else if (pickedArrow)
      setBrain({
        ...brain,
        transitions: brain.transitions.filter((x) => x.id !== pickedArrow.id),
      });
    setPick(null);
  };

  return (
    <section className="logic-window npc-logic card float-in" style={accentVars(accent) as CSSProperties} aria-label={t('npcLogic')}>
      <div className="logic-window-head">
        <div className="grow logic-window-title">
          <h2 className="h2">
            {obj.name || t('npcObject')}
            {phone && ` · ${t('npcLogic')}`}
          </h2>
          <span className="small muted field-label">{t('npcLogic')}</span>
        </div>
        <Button variant="ghost" className="btn-icon" title={t('close')} aria-label={t('close')} onClick={() => logicWindowOpen.set(false)}>
          <Icon name="close" />
        </Button>
      </div>
      <div className="npc-logic-tabs">
        <Segmented<NpcTab>
          value={tab}
          onChange={(v) => {
            setPick(null);
            npcLogicTab.set(v);
          }}
          options={[
            { value: 'states', label: t('npcTabStates') },
            { value: 'dialogues', label: t('npcTabDialogues') },
            { value: 'rules', label: t('npcTabRules') },
          ]}
        />
      </div>
      <StepsScope game={props.game}>
        {tab === 'states' && (
          <div className="npc-logic-body">
            <NpcCanvas
              key={obj.id}
              brain={brain}
              live={obj.npc.live?.state ?? null}
              pick={pick}
              onPick={setPick}
              onMove={(id, at) =>
                setBrain({
                  ...brain,
                  states: brain.states.map((s) => (s.id === id ? { ...s, at } : s)),
                })
              }
              onLink={(from, to) => {
                if (brain.transitions.length >= LIMITS.maxNpcTransitions) return;
                const arrow = {
                  id: newId('tr_'),
                  from,
                  to,
                  when: { type: 'interact' as const },
                };
                setBrain({
                  ...brain,
                  transitions: [...brain.transitions, arrow],
                });
                setPick({ kind: 'arrow', id: arrow.id });
              }}
              onAddState={(want) => {
                if (brain.states.length >= LIMITS.maxNpcStates) return;
                // Never on top of another card: a step down and to the right until the spot is free.
                const at = { ...want };
                while (brain.states.some((s) => Math.abs(s.at.x - at.x) < 60 && Math.abs(s.at.y - at.y) < 40)) {
                  at.x += 28;
                  at.y += 84;
                }
                const s = createNpcState(t('npcNewState', { n: brain.states.length + 1 }), { kind: 'stand' }, at);
                setBrain({ ...brain, states: [...brain.states, s] });
                setPick({ kind: 'state', id: s.id });
              }}
            />
            {sheetOpen && (
              <div className="npc-sheet card float-in" key={pick!.id}>
                <div className="row npc-sheet-head">
                  <h3 className="h3 grow ellipsis">{pickedState ? pickedState.name : t('npcArrow')}</h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="btn-quiet-danger"
                    disabled={!!pickedState && brain.states.length < 2}
                    title={pickedState && brain.states.length < 2 ? t('npcLastState') : undefined}
                    onClick={remove}
                  >
                    <Icon name="trash" /> {pickedState ? t('npcDeleteState') : t('npcDeleteArrow')}
                  </Button>
                  <Button size="sm" variant="primary" onClick={() => setPick(null)}>
                    {t('npcDone')}
                  </Button>
                </div>
                <div className="npc-sheet-body">
                  {pickedState && <StateSheet obj={obj} state={pickedState} brain={brain} setBrain={setBrain} game={props.game} assets={props.assets} />}
                  {pickedArrow && <ArrowSheet arrow={pickedArrow} brain={brain} setBrain={setBrain} game={props.game} />}
                </div>
              </div>
            )}
          </div>
        )}
        {tab === 'dialogues' && (
          <div className="logic-window-body">
            <NpcDialogues key={obj.id} obj={obj} brain={brain} setBrain={setBrain} game={props.game} assets={props.assets} />
          </div>
        )}
      </StepsScope>
      {tab === 'rules' && (
        <>
          <RuleTools rules={obj.rules} onChange={props.onRules} />
          <div className="logic-window-body">
            <RuleBuilder key={obj.id} rules={obj.rules} onChange={props.onRules} assets={props.assets} game={props.game} obj={obj} onRecord={props.onRecord} />
          </div>
        </>
      )}
    </section>
  );
}
