import { useEffect, useRef, useState, type ReactElement } from 'react';
import { seasonStore } from '../../app/season';
import { devClockRate, jumpClockTo, serverNow, setDevRate, setDevShift } from '../../app/serverClock';
import { moscowMidnight, NY2027, NY2027_PHOTO, SEASON_STAGES } from '../../model/season';
import { useStore } from '../hooks';
import { Button } from '../primitives/controls';
import './seasonDev.css';

/**
 * The season's test clock (local build only: App loads it lazily under import.meta.env.DEV, with
 * `?season` or `?seasonAt=`; once opened it stays for the tab). Scrub the whole season, step by
 * days and hours, run the clock faster to watch a change happen, jump to a stage or to the edges
 * of the New Year event. It moves only this tab's season clock; the time survives reloads.
 */

const NAMES: Record<number, string> = {
  0: 'Обычная',
  1: 'Значок в снегу',
  2: 'Зимние иконки',
  3: 'Снег на заголовке',
  4: 'Заголовок',
  5: 'Снег на кнопках',
  6: '(пусто)',
  7: 'Гирлянда',
  8: 'Снег везде',
  9: '(пусто)',
  10: 'Иней в 2 углах',
  11: 'Подарки',
  12: '(пусто)',
};
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const FROM = moscowMidnight('2026-11-15');
const TO = moscowMidnight('2027-01-06');
const SPAN = TO - FROM;
const SPEEDS: { label: string; rate: number; title: string }[] = [
  { label: 'Стоп', rate: 0, title: 'часы стоят' },
  { label: '1×', rate: 1, title: 'как настоящие' },
  { label: 'мин/с', rate: 60, title: 'минута за секунду' },
  { label: 'час/с', rate: 3600, title: 'час за секунду' },
  { label: 'день/с', rate: 86400, title: 'день за секунду' },
];
const EDGES: { label: string; at: number }[] = [
  { label: '30.12 23:59:50', at: NY2027.from - 10_000 },
  { label: '31.12 00:00', at: NY2027.from },
  { label: '2.01 23:59:50', at: NY2027.to - 10_000 },
  { label: '3.01 00:00', at: NY2027.to },
  { label: '4.01 23:59:50', at: NY2027_PHOTO.to - 10_000 },
  { label: '5.01 00:00 фото', at: NY2027_PHOTO.to },
];

/** Moscow wall-clock parts of an instant. */
function msk(ms: number) {
  const d = new Date(ms + 3 * HOUR);
  return { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes(), s: d.getUTCSeconds() };
}
const pad = (n: number) => String(n).padStart(2, '0');
/** `2026-12-29T12:00` in Moscow time, for the exact field. */
function toInput(ms: number): string {
  const p = msk(ms);
  return `${p.y}-${pad(p.m + 1)}-${pad(p.d)}T${pad(p.h)}:${pad(p.min)}`;
}
const pct = (ms: number) => `${(((ms - FROM) / SPAN) * 100).toFixed(3)}%`;

