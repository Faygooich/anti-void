import { describe, expect, it } from 'vitest';
import { isSweetie } from './sweetie';

describe('«Церетэл милашка» in the tutorial chat', () => {
  it('takes the phrase loosely', () => {
    for (const t of ['Церетэл милашка', 'церетэл милашка', 'ЦЕРЕТЭЛ МИЛАШКА!!!', 'Церетэл, ты милашка', 'Церетель милашка', 'церетел милашечка', 'милашка Церетэл d:)', 'Cereteel is a sweetie', 'cereteel cutie'])
      expect(isSweetie(t), t).toBe(true);
  });

  it('leaves everything else alone', () => {
    for (const t of ['привет', 'Церетэл', 'милашка', 'Церетэл страшный', 'hello cereteel', 'sweetie'])
      expect(isSweetie(t), t).toBe(false);
  });
});
