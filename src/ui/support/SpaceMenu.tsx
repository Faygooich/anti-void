import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useApp } from '../../app/App';
import { ServerBackend } from '../../backend/ServerBackend';
import { STORAGE_QUOTA_BYTES } from '../../config/character';
import { IS_PAGES } from '../../config/target';
import { coverScreen } from '../../game/graphics';
import { useI18n } from '../../i18n';
import { STORAGE_MAX_PER_ORDER, STORAGE_MAX_STEPS, STORAGE_STEP_MB, storageOrderPrice } from '../../model/storagePlan';
import { useStore } from '../hooks';
import { usePresence } from '../motion/usePresence';
import { Button, RangeBar } from '../primitives/controls';
import { outlinePath } from '../sketch/handDrawn';
import { SupportLegalDialog, type SupportPage } from './SupportLegalDialog';
import { Line, RECEIPT_WIDTH, ReceiptPaper, ReceiptWidth, Row, Rub, Rule } from './SupportMenu';
import './support.css';
import './space.css';
import repairPic from './repair.webp';

const MB = 1024 * 1024;
const FREE_MB = STORAGE_QUOTA_BYTES / MB;
/** Narrower than this, the receipt goes across the screen (as /support's on a phone). */
const PHONE_BREAK = 520;
/** What the demo shows as taken when there is no server to ask (the Pages edition), MB. */
const DEMO_USED_MB = 212;
/** DEMO: steps «bought» in this tab while the server takes no orders yet; gone on a reload. */
let demoBought = 0;

const rub = (n: number) => n.toLocaleString('ru-RU');

/** The receipt over whatever screen: opened from «Аккаунт → Память» or by the address anti-void.ru/space. */
export function SpaceHost() {
  const app = useApp();
  const open = useStore(app.spaceOpen);
  const backend = useStore(app.backend);
  return <SpaceMenu open={open} onClose={() => app.closeSpace()} signedIn={IS_PAGES || !!backend?.account} />;
}

/** What the receipt knows about the account's memory, MB: limit null for the staff (no limit), used null when unknown. */
interface Memory {
  used: number | null;
  limit: number | null;
}

/**
 * «Расширение памяти»: /support's paper receipt on bare paper. The slider picks how many of the next steps
 * (up to STORAGE_MAX_PER_ORDER) to buy, the meter shows what is taken and what the order adds, and every
 * step is a line of its own with the discount under them. The offer and the other texts as on /support.
 */
