/**
 * What every account must have accepted to play: «Правила», «Конфиденциальность», «Оферта» and, as its own
 * document (152-ФЗ wants it apart), «Согласие на обработку персональных данных» (texts in ui/support/legalTexts.ts).
 * The server keeps the edition each account accepted; raise this when a text changes in substance, and everyone
 * is asked again on their next visit. Until then the server lets the account into nothing but the consent itself.
 */
export const CONSENT_VERSION = 1;

/** The texts the consent covers, in the order the window shows them. */
export const CONSENT_DOCS = ['rules', 'privacy', 'consent', 'oferta'] as const;
