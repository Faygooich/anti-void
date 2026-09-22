/**
 * The word «Матия» in every Russian case. Strings in `ru.ts` use these forms directly; this
 * module exists for dynamically assembled phrases (counts) and as the reference table.
 *
 * Singular: Матия · Матии · Матии · Матию · Матией · о Матии
 * Plural:   Матии · Матий · Матиям · Матий · Матиями · о Матиях
 * Never use «Матии» as a singular case name.
 */
export type RuCase = 'nom' | 'gen' | 'dat' | 'acc' | 'ins' | 'prep';

export const MATIA_RU: Record<'singular' | 'plural', Record<RuCase, string>> = {
  singular: { nom: 'Матия', gen: 'Матии', dat: 'Матии', acc: 'Матию', ins: 'Матией', prep: 'Матии' },
  plural: { nom: 'Матии', gen: 'Матий', dat: 'Матиям', acc: 'Матий', ins: 'Матиями', prep: 'Матиях' },
};

export const MATIA_EN = { singular: 'Matia', plural: 'Matias' } as const;

/** Russian plural category: 1 Матия, 2 Матии, 5 Матий, 21 Матия… */
export function ruPluralIndex(n: number): 0 | 1 | 2 {
  const abs = Math.abs(n) % 100;
  const last = abs % 10;
  if (abs > 10 && abs < 20) return 2;
  if (last === 1) return 0;
  if (last >= 2 && last <= 4) return 1;
  return 2;
}

export function ruPlural(n: number, forms: readonly [string, string, string]): string {
  return forms[ruPluralIndex(n)];
}

/** "1 Матия", "3 Матии", "7 Матий" / "1 Matia", "3 Matias". */
export function countMatias(n: number, lang: 'ru' | 'en'): string {
  if (lang === 'en') return `${n} ${n === 1 ? MATIA_EN.singular : MATIA_EN.plural}`;
  const { singular, plural } = MATIA_RU;
  return `${n} ${ruPlural(n, [singular.nom, plural.nom, plural.gen])}`;
}
