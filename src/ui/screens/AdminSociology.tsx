import { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../app/App';
import type { ActivityBucket, ActivityReport, ActivityTotals, RoomsReport, SocialReport, SociologyPeriod, TopsReport } from '../../model/sociology';
import { Button, Note, Segmented } from '../primitives/controls';
import { Chart, type ChartSeries } from '../charts/Chart';
import { addDays, Delta, HOUR, REFRESH_MS, SERIES_1, SERIES_2, Tile, useFormat } from './sociologyKit';
import { Rooms, Social, Tops } from './SociologySections';
import './adminSociology.css';

function Tiles(props: { now: ActivityTotals; before: ActivityTotals | null }) {
  const f = useFormat();
  const { now, before } = props;
  const d = (pick: (x: ActivityTotals) => number, show: (v: number) => string = String) => (before ? <Delta now={pick(now)} before={pick(before)} show={show} /> : undefined);
  return (
    <div className="soc-tiles">
      <Tile title={f.t('soc_tilePlayers')} value={String(now.players)} delta={d((x) => x.players)} sub={f.t('soc_tilePlayersSub', { site: now.siteUsers, peak: now.peakAll })} />
      <Tile
        title={f.t('soc_tileTime')}
        value={f.dur(now.gameMs)}
        delta={d((x) => x.gameMs, f.dur)}
        sub={f.t('soc_tileTimeSub', { site: f.dur(now.siteMs), avg: now.players ? f.dur(now.gameMs / now.players) : '-' })}
      />
      <Tile title={f.t('soc_tileNew')} value={String(now.registered)} delta={d((x) => x.registered)} sub={f.t('soc_tileNewSub', { tut: now.tutorial, entered: now.entered })} />
      <Tile
        title={f.t('soc_tileBack')}
        value={now.registered ? f.pct(now.back1, now.registered) : '-'}
        sub={now.registered ? f.t('soc_tileBackSub', { week: f.pct(now.back7, now.registered), n: now.registered }) : f.t('soc_tileBackNone')}
      />
    </div>
  );
}

type Section = 'activity' | 'rooms' | 'social' | 'tops';
type Loaded = { section: 'activity'; r: ActivityReport } | { section: 'rooms'; r: RoomsReport } | { section: 'social'; r: SocialReport } | { section: 'tops'; r: TopsReport };

/** «Социология» in the admin screen (admin only): numbers and charts by day, week or all the time. */
export function AdminSociology() {
  const app = useApp();
  const f = useFormat();
  const { t } = f;
  const [period, setPeriod] = useState<SociologyPeriod>('week');
  /** A day inside the period shown; null = today. */
  const [day, setDay] = useState<string | null>(null);
  const [section, setSection] = useState<Section>('activity');
  const [report, setReport] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const [online, setOnline] = useState<'peak' | 'avg'>('peak');

  const load = useCallback(async () => {
    const api = app.adminApi();
    if (!api) return;
    try {
      const got: Loaded =
        section === 'rooms' ? { section, r: await api.adminRooms(period, day) }
        : section === 'social' ? { section, r: await api.adminSocial(period, day) }
        : section === 'tops' ? { section, r: await api.adminTops(period, day) }
        : { section, r: await api.adminActivity(period, day) };
      setReport(got);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [app, period, day, section]);
  useEffect(() => void load(), [load]);
  const live = !!report && report.r.to >= report.r.today;
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => !document.hidden && void load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [live, load]);

  const shown = report && report.section === section && report.r.period === period ? report : null;
  const r = shown?.r ?? null;
  const stepDays = period === 'day' ? 1 : 7;
  const label = !r ? '' : period === 'day' ? f.longDay(r.from) : period === 'week' ? f.range(r.from, r.to) : t('soc_since', { date: f.dayMonth(r.from) });

  return (
    <div className="stack soc">
      <div className="row-wrap soc-bar">
        <Segmented<SociologyPeriod>
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'day', label: t('soc_day') },
            { value: 'week', label: t('soc_week') },
            { value: 'all', label: t('soc_all') },
          ]}
        />
        {period !== 'all' && (
          <span className="row soc-nav">
            <Button size="sm" variant="ghost" aria-label={t('soc_earlier')} title={t('soc_earlier')} disabled={!r || r.from <= r.firstDay} onClick={() => r && setDay(addDays(r.from, -stepDays))}>
              ←
            </Button>
            <span className="soc-period">{label}</span>
            <Button size="sm" variant="ghost" aria-label={t('soc_later')} title={t('soc_later')} disabled={!r || r.to >= r.today} onClick={() => r && setDay(addDays(r.from, stepDays) >= r.today ? null : addDays(r.from, stepDays))}>
              →
            </Button>
          </span>
        )}
        {period === 'all' && <span className="soc-period">{label}</span>}
      </div>
      <Segmented<Section>
        value={section}
        onChange={setSection}
        options={[
          { value: 'activity', label: t('soc_activity') },
          { value: 'rooms', label: t('soc_rooms') },
          { value: 'social', label: t('soc_social') },
          { value: 'tops', label: t('soc_tops') },
        ]}
      />
      {failed && <Note tone="error">{t('somethingWrong')}</Note>}
      {!shown && !failed && <span className="small muted">{t('loading')}</span>}
      {shown?.section === 'activity' && <Activity report={shown.r} online={online} onOnline={setOnline} />}
      {shown?.section === 'rooms' && <Rooms report={shown.r} />}
      {shown?.section === 'social' && <Social report={shown.r} />}
      {shown?.section === 'tops' && <Tops report={shown.r} />}
    </div>
  );
}

