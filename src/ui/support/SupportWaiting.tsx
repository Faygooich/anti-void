import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../../app/App';
import { useAssetUrl } from '../../editor/useAssetUrl';
import { useI18n } from '../../i18n';
import { BADGE_NOTE_MAX, badgeName, type BadgeDef } from '../../model/badges';
import type { SupportOrderView } from '../../model/support';
import type { AssetStore } from '../../storage/AssetStore';
import { UserLink } from '../profile/UserLink';
import { Button, Note, Select, TextField } from '../primitives/controls';
import './support.css';

/** The author promises the badge within this many days (the «i» of the receipt says so). */
const PROMISED_DAYS = 2;
const DAY = 24 * 3600_000;

interface Waiting {
  username: string;
  total: number;
  count: number;
  /** When the first payment not answered yet came. */
  since: number;
  anon: boolean;
  drawings: string[];
}

/** Paid orders not answered yet, one row per player (all their payments since the last badge together), longest waiting first. */
export function waitingRows(orders: readonly SupportOrderView[]): Waiting[] {
  const by = new Map<string, Waiting>();
  for (const o of orders) {
    if (o.badgeGivenAt) continue;
    const w = by.get(o.username) ?? { username: o.username, total: 0, count: 0, since: Infinity, anon: false, drawings: [] };
    w.total += o.amount;
    w.count += 1;
    w.since = Math.min(w.since, Date.parse(o.paidAt));
    w.anon ||= o.anon;
    if (o.drawing && !o.stickerRemoved) w.drawings.push(o.drawing);
    by.set(o.username, w);
  }
  return [...by.values()].sort((a, b) => a.since - b.since);
}

/**
 * «Ждут «Благодарность»» on top of «Значки → За донаты»: who paid for «Поддержать игру» and still
 * waits for the badge. A row per player: how much, how long, their stickers; a donation badge to give
 * (the one named «Благодарность» picked), the author's thanks, «Выдать». «Уже есть» takes a player who
 * has it from before off the list.
 */
export function SupportWaiting(props: { badges: BadgeDef[]; assets: AssetStore | null; onGiven(): void }) {
  const app = useApp();
  const { t } = useI18n();
  const api = app.adminApi();
  const [orders, setOrders] = useState<SupportOrderView[] | null>(null);
  const load = () => void api?.adminSupport().then((r) => setOrders(r.orders), () => setOrders([]));
  useEffect(load, [api]);
  const rows = useMemo(() => waitingRows(orders ?? []), [orders]);
  const preferred = props.badges.find((b) => /благодар/i.test(badgeName(b.data, 'ru'))) ?? props.badges[0] ?? null;
  if (!api) return null;
  return (
    <section className="stack-sm sup-wait">
      <span className="h3">{t('supportWaitTitle', { n: rows.length })}</span>
      {orders === null ? (
        <span className="tiny muted">{t('loading')}</span>
      ) : rows.length === 0 ? (
        <span className="tiny muted">{t('supportWaitEmpty')}</span>
      ) : (
        <>
          {!preferred && <Note tone="warm">{t('supportWaitNoBadge')}</Note>}
          {rows.map((w) => (
            <WaitingRow
              key={w.username}
              w={w}
              badges={props.badges}
              preferred={preferred?.id ?? null}
              assets={props.assets}
              onGive={async (badgeId, note) => {
                await api.adminGrantBadge(badgeId, w.username, true, note);
                load();
                props.onGiven();
              }}
              onAlready={async () => {
                await api.adminSupportGiven(w.username);
                load();
              }}
            />
          ))}
        </>
      )}
    </section>
  );
}

function WaitingRow(props: { w: Waiting; badges: BadgeDef[]; preferred: string | null; assets: AssetStore | null; onGive(badgeId: string, note: string): Promise<void>; onAlready(): Promise<void> }) {
  const { t } = useI18n();
  const { w } = props;
  // The one picked here, else the default (which may come later: a badge made while the list is open).
  const [picked, setBadge] = useState('');
  const badge = props.badges.some((b) => b.id === picked) ? picked : (props.preferred ?? '');
  const [thanks, setThanks] = useState('');
  const [busy, setBusy] = useState(false);
  const days = Math.floor((Date.now() - w.since) / DAY);
  const late = days >= PROMISED_DAYS;
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="profile-card sup-wait-row" data-late={late || undefined}>
      <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'baseline' }}>
        <UserLink username={w.username} />
        <strong className="small">{w.total} ₽</strong>
        {w.count > 1 && <span className="tiny muted">{t('supportWaitPayments', { n: w.count })}</span>}
        {w.anon && <span className="tiny muted">{t('supportWaitAnon')}</span>}
        <span className="tiny sup-wait-days grow">{days === 0 ? t('supportWaitToday') : t('supportWaitDays', { n: days })}</span>
      </div>
      {w.drawings.length > 0 && (
        <div className="row sup-wait-pics" style={{ gap: 6 }}>
          {w.drawings.map((d) => (
            <Thumb key={d} id={d} assets={props.assets} />
          ))}
        </div>
      )}
      {props.badges.length > 1 && (
        <Select label={t('supportWaitBadge')} value={badge} options={props.badges.map((b) => ({ value: b.id, label: badgeName(b.data, 'ru') || b.id }))} onChange={setBadge} />
      )}
      <TextField label={t('supportWaitThanks')} value={thanks} maxLength={BADGE_NOTE_MAX} onChange={setThanks} />
      <div className="row" style={{ gap: 10 }}>
        <Button variant="primary" size="sm" disabled={busy || !badge} onClick={() => void run(() => props.onGive(badge, thanks.trim()))}>
          {t('supportWaitGive')}
        </Button>
        <button type="button" className="link-btn small" disabled={busy} onClick={() => void run(props.onAlready)}>
          {t('supportWaitAlready')}
        </button>
      </div>
    </div>
  );
}

function Thumb(props: { id: string; assets: AssetStore | null }) {
  const src = useAssetUrl(props.assets!, props.assets ? props.id : null);
  return <span className="sup-wait-pic">{src && <img src={src} alt="" />}</span>;
}
