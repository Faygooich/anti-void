import { describe, expect, it } from 'vitest';
import { parseMarks } from './marks';

describe('text marks', () => {
  it('reads bold, italic, struck and @names', () => {
    expect(parseMarks('Это **важно**, *очень* и ~~нет~~ — пишите @FayGooich или в @garden_x!')).toEqual([
      { kind: 'text', text: 'Это ' },
      { kind: 'bold', text: 'важно' },
      { kind: 'text', text: ', ' },
      { kind: 'italic', text: 'очень' },
      { kind: 'text', text: ' и ' },
      { kind: 'strike', text: 'нет' },
      { kind: 'text', text: ' — пишите ' },
      { kind: 'mention', name: 'faygooich' },
      { kind: 'text', text: ' или в ' },
      { kind: 'mention', name: 'garden_x' },
      { kind: 'text', text: '!' },
    ]);
  });

  it('leaves unclosed marks, e-mails and short names as typed', () => {
    expect(parseMarks('2 * 3 = 6, **открыто')).toEqual([{ kind: 'text', text: '2 * 3 = 6, **открыто' }]);
    expect(parseMarks('mail me@example.com')).toEqual([{ kind: 'text', text: 'mail me@example.com' }]);
    expect(parseMarks('hi @ab')).toEqual([{ kind: 'text', text: 'hi @ab' }]);
  });

  it('never makes markup of angle brackets', () => {
    expect(parseMarks('<b>no</b>')).toEqual([{ kind: 'text', text: '<b>no</b>' }]);
  });
});
