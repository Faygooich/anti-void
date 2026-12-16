import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../../i18n';
import { coverScreen } from '../../game/graphics';
import { usePresence } from '../motion/usePresence';
import { Button, RangeBar } from '../primitives/controls';
import { InfoTip } from '../primitives/InfoTip';
import { useApp } from '../../app/App';
import { IS_PAGES } from '../../config/target';
import { useStore } from '../hooks';
import { useAssetUrl } from '../../editor/useAssetUrl';
import type { AssetStore } from '../../storage/AssetStore';
import { UserLink } from '../profile/UserLink';
import { SupportLegalDialog, type SupportPage } from './SupportLegalDialog';
import { SupportStickerDialog, type DrawnSticker } from './SupportStickerDialog';
import { outlinePath, penStroke } from '../sketch/handDrawn';
import { demoWall, type WallSticker } from './demoWall';
import { dotLeader, RECEIPT_TEETH, receiptPath, ruleLine } from './receiptShape';
import {
  blockedBy,
  freeSpot,
  freeSpotPhone,
  PHONE_BREAK,
  PHONE_STICKER_WIDTH,
  PHONE_TOP,
  PHONE_WALL_W,
  phoneLayout,
  phoneZoned,
  reach,
  WALL_SCALE_MAX,
  WALL_SCALE_MIN,
  WALL_STICKER_WIDTH,
  type PhoneSpot,
  type Spot,
  type WallArea,
} from '../../model/supportWall';
import type { StickerStyle } from '../../model/stickers';
import './support.css';
import repairPic from './repair.webp';
import { inkMask } from './inkMask';

import { SUPPORT_MAX, SUPPORT_MIN, SUPPORT_STEP } from '../../model/support';
export const RECEIPT_WIDTH = 468;
/** The receipt's width here (narrower on a phone), for the lines printed across it. */
export const ReceiptWidth = createContext({ inner: RECEIPT_WIDTH - 64 });
/** DEMO: the wall as this tab knows it, with the stickers «paid» here; gone on a reload. */
let localWall: WallSticker[] | null = null;
/** Pictures of stickers stuck on the demo wall, kept while the tab lives. */
const keepUrl = new Set<string>();
const RECEIPT_TOP = 64;
/** A computer's wall as a phone payer's sticker gets its spot there by itself: narrow enough for most screens. */
const DESKTOP_WALL_W = 1100;
const DESKTOP_RECEIPT_H = 1000;
/** Any receipt height will do for that the other way: a phone spot below the receipt counts from its bottom. */
const PHONE_RECEIPT_H = 900;

/** What stands under a sticker: the amount and the nick, either left out on request. */
export function stickerCaption(amount: number | null, nick: string | null): string {
  return [amount ? `${amount} ₽` : '', nick ? `@${nick}` : ''].filter(Boolean).join(' · ');
}

/**
 * «Поддержка»: a paper receipt in the middle of a wall of stickers left by those who paid. Step one
 * of four: the amount and the options. Drawing, placing and paying come in the next steps.
 */
/**
 * The menu over whatever screen is open: opened from «Поддержать игру» or by the address
 * anti-void.ru/support, signed in or not (looking needs no account, paying does).
 */
export function SupportHost() {
  const app = useApp();
  const open = useStore(app.supportOpen);
  const backend = useStore(app.backend);
  const account = backend?.account ?? null;
  return <SupportMenu open={open} onClose={() => app.closeSupport()} nick={account?.username ?? null} staff={!!account && account.role !== 'user'} signedIn={IS_PAGES || !!account} />;
}

