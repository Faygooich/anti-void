import { useState } from 'react';
import { TOP_GROUPS, type RoomsReport, type RoomsTotals, type SocialReport, type SocialTotals, type TopGroup, type TopMetric, type TopsReport } from '../../model/sociology';
import { BUILTIN_PROFILES } from '../../model/profiles';
import { useI18n, type MessageKey } from '../../i18n';
import { Segmented } from '../primitives/controls';
import { Chart } from '../charts/Chart';
import { AtLink } from '../links/AtLink';
import { UserLink } from '../profile/UserLink';
import { Delta, HBars, SERIES_1, SERIES_2, Tile, useDayAxis, useFormat } from './sociologyKit';

const deltaOf = <X,>(before: X | null) => (pick: (x: X) => number, now: X) => (before ? <Delta now={pick(now)} before={pick(before)} show={String} /> : undefined);

/** «Сабспейсы»: made, visits by day, access now, the most visited of the period. */
export function Rooms(props: { report: RoomsReport }) {
  const f = useFormat();
  const { t } = f;
  const r = props.report;
  const ax = useDayAxis(f, r);
  const [sort, setSort] = useState<'guests' | 'gameMs' | 'stays'>('guests');
  const d = deltaOf<RoomsTotals>(r.before);
  const total = r.access.public + r.access.link + r.access.whitelist + r.access.private;
  const top = [...r.top].sort((a, b) => b[sort] - a[sort]).slice(0, 10);
  const val = (future: boolean, v: number) => (future ? null : v);
  return (
    <>
      <div className="soc-tiles soc-tiles-3">
        <Tile title={t('soc_tileCreated')} value={String(r.now.created)} delta={d((x) => x.created, r.now)} sub={t('soc_tileCreatedSub', { n: total })} />
        <Tile title={t('soc_tileStays')} value={String(r.now.stays)} delta={d((x) => x.stays, r.now)} sub={t('soc_tileStaysSub')} />
        <Tile title={t('soc_tileGuests')} value={String(r.now.guests)} delta={d((x) => x.guests, r.now)} sub={t('soc_tileGuestsSub', { n: r.now.visited })} />
      </div>
      <div className="soc-charts">
        <div className="soc-pair">
          <Chart
            {...ax.common}
            title={t('soc_newRooms', { by: ax.by })}
            kind="bar"
            labels={ax.labels}
            tips={ax.tips}
            slotHeading={ax.slot}
            highlight={ax.highlight}
            height={120}
            series={[{ label: t('soc_seriesNew'), color: SERIES_1, values: r.days.map((b) => val(b.future, b.created)) }]}
            format={f.num}
            integer
          />
          <Chart
            {...ax.common}
            title={t('soc_totalRooms')}
            kind="line"
            labels={ax.labels}
            tips={ax.tips}
            slotHeading={ax.slot}
            height={120}
            series={[{ label: t('soc_seriesTotal'), color: SERIES_1, values: r.days.map((b) => val(b.future, b.total)) }]}
            format={f.num}
            integer
          />
        </div>
        <Chart
          {...ax.common}
          title={t('soc_guestsBy', { by: ax.by })}
          kind="bar"
          labels={ax.labels}
          tips={ax.tips}
          slotHeading={ax.slot}
          highlight={ax.highlight}
          series={[
            { label: t('soc_seriesStays'), color: SERIES_1, values: r.days.map((b) => val(b.future, b.stays)) },
            { label: t('soc_seriesGuests'), color: SERIES_2, values: r.days.map((b) => val(b.future, b.guests)) },
          ]}
          format={f.num}
          integer
        />
        <HBars
          title={t('soc_access')}
          empty={t('soc_none')}
          rows={[
            ...(['public', 'link', 'whitelist', 'private'] as const).map((k) => ({ key: k, label: t(`access_${k}` as MessageKey), value: r.access[k] })),
            { key: 'password', label: t('soc_withPassword'), value: r.access.password },
          ]}
        />
        <div className="chart card-plain">
          <div className="chart-head">
            <strong className="chart-title">{t('soc_top')}</strong>
            <Segmented<'guests' | 'gameMs' | 'stays'>
              className="soc-mini"
              value={sort}
              onChange={setSort}
              options={[
                { value: 'guests', label: t('soc_sortGuests') },
                { value: 'gameMs', label: t('soc_sortTime') },
                { value: 'stays', label: t('soc_sortStays') },
              ]}
            />
          </div>
          {top.length === 0 && <span className="small muted">{t('soc_topEmpty')}</span>}
          <ol className="soc-top">
            {top.map((x) => (
              <li key={x.id} className="soc-top-row">
                <span className="soc-top-name">
                  {x.handle ? <AtLink name={x.handle} /> : <span className="muted">{t('soc_deleted')}</span>}
                  {x.name && <span className="tiny muted ellipsis">{x.name}</span>}
                  {x.owner && (
                    <span className="tiny muted">
                      <UserLink username={x.owner} />
                    </span>
                  )}
                </span>
                <span className={`soc-top-num${sort === 'guests' ? ' strong' : ''}`}>{t('soc_topGuests', { n: x.guests })}</span>
                <span className={`soc-top-num${sort === 'gameMs' ? ' strong' : ''}`}>{f.dur(x.gameMs)}</span>
                <span className={`soc-top-num${sort === 'stays' ? ' strong' : ''}`}>{t('soc_topStays', { n: x.stays })}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </>
  );
}

/** «Общение и творчество»: guestbooks, stickers, achievements, badges and Матии. */
export function Social(props: { report: SocialReport }) {
  const f = useFormat();
  const { t } = f;
  const { lang } = useI18n();
  const r = props.report;
  const ax = useDayAxis(f, r);
  const d = deltaOf<SocialTotals>(r.before);
  const val = (future: boolean, v: number) => (future ? null : v);
  const profileName = (id: string) => (id === '_custom' ? t('soc_customProfile') : (BUILTIN_PROFILES.find((p) => p.id === id)?.name[lang] ?? id));
  const bars = (title: string, a: { label: string; pick: (x: SocialTotals) => number }, b?: { label: string; pick: (x: SocialTotals) => number }) => (
    <Chart
      {...ax.common}
      title={title}
      kind="bar"
      labels={ax.labels}
      tips={ax.tips}
      slotHeading={ax.slot}
      highlight={ax.highlight}
      series={[
        { label: a.label, color: SERIES_1, values: r.days.map((x) => val(x.future, a.pick(x))) },
        ...(b ? [{ label: b.label, color: SERIES_2, values: r.days.map((x) => val(x.future, b.pick(x))) }] : []),
      ]}
      format={f.num}
      integer
    />
  );
  return (
    <>
      <div className="soc-tiles">
        <Tile title={t('soc_tileEntries')} value={String(r.now.entries)} delta={d((x) => x.entries, r.now)} sub={t('soc_tileEntriesSub', { n: r.now.drawn })} />
        <Tile title={t('soc_tileStickers')} value={String(r.now.stickers)} delta={d((x) => x.stickers, r.now)} sub={t('soc_tileStickersSub')} />
        <Tile title={t('soc_tileAch')} value={String(r.now.achievements)} delta={d((x) => x.achievements, r.now)} sub={t('soc_tileAchSub', { n: r.now.badges })} />
        <Tile title={t('soc_tileMatias')} value={String(r.now.matias)} delta={d((x) => x.matias, r.now)} sub={t('soc_tileMatiasSub', { n: r.temperaments.length })} />
      </div>
      <div className="soc-charts">
        {bars(t('soc_entriesBy', { by: ax.by }), { label: t('soc_seriesEntries'), pick: (x) => x.entries }, { label: t('soc_seriesStickers'), pick: (x) => x.stickers })}
        {bars(t('soc_achBy', { by: ax.by }), { label: t('soc_seriesAch'), pick: (x) => x.achievements }, { label: t('soc_seriesBadges'), pick: (x) => x.badges })}
        {bars(t('soc_matiasBy', { by: ax.by }), { label: t('soc_seriesNew'), pick: (x) => x.matias })}
        <HBars title={t('soc_temperaments')} empty={t('soc_none')} rows={r.temperaments.map((x) => ({ key: x.id, label: profileName(x.id), value: x.count }))} />
        <HBars title={t('soc_badgesGiven')} empty={t('soc_none')} rows={r.badges.slice(0, 12).map((x) => ({ key: x.id, label: x.name[lang] || x.id, value: x.count }))} />
      </div>
    </>
  );
}

const GROUP_TITLE: Record<TopGroup, MessageKey> = { time: 'soc_topTime', builders: 'soc_topBuilders', social: 'soc_topSocial', collectors: 'soc_topCollectors' };
const METRIC_LABEL: Record<TopMetric, MessageKey> = {
  game: 'soc_mGame',
  site: 'soc_mSite',
  subspaces: 'soc_mSubspaces',
  guests: 'soc_mGuests',
  objects: 'soc_mObjects',
  entries: 'soc_mEntries',
  stickers: 'soc_mStickers',
  visited: 'soc_mVisited',
  achievements: 'soc_mAchievements',
  badges: 'soc_mBadges',
};

function TopCard(props: { group: TopGroup; report: TopsReport }) {
  const f = useFormat();
  const { t } = f;
  const metrics = TOP_GROUPS[props.group] as readonly TopMetric[];
  const [metric, setMetric] = useState<TopMetric>(metrics[0]!);
  const time = metric === 'game' || metric === 'site';
  return (
    <HBars
      title={t(GROUP_TITLE[props.group])}
      empty={t('soc_none')}
      format={time ? f.dur : String}
      controls={<Segmented<TopMetric> className="soc-mini" value={metric} onChange={setMetric} options={metrics.map((m) => ({ value: m, label: t(METRIC_LABEL[m]) }))} />}
      rows={props.report.tops[metric].map((x, i) => ({
        key: x.username,
        label: (
          <>
            <span className="soc-rank">{i + 1}</span> <UserLink username={x.username} />
          </>
        ),
        value: x.n,
      }))}
    />
  );
}

/** «Топы»: four cards, each with its own measures; admins and the tutorial's guide take no place. */
export function Tops(props: { report: TopsReport }) {
  const { t } = useI18n();
  return (
    <>
      <span className="tiny muted">{t('soc_topsNote')}</span>
      <div className="soc-charts soc-tops">
        {(Object.keys(TOP_GROUPS) as TopGroup[]).map((g) => (
          <TopCard key={g} group={g} report={props.report} />
        ))}
      </div>
    </>
  );
}
