import type { MessageKey } from '../i18n';

/** How long is left, in words: "10 мин", "2 ч 5 мин", "3 дн". */
export function leftText(ms: number, t: (k: MessageKey, p?: Record<string, string | number>) => string): string {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  if (min < 60) return t('dur_min', { n: min });
  if (min < 24 * 60) return t('dur_hm', { h: Math.floor(min / 60), m: min % 60 });
  return t('dur_day', { n: Math.ceil(min / (24 * 60)) });
}