export function SupportMenu(props: {
  open: boolean;
  onClose(): void;
  nick: string | null;
  /** Staff: «Снять» on a sticker's card. */
  staff?: boolean;
  /** Without an account the receipt can be looked at; «Дальше» asks to sign in. */
  signedIn: boolean;
}) {
  const { t } = useI18n();
  const { mounted } = usePresence(props.open, 260);
  const [needLogin, setNeedLogin] = useState(false);
  const [price, setPrice] = useState(300);
  const [anon, setAnon] = useState(false);
  const [noPrice, setNoPrice] = useState(false);
  const [noSticker, setNoSticker] = useState(false);
  /** 1 amount and options, 2 the sticker, 3 its place on the wall, then paying. */
  const [step, setStep] = useState<1 | 2 | 3 | 'pay'>(1);
  // Ticking «Без стикера» while drawing or placing takes the drawing steps away.
  const stage = noSticker && (step === 2 || step === 3) ? 1 : step;
  const [sticker, setSticker] = useState<DrawnSticker | null>(null);
  const [drawOpen, setDrawOpen] = useState(false);
  const stickerUrl = useMemo(() => (sticker ? URL.createObjectURL(sticker.blob) : null), [sticker]);
  /** What the player drew, for its room on the wall: only that counts, not the square round it. */
  const myMask = sticker?.mask ?? null;
  // A drawing that went on the wall keeps its picture alive; one thrown away lets it go.
  useEffect(() => () => void (stickerUrl && !keepUrl.has(stickerUrl) && URL.revokeObjectURL(stickerUrl)), [stickerUrl]);
  const app = useApp();
  // Not there yet in the first moments of the page (the menu can open with it, at /support).
  const assets = (app.persistence as typeof app.persistence | undefined)?.assets ?? null;
  // The demo stickers only in the Pages edition: on the site the wall is the server's from the first frame (no made-up payers).
  const [wall, setWall] = useState<WallSticker[]>(() => (IS_PAGES ? (localWall ??= demoWall()) : (localWall ?? [])));
  /** How the server takes payments; null without a server (then the demo below). */
  const [payments, setPayments] = useState<'live' | 'demo' | 'off' | null>(null);
  /** The demo payment: 'paying' for a moment, then 'paid' with the stamp on the receipt. */
  const [paid, setPaid] = useState<'no' | 'paying' | 'paid'>('no');
  /** The sticker just stuck on: it lands without waiting for the others. */
  const [fresh, setFresh] = useState<string | null>(null);
  /** Back to a clean receipt: for «Поддержать ещё раз» and the next time the menu opens. */
  const restart = () => {
    setStep(1);
    setSticker(null);
    setPlace(null);
    setPaid('no');
    setFresh(null);
    // A given sticker is used up: the receipt asks again (the author may have given another).
    loadGrant();
  };
  /**
   * A sticker the author gave by hand (the money came, the sticker did not): the receipt is paid
   * already, its amount fixed, «Оплатить» becomes «Поставить стикер».
   */
  const [grant, setGrant] = useState<{ id: string; amount: number } | null>(null);
  const loadGrant = () => {
    if (!props.signedIn || IS_PAGES) return setGrant(null);
    void app.supportGrant().then((g) => {
      setGrant(g);
      if (g) {
        setPrice(g.amount);
        setNoSticker(false);
      }
    });
  };
  /** Why «Оплатить» did not go through, said under the button. */
  const [payNote, setPayNote] = useState<'soon' | 'pending' | null>(null);
  const pay = async () => {
    // Payments not on yet: the stub at once, nothing uploaded (a sticker given by the author goes on anyway).
    if (payments === 'off' && !grant) return setPayNote('soon');
    setPaid('paying');
    setPayNote(null);
    if (payments) {
      // The real thing: the order on the server; a demo server counts it paid at once, a live one sends to ЮKassa.
      const r = await app.supportPay({
        amount: price,
        anon,
        hideAmount: noPrice,
        sticker: !noSticker && sticker && place ? { blob: sticker.blob, style: sticker.style, mask: sticker.mask, ...bothSpots(place) } : null,
        ...(grant ? { grant: grant.id } : {}),
      });
      if (r === 'redirect') return;
      if (r === 'paid') {
        const before = new Set(wall.map((s) => s.id));
        const now = await app.supportWall();
        if (now) {
          setWall(now.stickers);
          setFresh(now.stickers.find((s) => !before.has(s.id))?.id ?? null);
        }
        setPaid('paid');
        return;
      }
      setPaid('no');
      if (r === 'paymentsOff') setPayNote('soon');
      if (r === 'spotTaken') {
        // Someone stuck theirs there meanwhile: the wall as it is now, and back to choosing a spot.
        const now = await app.supportWall();
        if (now) setWall(now.stickers);
        setStep(3);
      }
      return;
    }
    // No server (the Pages edition): a DEMO, no money moves, the sticker goes on this wall only, until a reload.
    setTimeout(() => {
      if (!noSticker && sticker && place && stickerUrl) {
        const id = `local-${Date.now()}`;
        const both = bothSpots(place);
        const mine: WallSticker = {
          id,
          src: stickerUrl,
          style: sticker.style,
          mask: sticker.mask,
          ...both.spot,
          phone: both.phone,
          amount: noPrice ? null : price,
          nick: anon ? null : props.nick || t('supportYourNick'),
        };
        setWall((w) => (localWall = [...w, mine]));
        setFresh(id);
        keepUrl.add(stickerUrl);
      }
      setPaid('paid');
    }, 900);
  };
  const receipt = useRef<HTMLDivElement>(null);
  const [receiptH, setReceiptH] = useState(600);
  const wallEl = useRef<HTMLDivElement>(null);
  const [wallW, setWallW] = useState(1280);
  /** Where the player's own sticker stands while placing it (step 3) and after, in px of this screen. */
  const [place, setPlace] = useState<Spot | null>(null);
  // A phone: the receipt across the screen, a row of stickers above it and the rest below, each sticker on
  // its own phone spot (units of a wall PHONE_WALL_W wide, k px each).
  const phone = wallW < PHONE_BREAK;
  const k = wallW / PHONE_WALL_W;
  const receiptW = phone ? Math.round((PHONE_WALL_W - 16) * k) : RECEIPT_WIDTH;
  const receiptTop = phone ? Math.round(PHONE_TOP * k) : RECEIPT_TOP;
  const base = phone ? PHONE_STICKER_WIDTH * k : WALL_STICKER_WIDTH;
  // Inside its paddings (32 px a side, 20 on a phone: support.css).
  const receiptInner = useMemo(() => ({ inner: receiptW - (phone ? 40 : 64) }), [receiptW, phone]);
  const shown: Spot[] = useMemo(
    () =>
      phone
        ? phoneLayout(wall, receiptH / k).spots.map((p) => ({
            ...p,
            x: p.x * k,
            y: p.y * k,
          }))
        : wall.map((s) => ({ x: s.x, y: s.y, rot: s.rot, scale: s.scale, mask: s.mask })),
    [phone, wall, receiptH, k],
  );
  const area: WallArea = {
    receipt: { w: receiptW, top: receiptTop, h: receiptH },
    wallW,
    others: shown,
    base,
  };
  const blocked = place ? blockedBy({ ...place, mask: myMask }, area) : null;
  const firstFree = () => (phone ? freeSpotPhone(area, 1, -4, myMask) : freeSpot(area, 1, -4, myMask));
  // Turned between a phone's and a computer's layout while placing: the sticker starts again on a free spot.
  const wasPhone = useRef(phone);
  useEffect(() => {
    if (wasPhone.current === phone) return;
    wasPhone.current = phone;
    if (place) setPlace(firstFree());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);
  /** The sticker's spot on both walls: where it was put on this one, found by itself on the other. */
  const bothSpots = (at: Spot): { spot: Spot; phone: PhoneSpot } => {
    if (phone) {
      const own = phoneZoned({ ...at, x: at.x / k, y: at.y / k }, receiptH / k);
      return {
        spot: freeSpot({
          receipt: { w: RECEIPT_WIDTH, top: RECEIPT_TOP, h: DESKTOP_RECEIPT_H },
          wallW: DESKTOP_WALL_W,
          others: wall,
        }, 1, -4, myMask),
        phone: own,
      };
    }
    const { area: pa } = phoneLayout(wall, PHONE_RECEIPT_H);
    return {
      spot: at,
      phone: phoneZoned(freeSpotPhone(pa, 1, at.rot, myMask), PHONE_RECEIPT_H),
    };
  };
  /** Step 3 begins: the sticker turns up on the first free spot, and the page scrolls to it. */
  const toWall = () => {
    const s = place && !blockedBy({ ...place, mask: myMask }, area) ? place : firstFree();
    setPlace(s);
    setStep(3);
    requestAnimationFrame(() => {
      const box = wallEl.current?.parentElement;
      if (box && (s.y < box.scrollTop + 80 || s.y > box.scrollTop + box.clientHeight - 120))
        box.scrollTo({
          top: Math.max(0, s.y - box.clientHeight / 2),
          behavior: 'smooth',
        });
    });
  };

  useEffect(() => (props.open ? coverScreen() : undefined), [props.open]);
  // Cut-outs that came without their drawn shape (the demo's): read it from the picture once.
  useEffect(() => {
    const unread = wall.filter((s) => s.style === 'cut' && s.mask === undefined && s.src);
    if (!unread.length) return;
    let alive = true;
    void Promise.all(unread.map(async (s) => [s.id, await inkMask(s.src!).catch(() => null)] as const)).then((read) => {
      if (!alive) return;
      const got = new Map(read);
      setWall((w) => {
        const next = w.map((s) => (got.has(s.id) ? { ...s, mask: got.get(s.id) } : s));
        if (localWall === w) localWall = next;
        return next;
      });
    });
    return () => {
      alive = false;
    };
  }, [wall]);
  // The wall as the server has it, each time the menu opens; without a server the demo wall stays.
  useEffect(() => {
    if (!props.open) return;
    let alive = true;
    void app.supportWall().then((r) => {
      if (!alive || !r) return;
      setWall(r.stickers);
      setPayments(r.payments);
    });
    loadGrant();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open, props.signedIn, app]);
  // «Оферта», «Возврат», «Конфиденциальность» (each at its own address) and «Контакты» in a window over the receipt.
  const doc = useStore(app.supportDoc);
  const [contactsOpen, setContactsOpen] = useState(false);
  const legalPage: SupportPage | null = contactsOpen ? 'contacts' : props.open ? doc : null;
  const pickLegal = (p: SupportPage) => {
    if (p === 'contacts') {
      setContactsOpen(true);
      app.closeSupportDoc();
    } else {
      setContactsOpen(false);
      app.openSupportDoc(p);
    }
  };
  const closeLegal = () => {
    setContactsOpen(false);
    app.closeSupportDoc();
  };
  // Back from ЮKassa (/support?order=…): «Оплата...» until the server has the payment, then «Спасибо!».
  const back = useStore(app.supportReturn);
  /** The order being waited for, taken out of the address (so a reload does not ask again). */
  const [returned, setReturned] = useState<string | null>(null);
  useEffect(() => {
    if (!props.open || !back || !props.signedIn || IS_PAGES) return;
    app.supportReturn.set(null);
    const u = new URL(location.href);
    u.searchParams.delete('order');
    history.replaceState(history.state, '', u.pathname + u.search);
    setReturned(back);
  }, [props.open, back, props.signedIn, app]);
  useEffect(() => {
    if (!returned) return;
    setStep('pay');
    setPaid('paying');
    let alive = true;
    const t0 = Date.now();
    const poll = async () => {
      const ok = await app.supportOrderPaid(returned);
      if (!alive) return;
      if (ok) {
        const now = await app.supportWall();
        if (alive && now) setWall(now.stickers);
        setPaid('paid');
        return;
      }
      // ЮKassa tells the server within seconds as a rule; after a minute, say so instead of spinning.
      if (Date.now() - t0 < 60_000) setTimeout(() => void poll(), 2500);
      else {
        setPaid('no');
        setPayNote('pending');
      }
    };
    void poll();
    return () => {
      alive = false;
    };
  }, [returned, app]);
  // Opened again after paying: a clean receipt (the stuck sticker stays on the wall).
  useEffect(() => {
    if (props.open && paid === 'paid') restart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.open]);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  useEffect(() => {
    if (!props.open) return;
    const key = (e: KeyboardEvent) => {
      // A window open over the receipt (drawing, a sticker's card) takes its own Esc.
      if (e.key === 'Escape' && !document.querySelector('.dialog-backdrop')) onClose.current();
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [props.open]);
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

  if (!mounted) return null;
  // The wall reaches past its lowest sticker, so there is always room to stick one more below.
  const lowest = Math.max(0, ...[...shown, ...(place && stage !== 1 ? [place] : [])].map((s) => s.y + (base * s.scale) / 2));
  const wallH = Math.max(receiptTop + receiptH + (phone ? 24 : 80), lowest + (phone ? base * 1.4 : 260));
  const caption = noSticker ? t('supportNoStickerShort') : stickerCaption(noPrice ? null : price, anon ? null : props.nick || t('supportYourNick')) || t('supportNoCaption');

  return createPortal(
    <div className="sup" data-closing={!props.open || undefined} role="dialog" aria-modal="true" aria-label={t('homeDonate')}>
      <div ref={wallEl} className="sup-wall" style={{ height: wallH }}>
        {wall.map((s, i) => (
          <WallItem
            key={s.id}
            s={s}
            at={shown[i]!}
            base={base}
            i={i}
            fresh={s.id === fresh}
            assets={assets}
            staff={props.staff}
            onRemove={payments ? () => void app.supportRemoveSticker(s.id).then((ok) => ok && setWall((w) => w.filter((o) => o.id !== s.id))) : undefined}
          />
        ))}
        {place && sticker && (stage === 3 || stage === 'pay') && paid !== 'paid' && (
          <Placing spot={place} base={base} wall={wallEl} src={stickerUrl} style={sticker.style} blocked={!!blocked} movable={stage === 3} onMove={setPlace} />
        )}
        <div ref={receipt} className="sup-receipt" data-phone={phone || undefined} style={{ top: receiptTop, width: receiptW }}>
          <ReceiptPaper w={receiptW} h={receiptH} />
          <ReceiptWidth.Provider value={receiptInner}>
            <div className="sup-receipt-body" data-paid={paid === 'paid' || undefined}>
              <div className="sup-back">
                <Button size="sm" variant="ghost" onClick={props.onClose}>
                  {t('back')}
                </Button>
              </div>
              <Line i={0} className="sup-head">
                <span className="sup-shop">{t('supportShop')}</span>
                <span className="tiny muted sup-sub">
                  {t('supportReceiptNo')}
                  <InfoTip id={['supportInfo']} title={t('homeDonate')} always />
                </span>
              </Line>
              <Line i={1} className="sup-price-row">
                <span className="sup-price" key={price}>
                  {price} <Rub />
                </span>
                {grant ? (
                  <span className="small sup-grant">{t('supportGrantNote')}</span>
                ) : (
                  <>
                    <RangeBar value={price} min={SUPPORT_MIN} max={SUPPORT_MAX} step={SUPPORT_STEP} label={t('supportPrice')} onChange={setPrice} />
                    <span className="sup-scale tiny muted">
                      <span>{SUPPORT_MIN} ₽</span>
                      <span>{SUPPORT_MAX} ₽</span>
                    </span>
                  </>
                )}
              </Line>
              <Rule i={2} seed="r0" />
              <Line i={2} className="sup-rows">
                <Row left={t('supportItemSticker')} right={`${price} ₽`} strong seed="l1" />
                <Row left={t('supportItemBadge')} right={t('supportGift')} seed="l2" />
              </Line>
              <Rule i={3} seed="r1" />
              <Line i={4} className="sup-rows">
                <Check checked={anon} onChange={setAnon} label={t('supportAnon')} hint={t('supportAnonHint')} seed="c1" />
                <Check checked={noPrice} onChange={setNoPrice} label={t('supportNoPrice')} hint={t('supportNoPriceHint')} seed="c2" />
                {!grant && <Check checked={noSticker} onChange={setNoSticker} label={t('supportNoSticker')} hint={t('supportNoStickerHint')} seed="c3" />}
              </Line>
              <Rule i={5} seed="r4" />
              <Line i={5} className="sup-rows">
                <Row
                  left={t('supportUnder')}
                  right={
                    <span className="sup-caption" key={caption}>
                      {caption}
                    </span>
                  }
                  seed="l3"
                />
              </Line>
              <Rule i={6} seed="r2" />
              <Line i={7} className="sup-total">
                <span className="sup-total-word">{t('supportTotal')}</span>
                <span className="sup-total-sum" key={price}>
                  {price} <Rub />
                </span>
              </Line>
              {stage === 1 && (
                <Line i={8}>
                  <Button variant="primary" size="big" className="sup-next" onClick={() => (props.signedIn ? setStep(noSticker ? 'pay' : 2) : setNeedLogin(true))}>
                    {noSticker ? t('supportToPay') : t('supportToSticker')}
                  </Button>
                  <span className="tiny muted sup-step">{t('supportStep', { n: 1, of: noSticker ? 2 : 4 })}</span>
                  {needLogin && (
                    <div className="sup-section sup-login" key="login">
                      <span className="small sup-place-hint" data-blocked>
                        {t('supportNeedLogin')}
                      </span>
                      <Button size="sm" onClick={props.onClose}>
                        {t('supportLogin')}
                      </Button>
                    </div>
                  )}
                </Line>
              )}
              {stage === 2 && (
                <div className="sup-section" key="draw">
                  {sticker ? (
                    <div className="sup-mine">
                      <button type="button" className="sup-mine-pic" aria-label={t('supportRedraw')} onClick={() => setDrawOpen(true)}>
                        <span className="pf-sticker-pic" data-style={sticker.style} style={{ width: 150 }}>
                          <img src={stickerUrl ?? undefined} alt="" draggable={false} />
                        </span>
                      </button>
                      <button type="button" className="link-btn small" onClick={() => setDrawOpen(true)}>
                        {t('supportRedraw')}
                      </button>
                    </div>
                  ) : (
                    <StickerDoodle label={t('supportDraw')} onClick={() => setDrawOpen(true)} />
                  )}
                  <Button variant="primary" size="big" className="sup-next" disabled={!sticker} onClick={toWall}>
                    {t('supportToWall')}
                  </Button>
                  <span className="tiny muted sup-step">{t('supportStep', { n: 2, of: 4 })}</span>
                </div>
              )}
              {stage === 3 && (
                <div className="sup-section" key="place">
                  <span className="small sup-place-hint" data-blocked={blocked || undefined} key={blocked ?? 'ok'}>
                    {blocked ? t(blocked === 'receipt' ? 'supportPlaceOnReceipt' : blocked === 'sticker' ? 'supportPlaceOnSticker' : 'supportPlaceEdge') : t('supportPlaceHint')}
                  </span>
                  <Button variant="primary" size="big" className="sup-next" disabled={!!blocked} onClick={() => setStep('pay')}>
                    {t('supportToPay')}
                  </Button>
                  <span className="tiny muted sup-step">{t('supportStep', { n: 3, of: 4 })}</span>
                  <button type="button" className="link-btn small" onClick={() => setStep(2)}>
                    {t('supportBackToDraw')}
                  </button>
                </div>
              )}
              {stage === 'pay' && paid !== 'paid' && (
                <div className="sup-section" key="pay">
                  <Button variant="primary" size="big" className="sup-next" disabled={paid === 'paying'} onClick={() => void pay()}>
                    {paid === 'paying' ? t(grant ? 'supportGrantPutting' : 'supportPaying') : grant ? t('supportGrantPut') : t('supportPay', { sum: price })}
                  </Button>
                  {payNote === 'soon' && (
                    // Payments not switched on yet (waiting for ЮKassa): the author's picture of a repair.
                    <span className="sup-soon">
                      <img src={repairPic} alt="" width={220} height={220} draggable={false} />
                      <span className="small">{t('supportPaySoon')}</span>
                    </span>
                  )}
                  {payNote === 'pending' && (
                    <span className="small sup-place-hint" data-blocked>
                      {t('supportPayPending')}
                    </span>
                  )}
                  <span className="tiny muted sup-step">
                    {t('supportStep', {
                      n: noSticker ? 2 : 4,
                      of: noSticker ? 2 : 4,
                    })}
                  </span>
                  {!grant && (
                    <span className="tiny muted">
                      {t('supportOfferAgree')}{' '}
                      <button type="button" className="link-btn tiny" onClick={() => pickLegal('oferta')}>
                        {t('supportOfferLink')}
                      </button>
                    </span>
                  )}
                  {paid === 'no' && (
                    <button type="button" className="link-btn small" onClick={() => setStep(noSticker ? 1 : 3)}>
                      {noSticker ? t('back') : t('supportBackToPlace')}
                    </button>
                  )}
                </div>
              )}
              {paid === 'paid' && (
                <div className="sup-section sup-thanks" key="thanks">
                  <span className="sup-thanks-word">{t('supportThanks')}</span>
                  <span className="small sup-thanks-text">{t('supportThanksText')}</span>
                  <Button variant="primary" size="big" className="sup-next" onClick={props.onClose}>
                    {t('done')}
                  </Button>
                  <button type="button" className="link-btn small" onClick={restart}>
                    {t('supportAgain')}
                  </button>
                </div>
              )}
              <Rule i={9} seed="r3" />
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
                  <button type="button" className="link-btn" onClick={() => pickLegal('oferta')}>
                    {t('supportOffer')}
                  </button>
                  <span className="muted">-</span>
                  <button type="button" className="link-btn" onClick={() => pickLegal('refund')}>
                    {t('supportRefund')}
                  </button>
                  <span className="muted">-</span>
                  <button type="button" className="link-btn" onClick={() => pickLegal('privacy')}>
                    {t('supportPrivacy')}
                  </button>
                  <span className="muted">-</span>
                  <button type="button" className="link-btn" onClick={() => pickLegal('contacts')}>
                    {t('contacts')}
                  </button>
                </span>
              </Line>
            </div>
          </ReceiptWidth.Provider>
        </div>
      </div>
      <SupportLegalDialog page={legalPage} onPick={pickLegal} onClose={closeLegal} />
      <SupportStickerDialog
        open={drawOpen}
        from={sticker}
        onClose={() => setDrawOpen(false)}
        onDone={(s) => {
          setSticker(s);
          setDrawOpen(false);
        }}
      />
    </div>,
    document.body,
  );
}

type Pt = readonly [number, number];
/** The empty sticker: a slip with its corner turned up and a pencil over it, in the order the pen draws them. */
const DOODLE: readonly { pts: readonly Pt[]; soft?: boolean; fill?: 'paper' | 'ink' }[] = [
  { pts: [[12, 14], [52, 11], [88, 12], [90, 40], [91, 62], [72, 86], [40, 87], [13, 86], [11, 50], [12, 14]] },
  { pts: [[72, 86], [73, 66], [91, 62]] },
  // The pencil, white so the slip does not show through it: its body, the sharpened wood and the inked lead right at the point.
  { pts: [[64, 66], [102, 22], [111, 30], [73, 74], [64, 66]], fill: 'paper' },
  { pts: [[96, 29], [105, 37]] },
  { pts: [[64, 66], [60.6, 79.1], [73, 74]], fill: 'paper' },
  { pts: [[62, 73.9], [60.6, 79.1], [65.6, 77.1], [62, 73.9]], fill: 'ink' },
];

/**
 * «Нарисовать стикер»: a little drawing of an empty sticker, put down line by line when it appears,
 * like the empty places of «Сёрфинг Сабспейсов». Hovered, the pencil gives a little scribble.
 */
function StickerDoodle(props: { label: string; onClick(): void }) {
  const paths = useMemo(
    () =>
      DOODLE.map((l, i) => ({
        d: penStroke(l.pts, `sup-doodle${i}`) + (l.fill ? 'Z' : ''),
        soft: l.soft,
        fill: l.fill,
      })),
    [],
  );
  return (
    <button type="button" className="sup-doodle" onClick={props.onClick}>
      <svg width="124" height="96" viewBox="0 0 124 96" aria-hidden>
        {paths.slice(0, 2).map((p, i) => (
          <path key={i} d={p.d} pathLength={1} data-soft={p.soft || undefined} style={{ ['--i' as string]: i }} />
        ))}
        <g className="sup-pencil">
          {paths.slice(2).map((p, i) => (
            <path key={i} d={p.d} pathLength={1} data-fill={p.fill} style={{ ['--i' as string]: i + 2 }} />
          ))}
        </g>
      </svg>
      <span className="small">{props.label}</span>
    </button>
  );
}

/**
 * The rouble sign in Buccaneer: the font has no ₽, so it is its own «Р» with the bar drawn across
 * the stem by the pen.
 */
export function Rub() {
  return (
    <svg className="sup-rub" viewBox="0 -980 541 1330" role="img" aria-label="₽">
      <path transform="scale(1,-1)" d={RUB_PATH} />
    </svg>
  );
}

/**
 * Buccaneer's own «Р», straight from the font (units of 1000 per em, y up), and under its bowl a bar
 * cut like the foot of its «Ы»: heavy on the right, thinning to the left into a sharp spur.
 */
const RUB_PATH =
  'M393 558V597Q393 619 390 627Q385 634 383 637Q376 648 378 651Q368 671 364 676Q360 681 341 695Q306 722 250 722Q218 722 201.5 692Q185 662 185 591L186 504L190 444L189 421V414Q195 404 222 403L267 402Q299 402 336 441Q348 454 366 480Q371 485 374 489Q393 516 393 558Z' +
  'M480 450 425 394Q355 332 268 332Q235 332 220 336L197 345Q189 345 180 323Q174 302 174 286Q174 160 199 98L256 20Q256 13 246 4Q238 -1 221 -3Q204 -3 169 6L132 15H21Q21 28 44 74Q67 120 67 191V474Q75 478 81 508Q86 541 86 615V669Q79 680 73 688Q72 689 49 716Q13 758 9 766Q35 775 51 775L67 774Q81 772 97 774L315 804Q373 804 447 749.5Q521 695 521 591Q521 551 508 514.5Q495 478 480 450Z' +
  'M346 238Q349 206 320 190Q282 176 232 181L104 197L98 186Q82 197 66 196L50 195Q33 195 4 205Q13 216 46 240Q62 249 112 248L300 246Q332 246 346 238Z';

/** The paper itself: the receipt's whole outline, redrawn when it grows. */
export function ReceiptPaper(props: { w: number; h: number }) {
  const d = useMemo(() => receiptPath(props.w, props.h, 'support-receipt'), [props.w, props.h]);
  return (
    <svg className="sup-paper" width={props.w} height={props.h} viewBox={`0 0 ${props.w} ${props.h}`} aria-hidden style={{ ['--teeth' as string]: `${RECEIPT_TEETH}px` }}>
      <path d={d} />
    </svg>
  );
}

/** One printed line of the receipt: it comes out of the printer after the ones above it. */
export function Line(props: { i: number; className?: string; children: ReactNode }) {
  return (
    <div className={`sup-line ${props.className ?? ''}`} style={{ ['--i' as string]: props.i }}>
      {props.children}
    </div>
  );
}

export function Row(props: { left: ReactNode; right: ReactNode; strong?: boolean; seed: string }) {
  return (
    <div className="sup-row" data-strong={props.strong || undefined}>
      <span>{props.left}</span>
      <Leader seed={props.seed} />
      <span className="sup-row-right">{props.right}</span>
    </div>
  );
}

/** The dots between an item and its price, put down by hand to fill whatever room the row leaves. */
function Leader(props: { seed: string }) {
  const box = useRef<HTMLSpanElement>(null);
  const [w, setW] = useState(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.round(el.getBoundingClientRect().width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const dots = useMemo(() => dotLeader(w, props.seed), [w, props.seed]);
  return (
    <span ref={box} className="sup-dots" aria-hidden>
      <svg width={w} height={6} viewBox={`0 0 ${w} 6`}>
        {dots.map((d, i) => (
          <circle key={i} cx={d.cx} cy={d.cy} r={d.r} />
        ))}
      </svg>
    </span>
  );
}

export function Rule(props: { i: number; seed: string }) {
  const w = useContext(ReceiptWidth).inner;
  return (
    <svg className="sup-line sup-rule" style={{ ['--i' as string]: props.i }} width={w} height={5} viewBox={`0 0 ${w} 5`} aria-hidden>
      <path d={ruleLine(w, props.seed)} />
    </svg>
  );
}

/** A box drawn by hand; checking it draws a tick in one stroke. */
function Check(props: { checked: boolean; onChange(v: boolean): void; label: string; hint: string; seed: string }) {
  const box = useMemo(() => outlinePath({ w: 20, h: 20, radius: 5, seed: props.seed }), [props.seed]);
  const tick = useMemo(
    () =>
      penStroke(
        [
          [5, 10.5],
          [8.5, 14.5],
          [16, 5],
        ],
        `${props.seed}-tick`,
      ),
    [props.seed],
  );
  return (
    <label className="sup-check">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange(e.target.checked)} />
      <svg className="sup-check-box" width="20" height="20" viewBox="0 0 20 20" aria-hidden>
        <path className="sup-check-frame" d={box} />
        <path className="sup-check-tick" d={tick} pathLength={1} />
      </svg>
      <span>{props.label}</span>
      <Leader seed={`${props.seed}-dots`} />
      <span className="tiny muted">{props.hint}</span>
    </label>
  );
}

/**
 * The player's own sticker on the wall: dragged by itself, turned and resized by the round handle on
 * its corner, as on a profile. Where it may not stay (on the receipt, on another sticker, off the
 * edge) it goes pale with a dashed ring. Dragged to the bottom of the screen, the page scrolls on.
 */
function Placing(props: {
  spot: Spot;
  base: number;
  wall: React.RefObject<HTMLDivElement | null>;
  src: string | null;
  style: StickerStyle;
  blocked: boolean;
  movable: boolean;
  onMove(s: Spot): void;
}) {
  const { t } = useI18n();
  const s = props.spot;
  const [dragging, setDragging] = useState(false);
  const point = (e: { clientX: number; clientY: number }) => {
    const r = props.wall.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top };
  };
  const follow = (e: React.PointerEvent, next: (p: { x: number; y: number }) => Spot) => {
    if (!props.movable) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    setDragging(true);
    const box = props.wall.current?.parentElement;
    const move = (ev: PointerEvent) => {
      if (box) {
        if (ev.clientY > innerHeight - 48) box.scrollBy(0, 14);
        else if (ev.clientY < 48) box.scrollBy(0, -14);
      }
      props.onMove(next(point(ev)));
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      setDragging(false);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  };
  const drag = (e: React.PointerEvent) => {
    const p0 = point(e);
    follow(e, (p) => ({
      ...s,
      x: s.x + p.x - p0.x,
      y: Math.max(reach(s.scale, props.base), s.y + p.y - p0.y),
    }));
  };
  const turn = (e: React.PointerEvent) => {
    const p0 = point(e);
    const a0 = Math.atan2(p0.y - s.y, p0.x - s.x);
    const d0 = Math.hypot(p0.x - s.x, p0.y - s.y) || 1;
    follow(e, (p) => ({
      ...s,
      rot: Math.round(Math.min(45, Math.max(-45, s.rot + ((Math.atan2(p.y - s.y, p.x - s.x) - a0) * 180) / Math.PI))),
      scale: Math.min(WALL_SCALE_MAX, Math.max(WALL_SCALE_MIN, (s.scale * Math.hypot(p.x - s.x, p.y - s.y)) / d0)),
    }));
  };
  const half = (props.base * s.scale) / 2;
  const k = (s.rot * Math.PI) / 180;
  const corner = {
    x: half * (Math.cos(k) - Math.sin(k)),
    y: half * (Math.sin(k) + Math.cos(k)),
  };
  return (
    <div
      className="sup-sticker sup-placing"
      data-blocked={props.blocked || undefined}
      data-dragging={dragging || undefined}
      data-fixed={!props.movable || undefined}
      style={{
        left: `calc(50% + ${s.x}px)`,
        top: s.y,
        ['--rot' as string]: `${s.rot}deg`,
      }}
    >
      <div className="sup-placing-drag" onPointerDown={drag}>
        <span className="pf-sticker-pic sup-sticker-pic" data-style={props.style} style={{ width: props.base * s.scale }}>
          {props.src && <img src={props.src} alt="" draggable={false} />}
        </span>
      </div>
      {props.movable && (
        <span
          className="pf-sticker-turn sup-turn"
          title={t('stickerTurn')}
          style={{
            left: `calc(50% + ${corner.x}px)`,
            top: `calc(50% + ${corner.y}px)`,
          }}
          onPointerDown={turn}
        />
      )}
    </div>
  );
}

/**
 * A sticker on the wall. As on a profile: hovered, a small card under it says what was paid and by
 * whom; pressed, the card stays until a press elsewhere.
 */
function WallItem(props: { s: WallSticker; at: Spot; base: number; i: number; fresh?: boolean; assets: AssetStore | null; staff?: boolean; onRemove?: () => void }) {
  const { t } = useI18n();
  const { s } = props;
  const stored = useAssetUrl(props.assets as AssetStore, props.assets && !s.src ? (s.drawing ?? null) : null);
  const src = s.src ?? stored;
  const [hover, setHover] = useState(false);
  const [pinned, setPinned] = useState(false);
  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest(`[data-wall-sticker="${s.id}"]`)) setPinned(false);
    };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [pinned, s.id]);
  const open = hover || pinned;
  return (
    <div
      className="sup-sticker"
      data-wall-sticker={s.id}
      data-open={open || undefined}
      data-fresh={props.fresh || undefined}
      style={{
        left: `calc(50% + ${props.at.x}px)`,
        top: props.at.y,
        ['--i' as string]: props.i,
        ['--rot' as string]: `${props.at.rot}deg`,
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <button type="button" className="sup-sticker-btn" aria-label={stickerCaption(s.amount, s.nick) || t('supportAnonymous')} onClick={() => setPinned((p) => !p)}>
        <span className="pf-sticker-pic sup-sticker-pic" data-style={s.style} style={{ width: props.base * props.at.scale }}>
          {src && <img src={src} alt="" draggable={false} />}
        </span>
      </button>
      {open && (
        <div className="pf-sticker-card card sup-sticker-card" role="tooltip">
          <div className="row" style={{ gap: 6 }}>
            {s.nick ? <UserLink username={s.nick} /> : <strong className="small">{t('supportAnonymous')}</strong>}
            {s.amount && <span className="small sup-card-sum">{s.amount} ₽</span>}
            {props.staff && props.onRemove && (
              <button type="button" className="link-btn tiny btn-quiet-danger" onClick={props.onRemove}>
                {t('supportRemoveSticker')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
