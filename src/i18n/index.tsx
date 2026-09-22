import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { en } from './en';
import { ru, type MessageKey } from './ru';
import { countMatias, ruPlural } from './matia';

export type Lang = 'ru' | 'en';
export type { MessageKey };
export type Params = Record<string, string | number>;

const DICTS: Record<Lang, Record<MessageKey, string>> = { ru, en };
const LANG_KEY = 'anti-void.lang';

function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (saved === 'ru' || saved === 'en') return saved;
  } catch {
    /* private mode: fall through */
  }
  return navigator.language.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

export function format(template: string, params?: Params): string {
  if (!params) return template;
  return template.replace(/\{(\w+)\}/g, (m, key: string) => (key in params ? String(params[key]) : m));
}

export function translate(lang: Lang, key: MessageKey, params?: Params): string {
  return format(DICTS[lang][key], params);
}

export interface I18n {
  lang: Lang;
  setLang(lang: Lang): void;
  t(key: MessageKey, params?: Params): string;
  /** "3 кадра" / "3 frames". */
  frames(n: number): string;
  matias(n: number): string;
}

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(initialLang);
  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    document.documentElement.lang = next;
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      /* not critical */
    }
  }, []);
  const value = useMemo<I18n>(() => {
    const t = (key: MessageKey, params?: Params) => translate(lang, key, params);
    return {
      lang,
      setLang,
      t,
      frames: (n) =>
        lang === 'ru'
          ? `${n} ${ruPlural(n, [t('frameWord1'), t('frameWord2'), t('frameWord5')])}`
          : `${n} ${n === 1 ? t('frameWord1') : t('frameWord2')}`,
      matias: (n) => countMatias(n, lang),
    };
  }, [lang, setLang]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useI18n outside I18nProvider');
  return ctx;
}
