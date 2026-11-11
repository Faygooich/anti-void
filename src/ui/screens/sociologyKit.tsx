import type { ReactNode } from 'react';
import { useI18n, type MessageKey } from '../../i18n';

/** What the sections of «Социология» share: formats, colours, tiles. */
export type T = (k: MessageKey, p?: Record<string, string | number>) => string;

/** While a period that is still going is open, its numbers are fetched again this often. */
export const REFRESH_MS = 60_000;
export const SERIES_1 = 'var(--chart-1)';
export const SERIES_2 = 'var(--chart-2)';
export const HOUR = 3600_000;

export const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** A Moscow day as a Date to format (its noon in UTC, so no time zone moves it). */
const noon = (day: string) => new Date(`${day}T12:00:00Z`);

export function useFormat() {
  const { t, lang } = useI18n();
  const locale = lang === 'ru' ? 'ru-RU' : 'en-GB';
  const date = (day: string, o: Intl.DateTimeFormatOptions) => noon(day).toLocaleDateString(locale, { timeZone: 'UTC', ...o });
  const thisYear = new Date().getUTCFullYear();
  const year = (day: string) => (noon(day).getUTCFullYear() !== thisYear ? { year: 'numeric' as const } : {});
  return {
    t: t as T,
    /** "ср, 11 ноября" */
    longDay: (day: string) => date(day, { weekday: 'short', day: 'numeric', month: 'long', ...year(day) }),
    /** "9-15 ноября", "30 нояб. - 6 дек." */
    range: (a: string, b: string) =>
      a.slice(0, 7) === b.slice(0, 7) ? `${noon(a).getUTCDate()}-${date(b, { day: 'numeric', month: 'long', ...year(b) })}` : `${date(a, { day: 'numeric', month: 'short' })} - ${date(b, { day: 'numeric', month: 'short', ...year(b) })}`,
    /** "пн 9" under a bar */
    shortDay: (day: string) => date(day, { weekday: 'short', day: 'numeric' }),
    /** "11 ноября" (in a sentence) */
    dayLong: (day: string) => date(day, { day: 'numeric', month: 'long', ...year(day) }),
    /** "9 нояб." */
    dayMonth: (day: string) => date(day, { day: 'numeric', month: 'short', ...year(day) }),
    /** "1 ч 20 мин" / "5 мин" / "0" */
    dur: (ms: number) => {
      const min = Math.round(ms / 60_000);
      if (min <= 0) return '0';
      return min < 60 ? t('dur_min', { n: min }) : t('dur_hm', { h: Math.floor(min / 60), m: min % 60 });
    },
    num: (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(1)),
    pct: (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '-'),
  };
}

/** "+12%" / "-5%" against the period before, with the old value under the pointer. */
export function Delta(props: { now: number; before: number; show(v: number): string }) {
  const { t } = useI18n();
  if (props.before === 0) return props.now === 0 ? null : <span className="soc-delta muted">{t('soc_beforeZero')}</span>;
  const p = Math.round(((props.now - props.before) / props.before) * 100);
  return (
    <span className="soc-delta" title={t('soc_before', { value: props.show(props.before) })} data-dir={p > 0 ? 'up' : p < 0 ? 'down' : 'flat'}>
      {p > 0 ? '↑' : p < 0 ? '↓' : ''}
      {p > 0 ? '+' : ''}
      {p}%
    </span>
  );
}

export function Tile(props: { title: string; value: string; delta?: ReactNode; sub: string }) {
  return (
    <div className="soc-tile card-plain">
      <span className="tiny muted">{props.title}</span>
      <span className="soc-tile-value">
        {props.value} {props.delta}
      </span>
      <span className="tiny muted">{props.sub}</span>
    </div>
  );
}


/** Labels and tooltip headings of the charts by day (or by week). */
export function useDayAxis(f: ReturnType<typeof useFormat>, r: { bucket: 'day' | 'week'; period: string; days: { from: string; to: string }[] }) {
  const byWeek = r.bucket === 'week';
  return {
    by: f.t(byWeek ? 'soc_byWeek' : 'soc_byDay'),
    slot: f.t(byWeek ? 'soc_slotWeek' : 'soc_slotDay'),
    highlight: r.period === 'day' ? r.days.length - 1 : undefined,
    // Over a long stretch the weekday says little and the month is what is missing.
    labels: r.days.map((b) => (byWeek || r.period === 'all' ? f.dayMonth(b.from) : f.shortDay(b.from))),
    tips: r.days.map((b) => (byWeek ? f.range(b.from, b.to) : f.longDay(b.from))),
    common: { tableLabel: f.t('soc_table'), chartLabel: f.t('soc_chart') },
  };
}

/** A ranked list as horizontal bars: name, bar, number (the share under the pointer). */
export function HBars(props: { title: string; rows: { key: string; label: ReactNode; value: number }[]; empty: string; format?(v: number): string; controls?: ReactNode }) {
  const max = Math.max(1, ...props.rows.map((r) => r.value));
  const sum = props.rows.reduce((n, r) => n + r.value, 0);
  return (
    <div className="chart card-plain">
      <div className="chart-head">
        <strong className="chart-title">{props.title}</strong>
        {props.controls}
      </div>
      {props.rows.length === 0 && <span className="small muted">{props.empty}</span>}
      <div className="soc-hbars">
        {props.rows.map((r) => (
          <div key={r.key} className="soc-hbar" title={sum ? `${Math.round((r.value / sum) * 100)}%` : undefined}>
            <span className="soc-hbar-label">{r.label}</span>
            <span className="soc-hbar-track">
              <span className="soc-hbar-fill" style={{ width: `${(r.value / max) * 100}%` }} />
            </span>
            <span className="soc-hbar-value">{props.format ? props.format(r.value) : r.value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
