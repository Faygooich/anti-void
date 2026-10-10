import { describe, expect, it } from 'vitest';
import { ACTIONS } from './actions';
import { CONDITIONS } from './conditions';
import { TRIGGERS } from './triggers';
import { isSimpleRule, SIMPLE_ACTIONS, SIMPLE_CONDITIONS, SIMPLE_TRIGGERS } from './simple';
import { createRule } from '../model/subspace';
import type { InteractionAction } from '../types/interaction';

/** Field kinds that need the full editor's lists (variables, signals, achievements, menus). */
const FULL_ONLY = new Set(['varName', 'varRef', 'varValue', 'signal', 'achievement', 'menuButtons', 'route', 'windowLook']);

const kinds = (fields: readonly { kind: string }[]) => fields.map((f) => f.kind);

describe('the simple editor', () => {
  it('offers only steps whose fields need nothing from the full editor', () => {
    for (const type of SIMPLE_ACTIONS) for (const k of kinds(ACTIONS[type].fields as never)) expect(FULL_ONLY.has(k), `${type}: ${k}`).toBe(false);
    for (const type of SIMPLE_CONDITIONS) for (const k of kinds(CONDITIONS[type].fields as never)) expect(FULL_ONLY.has(k), `${type}: ${k}`).toBe(false);
    for (const type of SIMPLE_TRIGGERS) for (const k of kinds(TRIGGERS[type].fields as never)) expect(FULL_ONLY.has(k), `${type}: ${k}`).toBe(false);
  });

  it('keeps a new rule simple, and not one with a variable, a signal or a group target', () => {
    const rule = createRule();
    rule.actions = [{ ...ACTIONS.showText.create(), text: 'Привет' } as InteractionAction];
    expect(isSimpleRule(rule)).toBe(true);
    expect(isSimpleRule({ ...rule, actions: [ACTIONS.setVar.create() as InteractionAction] })).toBe(false);
    expect(isSimpleRule({ ...rule, trigger: TRIGGERS.signal.create() })).toBe(false);
    expect(isSimpleRule({ ...rule, conditions: [CONDITIONS.variable.create()] })).toBe(false);
    expect(isSimpleRule({ ...rule, actions: [{ ...ACTIONS.setVisibility.create(), target: { kind: 'tag', tag: 'лампы' } } as InteractionAction] })).toBe(false);
    expect(isSimpleRule({ ...rule, else: [ACTIONS.flash.create() as InteractionAction] })).toBe(true);
  });
});