function Activity(props: { report: ActivityReport; online: 'peak' | 'avg'; onOnline(v: 'peak' | 'avg'): void }) {
  const f = useFormat();
  const { t } = f;
  const r = props.report;
  const byWeek = r.bucket === 'week';
  const by = t(byWeek ? 'soc_byWeek' : 'soc_byDay');
  const slot = t(byWeek ? 'soc_slotWeek' : 'soc_slotDay');
  const highlight = r.period === 'day' ? r.days.length - 1 : undefined;
  const dayLabels = r.days.map((b) => (byWeek || r.period === 'all' ? f.dayMonth(b.from) : f.shortDay(b.from)));
  const dayTips = r.days.map((b) => (byWeek ? f.range(b.from, b.to) : f.longDay(b.from)));
  const val = (b: ActivityBucket, v: number) => (b.future ? null : v);
  const peak = props.online === 'peak';
  const round = (v: number | null) => (v === null ? null : Math.round(v * 10) / 10);

  const hours = r.hours;
  const onlineSeries: ChartSeries[] = hours
    ? [
        { label: t('soc_onlineAll'), color: SERIES_2, values: hours.map((h) => (h.future ? null : round(peak ? h.peakAll : h.avgAll))) },
        { label: t('soc_onlineGame'), color: SERIES_1, values: hours.map((h) => (h.future ? null : round(peak ? h.peakGame : h.avgGame))) },
      ]
    : [
        { label: t('soc_onlineAll'), color: SERIES_2, values: r.days.map((b) => (b.future ? null : round(peak ? b.peakAll : b.avgAll))) },
        { label: t('soc_onlineGame'), color: SERIES_1, values: r.days.map((b) => (b.future ? null : round(peak ? b.peakGame : b.avgGame))) },
      ];
  const rebuilt = hours ? hours.some((h) => h.rebuilt) : r.days.some((b) => b.rebuilt);
  const hourLabel = (ms: number) => String(new Date(ms + 3 * 3600_000).getUTCHours());
  const common = { tableLabel: t('soc_table'), chartLabel: t('soc_chart') };
  const siteNote = r.siteSince && r.from < r.siteSince ? t('soc_siteNote', { date: f.dayLong(r.siteSince) }) : null;

  return (
    <>
      <Tiles now={r.now} before={r.before} />
      <div className="soc-charts">
        <Chart
          {...common}
          title={`${t('soc_online')} ${hours ? t('soc_byHour') : by}`}
          kind="line"
          labels={hours ? hours.map((h) => hourLabel(h.hourMs)) : dayLabels}
          tips={hours ? hours.map((h) => `${hourLabel(h.hourMs)}:00-${hourLabel(h.hourMs + 3600_000)}:00`) : dayTips}
          slotHeading={hours ? t('soc_slotHour') : slot}
          series={onlineSeries}
          format={f.num}
          controls={
            <Segmented<'peak' | 'avg'>
              className="soc-mini"
              value={props.online}
              onChange={props.onOnline}
              options={[
                { value: 'peak', label: t('soc_peak') },
                { value: 'avg', label: t('soc_avg') },
              ]}
            />
          }
          note={rebuilt && r.siteSince ? t('soc_rebuiltNote', { date: f.dayLong(r.siteSince) }) : undefined}
        />
        <Chart
          {...common}
          title={t('soc_players', { by })}
          kind="bar"
          labels={dayLabels}
          tips={dayTips}
          slotHeading={slot}
          highlight={highlight}
          series={[
            { label: t('soc_seriesPlayed'), color: SERIES_1, values: r.days.map((b) => val(b, b.players)) },
            { label: t('soc_seriesSite'), color: SERIES_2, values: r.days.map((b) => val(b, b.siteUsers)) },
          ]}
          format={f.num}
          integer
          note={siteNote}
        />
        <Chart
          {...common}
          title={t('soc_time', { by })}
          kind="bar"
          labels={dayLabels}
          tips={dayTips}
          slotHeading={slot}
          highlight={highlight}
          series={[
            { label: t('soc_seriesGameTime'), color: SERIES_1, values: r.days.map((b) => val(b, b.gameMs / HOUR)) },
            { label: t('soc_seriesSiteTime'), color: SERIES_2, values: r.days.map((b) => val(b, b.siteMs / HOUR)) },
          ]}
          format={(h) => f.dur(h * HOUR)}
          unit={t('soc_hourUnit')}
          note={siteNote}
        />
        <div className="soc-pair">
          <Chart
            {...common}
            title={t('soc_regs', { by })}
            kind="bar"
            labels={dayLabels}
            tips={dayTips}
            slotHeading={slot}
            highlight={highlight}
            height={120}
            series={[{ label: t('soc_seriesNew'), color: SERIES_1, values: r.days.map((b) => val(b, b.registered)) }]}
            format={f.num}
            integer
          />
          <Chart
            {...common}
            title={t('soc_totalUsers')}
            kind="line"
            labels={dayLabels}
            tips={dayTips}
            slotHeading={slot}
            height={120}
            series={[{ label: t('soc_seriesTotal'), color: SERIES_1, values: r.days.map((b) => val(b, b.totalUsers)) }]}
            format={f.num}
            integer
          />
        </div>
      </div>
    </>
  );
}