export default function SeasonDevPanel(): ReactElement | null {
  const season = useStore(seasonStore);
  const [now, setNow] = useState(serverNow());
  const [rate, setRate] = useState(devClockRate());
  const [open, setOpen] = useState(true);
  const dragging = useRef(false);
  useEffect(() => {
    const t = setInterval(() => !dragging.current && setNow(serverNow()), 200);
    return () => clearInterval(t);
  }, []);
  const go = (at: number) => {
    jumpClockTo(Math.max(FROM, Math.min(TO, at)));
    setNow(serverNow());
  };
  const speed = (r: number) => {
    setDevRate(r);
    setRate(r);
  };
  const p = msk(now);
  const date = `${p.d} ${MONTHS[p.m]} ${p.y}, ${pad(p.h)}:${pad(p.min)}:${pad(p.s)}`;
  const stageName = season.event ? 'Ивент 2027' : NAMES[season.stage];

  if (!open) {
    return (
      <button type="button" className="season-dev season-dev-pill" onClick={() => setOpen(true)} title="Открыть мотатель сезона">
        Сезон · {p.d}.{pad(p.m + 1)} {pad(p.h)}:{pad(p.min)} · {season.event ? 'ивент' : `${season.stage} ${NAMES[season.stage]}`}
        {rate !== 1 && ` · ${SPEEDS.find((s) => s.rate === rate)?.label ?? `${rate}×`}`}
      </button>
    );
  }
  return (
    <div className="season-dev card" role="region" aria-label="Мотатель сезона">
      <div className="season-dev-head">
        <div className="season-dev-date">{date}</div>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)} aria-label="Свернуть">
          Свернуть
        </Button>
      </div>
      <div className="season-dev-stage">
        <span className={season.event ? 'season-dev-chip season-dev-chip-event' : 'season-dev-chip'}>{season.event ? '★' : season.stage}</span>
        <strong>{stageName}</strong>
        {season.event && <span className="season-dev-sub">поверх «Всё готово»</span>}
      </div>

      <div className="season-dev-track">
        <input
          type="range"
          min={0}
          max={SPAN / HOUR}
          step={1}
          value={Math.round((Math.max(FROM, Math.min(TO, now)) - FROM) / HOUR)}
          aria-label="Дата"
          onPointerDown={() => (dragging.current = true)}
          onPointerUp={() => (dragging.current = false)}
          onChange={(e) => {
            const at = FROM + Number(e.target.value) * HOUR;
            setNow(at);
            go(at);
          }}
        />
        <div className="season-dev-ticks" aria-hidden>
          <span className="season-dev-event season-dev-photo" style={{ left: pct(NY2027_PHOTO.from), width: `calc(${pct(NY2027_PHOTO.to)} - ${pct(NY2027_PHOTO.from)})` }} />
          <span className="season-dev-event" style={{ left: pct(NY2027.from), width: `calc(${pct(NY2027.to)} - ${pct(NY2027.from)})` }} />
          {SEASON_STAGES.map((s) => (
            <span key={s.n} className="season-dev-tick" style={{ left: pct(moscowMidnight(s.from)) }}>
              {s.n}
            </span>
          ))}
        </div>
        <div className="season-dev-ends" aria-hidden>
          {[
            ['15.11', FROM],
            ['1.12', moscowMidnight('2026-12-01')],
            ['1.01', moscowMidnight('2027-01-01')],
          ].map(([label, at]) => (
            <span key={label} style={{ left: pct(at as number) }}>
              {label}
            </span>
          ))}
        </div>
      </div>

      <div className="season-dev-row">
        <Button size="sm" onClick={() => go(now - DAY)}>
          −1 день
        </Button>
        <Button size="sm" onClick={() => go(now - HOUR)}>
          −1 час
        </Button>
        <Button size="sm" onClick={() => go(now + HOUR)}>
          +1 час
        </Button>
        <Button size="sm" onClick={() => go(now + DAY)}>
          +1 день
        </Button>
      </div>

      <div className="season-dev-row">
        <span className="season-dev-label">Скорость</span>
        {SPEEDS.map((s) => (
          <Button key={s.rate} size="sm" variant={rate === s.rate ? 'primary' : 'default'} title={s.title} onClick={() => speed(s.rate)}>
            {s.label}
          </Button>
        ))}
      </div>

      <div className="season-dev-label">Стадии (полдень дня стадии)</div>
      <div className="season-dev-stages">
        {[0, ...SEASON_STAGES.map((s) => s.n)].map((n) => {
          const at = n === 0 ? moscowMidnight('2026-11-18') + 12 * HOUR : moscowMidnight(SEASON_STAGES[n - 1]!.from) + 12 * HOUR;
          const label = n === 0 ? 'до' : SEASON_STAGES[n - 1]!.from.slice(8) + '.' + SEASON_STAGES[n - 1]!.from.slice(5, 7);
          return (
            <button key={n} type="button" className="season-dev-stagebtn" aria-pressed={!season.event && season.stage === n} onClick={() => go(at)} title={NAMES[n]}>
              <b>{n === 0 ? '0' : n}</b>
              <span>{label}</span>
              <small>{NAMES[n]}</small>
            </button>
          );
        })}
      </div>

      <div className="season-dev-label">Границы ивента</div>
      <div className="season-dev-row">
        {EDGES.map((e) => (
          <Button key={e.label} size="sm" onClick={() => go(e.at)}>
            {e.label}
          </Button>
        ))}
      </div>

      <div className="season-dev-row">
        <label className="season-dev-label" htmlFor="season-dev-exact">
          Точно (МСК)
        </label>
        <input
          id="season-dev-exact"
          type="datetime-local"
          value={toInput(now)}
          onChange={(e) => {
            const t = Date.parse(`${e.target.value}:00+03:00`);
            if (Number.isFinite(t)) go(t);
          }}
        />
        <Button size="sm" variant="ghost" onClick={() => (setDevShift(0), setRate(1), setNow(serverNow()))}>
          Сейчас
        </Button>
      </div>
      <p className="season-dev-hint">Меняет время только в этой вкладке и держит его при перезагрузке. «Сейчас» возвращает настоящее.</p>
    </div>
  );
}