export function SpaceMenu(props: { open: boolean; onClose(): void; signedIn: boolean }) {
  const { t, lang } = useI18n();
  const app = useApp();
  const backend = useStore(app.backend);
  const { mounted } = usePresence(props.open, 260);
  const [memory, setMemory] = useState<Memory | null>(null);
  const [bought, setBought] = useState(demoBought);
  const [n, setN] = useState(1);
  const [needLogin, setNeedLogin] = useState(false);
  const [soon, setSoon] = useState(false);
  const [paid, setPaid] = useState<'no' | 'paying' | 'paid'>('no');
  /** The order just paid: the receipt keeps showing it, stamped, while the account has moved on. */
  const [done, setDone] = useState<{ owned: number; count: number; limit: number } | null>(null);
  const [legal, setLegal] = useState<SupportPage | null>(null);

  // The account's memory each time the receipt opens; without a server, a made-up one.
  useEffect(() => {
    if (!props.open) return;
    if (!(backend instanceof ServerBackend)) {
      setMemory(IS_PAGES ? { used: DEMO_USED_MB * MB, limit: STORAGE_QUOTA_BYTES } : null);
      return;
    }
    let alive = true;
    void backend.storageUsage().then((u) => alive && setMemory(u ?? null));
    return () => {
      alive = false;
    };
  }, [props.open, backend]);

  // Opened again after paying: a clean receipt.
  useEffect(() => {
    if (!props.open || paid !== 'paid') return;
    setPaid('no');
    setDone(null);
    setN(1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);

  useEffect(() => (props.open ? coverScreen() : undefined), [props.open]);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    if (!props.open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('.dialog-backdrop')) onClose.current();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [props.open]);

  const receipt = useRef<HTMLDivElement>(null);
  const wallEl = useRef<HTMLDivElement>(null);
  const [receiptH, setReceiptH] = useState(700);
  const [wallW, setWallW] = useState(1280);
  useLayoutEffect(() => {
    const el = receipt.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      setReceiptH(el.offsetHeight);
      if (wallEl.current) setWallW(wallEl.current.clientWidth);
    });
    ro.observe(el);
    if (wallEl.current) ro.observe(wallEl.current);
    return () => ro.disconnect();
  }, [mounted]);
  const phone = wallW < PHONE_BREAK;
  const receiptW = phone ? wallW - 16 : RECEIPT_WIDTH;
  const receiptTop = phone ? 16 : 64;
  const inner = useMemo(() => ({ inner: receiptW - (phone ? 40 : 64) }), [receiptW, phone]);

  if (!mounted) return null;

  // Steps the account has, read off its limit (the server's limit counts the bought ones), plus the demo's.
  const staff = memory?.limit === null;
  const baseLimit = memory?.limit ? memory.limit / MB : FREE_MB;
  const owned = Math.min(STORAGE_MAX_STEPS, Math.max(0, Math.round((baseLimit - FREE_MB) / STORAGE_STEP_MB)) + bought);
  const limit = FREE_MB + owned * STORAGE_STEP_MB;
  const left = STORAGE_MAX_STEPS - owned;
  const maxN = Math.min(STORAGE_MAX_PER_ORDER, left);
  const count = Math.max(1, Math.min(n, maxN));
  // What the receipt shows: the order being chosen, or the one just paid.
  const shown = done ?? { owned, count, limit };
  const order = left > 0 || done ? storageOrderPrice(shown.owned, shown.count) : null;
  const newLimit = shown.limit + shown.count * STORAGE_STEP_MB;
  const usedMb = memory?.used === null || memory?.used === undefined ? null : memory.used / MB;

  const pay = () => {
    if (!props.signedIn) return setNeedLogin(true);
    if (!order) return;
    // On the site the orders are not taken yet (ЮKassa is looking at the page): the author's repair picture, as on /support.
    if (!IS_PAGES) return setSoon(true);
    setPaid('paying');
    // DEMO: no money moves, the steps are this tab's until a reload. The server's orders and ЮKassa come next.
    const snapshot = { owned, count, limit };
    setTimeout(() => {
      demoBought += count;
      setBought(demoBought);
      setDone(snapshot);
      setPaid('paid');
    }, 900);
  };
  const again = () => {
    setPaid('no');
    setDone(null);
    setN(1);
  };

  const wallH = receiptTop + receiptH + (phone ? 24 : 80);
  const steps = (k: number) => (k < 5 ? t('spaceStepsFew') : t('spaceStepsMany'));

  return createPortal(
    <div className="sup spc" data-closing={!props.open || undefined} role="dialog" aria-modal="true" aria-label={t('spaceReceiptNo')}>
      <div ref={wallEl} className="sup-wall" style={{ height: wallH }}>
        <div ref={receipt} className="sup-receipt" data-phone={phone || undefined} style={{ top: receiptTop, width: receiptW }}>
          <ReceiptPaper w={receiptW} h={receiptH} />
          <ReceiptWidth.Provider value={inner}>
            <div className="sup-receipt-body" data-paid={paid === 'paid' || undefined}>
              <div className="sup-back">
                <Button size="sm" variant="ghost" onClick={props.onClose}>
                  {t('back')}
                </Button>
              </div>
              <Line i={0} className="sup-head">
                <span className="sup-shop">{t('supportShop')}</span>
                <span className="tiny muted sup-sub">{t('spaceReceiptNo')}</span>
              </Line>

              {staff ? (
                <Line i={1} className="spc-note">
                  <span className="sup-price">∞</span>
                  <span className="small">{t('spaceStaff')}</span>
                </Line>
              ) : (
                <>
                  <Line i={1} className="sup-price-row">
                    <span className="sup-price" key={newLimit}>
                      {/* «до 400 МБ»: the limit the order takes the account up to; «до» in the same small pen as «МБ». */}
                      {(left > 0 || done) && <span className="spc-unit">{t('spaceUpTo')} </span>}
                      {left > 0 || done ? newLimit : limit}
                      <span className="spc-unit"> {t('spaceMb')}</span>
                    </span>
                    <span className="tiny muted spc-now">{done ? t('spaceWas', { mb: String(shown.limit) }) : left > 0 ? t('spaceNow', { mb: String(shown.limit) }) : t('spaceMax')}</span>
                    {left > 0 && !done && maxN > 1 && (
                      <>
                        <RangeBar value={count} min={1} max={maxN} step={1} label={t('spaceSteps')} onChange={setN} />
                        <span className="sup-scale tiny muted">
                          <span>
                            {limit + STORAGE_STEP_MB} {t('spaceMb')}
                          </span>
                          <span>
                            {limit + maxN * STORAGE_STEP_MB} {t('spaceMb')}
                          </span>
                        </span>
                      </>
                    )}
                    {left === 1 && !done && <span className="small spc-last">{t('spaceLast')}</span>}
                  </Line>
                  <Rule i={2} seed="s0" />
                  <Line i={3}>
                    <SpaceMeter used={usedMb} limit={shown.limit} next={left > 0 || done ? newLimit : limit} paid={paid === 'paid'} lang={lang} />
                  </Line>
                </>
              )}

              {order && (
                <>
                  <Rule i={4} seed="s1" />
                  <Line i={5} className="sup-rows spc-rows">
                    {paid === 'paid' && <span className="spc-stamp">{t('spacePaid')}</span>}
                    {order.steps.map((k, i) => (
                      <Row key={k} left={t('spaceItem', { k: String(k) })} right={`${rub(stepPrice(order, i))} ₽`} seed={`sl${k}`} />
                    ))}
                    {order.discountPercent > 0 && (
                      <Row
                        left={t('spaceDiscount', { n: String(order.steps.length), steps: steps(order.steps.length), p: String(order.discountPercent) })}
                        right={`-${rub(order.full - order.total)} ₽`}
                        seed="sdisc"
                      />
                    )}
                  </Line>
                  <Rule i={6} seed="s2" />
                  <Line i={7} className="sup-total">
                    <span className="sup-total-word">{t('supportTotal')}</span>
                    <span className="sup-total-sum" key={order.total}>
                      {rub(order.total)} <Rub />
                    </span>
                  </Line>
                </>
              )}

              {order && paid !== 'paid' && (
                <Line i={8} className="sup-section">
                  <Button variant="primary" size="big" className="sup-next" disabled={paid === 'paying'} onClick={pay}>
                    {paid === 'paying' ? t('supportPaying') : t('supportPay', { sum: rub(order.total) })}
                  </Button>
                  {soon && (
                    <span className="sup-soon">
                      <img src={repairPic} alt="" width={220} height={220} draggable={false} />
                      <span className="small">{t('supportPaySoon')}</span>
                    </span>
                  )}
                  {needLogin && (
                    <div className="sup-section sup-login">
                      <span className="small sup-place-hint" data-blocked>
                        {t('spaceNeedLogin')}
                      </span>
                      <Button size="sm" onClick={props.onClose}>
                        {t('supportLogin')}
                      </Button>
                    </div>
                  )}
                  <span className="tiny muted">
                    {t('supportOfferAgree')}{' '}
                    <button type="button" className="link-btn tiny" onClick={() => setLegal('oferta')}>
                      {t('supportOfferLink')}
                    </button>
                  </span>
                </Line>
              )}

              {paid === 'paid' && (
                <div className="sup-section sup-thanks">
                  <span className="sup-thanks-word">{t('spaceThanks')}</span>
                  <span className="small sup-thanks-text">{t('spaceThanksText', { mb: String(newLimit) })}</span>
                  <Button variant="primary" size="big" className="sup-next" onClick={props.onClose}>
                    {t('done')}
                  </Button>
                  {left > 0 && (
                    <button type="button" className="link-btn small" onClick={again}>
                      {t('spaceAgain')}
                    </button>
                  )}
                </div>
              )}

              <Rule i={9} seed="s3" />
              <Line i={10} className="sup-legal">
                <span className="sup-req">
                  <span className="sup-req-name">{t('supportSellerName')}</span>
                  <span>{t('supportSellerKind')}</span>
                  <span>
                    {t('supportSellerInnWord')} <span className="sup-req-num">645007789191</span>
                  </span>
                </span>
                <span className="sup-req">
                  <span>faygooich@mail.ru</span>
                  <span>{t('supportPayWays')}</span>
                </span>
                <span className="sup-links">
                  {(['oferta', 'refund', 'privacy', 'contacts'] as const).map((p, i) => (
                    <span key={p} className="spc-link">
                      <button type="button" className="link-btn" onClick={() => setLegal(p)}>
                        {t(p === 'oferta' ? 'supportOffer' : p === 'refund' ? 'supportRefund' : p === 'privacy' ? 'supportPrivacy' : 'contacts')}
                      </button>
                      {i < 3 && <span className="muted">-</span>}
                    </span>
                  ))}
                </span>
              </Line>
            </div>
          </ReceiptWidth.Provider>
        </div>
      </div>
      {/* The texts in a window over the receipt; the address stays /space, so «Назад» comes back here. */}
      <SupportLegalDialog page={legal} onPick={setLegal} onClose={() => setLegal(null)} />
    </div>,
    document.body,
  );
}

