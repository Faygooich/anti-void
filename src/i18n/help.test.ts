import { describe, expect, it } from 'vitest';
import { ACTION_TYPES } from '../interaction/actions';
import { CONDITION_TYPES } from '../interaction/conditions';
import { TRIGGER_TYPES } from '../interaction/triggers';
import { HELP_EN, HELP_IDS, HELP_KEYS, helpText, kindHelp } from './help';

describe('help texts', () => {
  it('explain every kind of trigger, condition and action', () => {
    for (const t of TRIGGER_TYPES) expect(kindHelp('t', t), t).toBeDefined();
    for (const c of CONDITION_TYPES) expect(kindHelp('c', c), c).toBeDefined();
    for (const a of ACTION_TYPES) expect(kindHelp('a', a), a).toBeDefined();
  });

  it('have English for every entry and no long dashes in either language', () => {
    for (const id of HELP_IDS) {
      for (const lang of ['ru', 'en'] as const) {
        const e = helpText(lang, id);
        // Its own words, or the editor's hint lines it carries.
        expect(e.text.trim().length + (HELP_KEYS[id]?.length ?? 0), `${lang} ${id}`).toBeGreaterThan(0);
        expect(`${e.title ?? ''} ${e.text}`, `${lang} ${id}`).not.toMatch(/[—–]/);
      }
      expect(HELP_EN[id], id).toBeDefined();
    }
  });
});