/** The price of the order's i-th step before the discount. */
function stepPrice(order: { steps: number[] }, i: number): number {
  return storageOrderPrice(order.steps[i]! - 1, 1)!.full;
}

const METER_H = 16;

/**
 * The memory as a pill drawn by hand across the receipt, as wide as the limit after paying: ink for what
 * is taken, bare paper for what is free now, hatching for what the order adds, a pen tick where the limit
 * stands today. Paid, the hatching is wiped off: that room is plain free paper now.
 */
function SpaceMeter(props: { used: number | null; limit: number; next: number; paid: boolean; lang: string }) {
  const { t } = useI18n();
  const w = useContext(ReceiptWidth).inner;
  const outline = useMemo(() => outlinePath({ w, h: METER_H, radius: 999, seed: 'space-meter' }), [w]);
  const total = Math.max(props.next, 1);
  const pct = (mb: number) => `${Math.max(0, Math.min(100, (mb / total) * 100))}%`;
  const used = props.used === null ? null : Math.min(props.used, props.limit);
  const usedText = props.used === null ? t('spaceUsedUnknown') : t('spaceUsed', { used: props.used < 10 ? props.used.toLocaleString(props.lang, { maximumFractionDigits: 1 }) : String(Math.round(props.used)) });
  return (
    <div className="spc-meter" data-paid={props.paid || undefined}>
      <div className="spc-meter-bar" style={{ width: w, height: METER_H }}>
        <svg className="spc-meter-paper" width={w} height={METER_H} viewBox={`0 0 ${w} ${METER_H}`} aria-hidden>
          <path d={outline} />
        </svg>
        <div className="spc-meter-clip" style={{ clipPath: `path('${outline}')` }}>
          {used !== null && <div className="spc-meter-used" style={{ width: pct(used) }} />}
          <div className="spc-meter-add" style={{ left: pct(props.limit), width: pct(props.next - props.limit) }} />
          {props.next > props.limit && <div className="spc-meter-tick" style={{ left: pct(props.limit) }} />}
        </div>
        <svg className="spc-meter-line" width={w} height={METER_H} viewBox={`0 0 ${w} ${METER_H}`} aria-hidden>
          <path d={outline} />
        </svg>
      </div>
      <span className="spc-meter-label tiny muted">
        <span>{usedText}</span>
        <span>{props.next > props.limit ? t('spaceGrow', { from: String(props.limit), to: String(props.next) }) : `${props.limit} ${t('spaceMb')}`}</span>
      </span>
    </div>
  );
}
